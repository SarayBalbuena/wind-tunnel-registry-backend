import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EntriesService } from '../entries/entries.service';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { SyncResultDto } from './dto/sync-result.dto';
import { SyncSettingsResponseDto } from './dto/sync-settings-response.dto';
import { UpdateSyncSettingsDto } from './dto/update-sync-settings.dto';
import { PendingSlotResponseDto } from './dto/pending-slot-response.dto';
import { mapSlotToResponse } from './mappers/synced-slot.mapper';
import {
  SlotStatus,
  SyncedSlot,
  SyncedSlotDocument,
} from './schemas/synced-slot.schema';
import { WindoorClient } from './windoor.client';
import {
  accountParts,
  nameSourceOf,
  normalizeName,
  scheduleNamesFor,
  selectedNames,
  ScheduleName,
} from './windoor.identity';
import { parseDailyPage, ParsedSlot } from './windoor.parser';
import { matchSlot, pickReason, SlotMatch } from './windoor.rules';

export const MAX_SYNC_DAYS = 31;
const DEFAULT_LOOKBACK_DAYS = 14;
const CONCURRENCY = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);

const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end; t += DAY_MS) {
    days.push(toIsoDate(new Date(t)));
  }
  return days;
};

interface SyncTarget {
  userId: string;
  names: ScheduleName[];
  trustFirstName: boolean;
}

const toTarget = (
  user: UserDocument,
  userId: string = user._id.toString(),
): SyncTarget => ({
  userId,
  names: selectedNames(nameSourceOf(user), user.windoorNames),
  trustFirstName: Boolean(user.windoorTrustFirstName),
});

interface SyncOptions {
  from?: string;
  to?: string;
  dryRun?: boolean;
}

/** Trims, collapses spaces and drops empty or repeated names (ignoring case). */
export const normalizeNames = (names: string[]): string[] => {
  const seen = new Set<string>();
  return names
    .map((name) => name.replace(/\s+/g, ' ').trim())
    .filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

@Injectable()
export class WindoorSyncService {
  private readonly logger = new Logger(WindoorSyncService.name);

  constructor(
    @InjectModel(SyncedSlot.name)
    private readonly slotModel: Model<SyncedSlotDocument>,
    private readonly entriesService: EntriesService,
    private readonly usersService: UsersService,
    private readonly client: WindoorClient,
  ) {}

  async getSettings(userId: string): Promise<SyncSettingsResponseDto> {
    const user = await this.usersService.findById(userId);
    return this.buildSettings(user);
  }

  private buildSettings(user: UserDocument | null): SyncSettingsResponseDto {
    const displayName = user?.displayName ?? '';
    const account = accountParts(displayName);
    const source = nameSourceOf(user ?? { displayName });
    return {
      available: this.client.isConfigured(),
      firstName: account.firstName || user?.firstName || '',
      lastName: account.lastName || user?.lastName || '',
      // What the account provides is shown but cannot be changed
      firstNameEditable: !account.firstName,
      lastNameEditable: !account.lastName,
      aliases: user?.windoorAliases ?? [],
      trustFirstName: Boolean(user?.windoorTrustFirstName),
      allowedNames: scheduleNamesFor(source),
      // Names that stopped being allowed are not reported
      names: selectedNames(source, user?.windoorNames).map(
        (entry) => entry.name,
      ),
    };
  }

  /**
   * An alias is free text, so it must not be another account's full name:
   * it would show that person's flights to someone else. Aliases already saved
   * are left alone so nobody is locked out of their own settings.
   */
  private async assertAliasesAreNotOtherAccounts(
    userId: string,
    user: { windoorAliases?: string[] },
    aliases: string[],
  ) {
    const saved = new Set((user.windoorAliases ?? []).map(normalizeName));
    const added = aliases.filter((alias) => !saved.has(normalizeName(alias)));
    if (added.length === 0) return;

    const taken = new Set(
      (await this.usersService.findOtherDisplayNames(userId)).map(
        normalizeName,
      ),
    );
    const clash = added.find((alias) => taken.has(normalizeName(alias)));
    if (clash) {
      throw new BadRequestException(
        `The alias "${clash}" is the name of another account`,
      );
    }
  }

  async updateSettings(
    userId: string,
    dto: UpdateSyncSettingsDto,
  ): Promise<SyncSettingsResponseDto> {
    const user = await this.usersService.findById(userId);
    if (!user) throw new NotFoundException('User not found');

    const account = accountParts(user.displayName);
    const tidy = (value?: string) =>
      value === undefined ? undefined : value.replace(/\s+/g, ' ').trim();
    const firstName = tidy(dto.firstName);
    const lastName = tidy(dto.lastName);

    // What the account provides is not editable; resending it unchanged is fine
    for (const [label, sent, provided] of [
      ['first name', firstName, account.firstName],
      ['surname', lastName, account.lastName],
    ] as const) {
      if (
        sent !== undefined &&
        provided &&
        normalizeName(sent) !== normalizeName(provided)
      ) {
        throw new BadRequestException(
          `Your ${label} comes from your account and cannot be changed`,
        );
      }
    }

    const profile = {
      firstName: account.firstName
        ? user.firstName
        : (firstName ?? user.firstName),
      lastName: account.lastName ? user.lastName : (lastName ?? user.lastName),
    };
    const aliases =
      dto.aliases === undefined ? undefined : normalizeNames(dto.aliases);
    if (aliases)
      await this.assertAliasesAreNotOtherAccounts(userId, user, aliases);
    const source = {
      displayName: user.displayName,
      ...profile,
      aliases: aliases ?? user.windoorAliases,
    };

    const allowed = new Set(
      scheduleNamesFor(source).map((entry) => normalizeName(entry.name)),
    );
    // Names sent explicitly must all be allowed; saved ones that stopped being
    // allowed (an alias or surname removed) are simply dropped
    const names =
      dto.names === undefined
        ? normalizeNames(user.windoorNames ?? []).filter((name) =>
            allowed.has(normalizeName(name)),
          )
        : normalizeNames(dto.names);
    const rejected = names.filter((name) => !allowed.has(normalizeName(name)));
    if (rejected.length > 0) {
      throw new BadRequestException(
        `Names must come from your account name, your profile or your aliases: ${rejected.join(', ')}`,
      );
    }

    const updated = await this.usersService.updateWindoorSettings(userId, {
      ...(!account.firstName && firstName !== undefined && { firstName }),
      ...(!account.lastName && lastName !== undefined && { lastName }),
      ...(aliases !== undefined && { windoorAliases: aliases }),
      windoorNames: names,
      ...(dto.trustFirstName !== undefined && {
        windoorTrustFirstName: dto.trustFirstName,
      }),
    });
    return this.buildSettings(updated);
  }

  /** Runs for every user that picked names, once a day. */
  @Cron('0 7 * * *', { timeZone: 'Europe/Madrid' })
  async syncDaily(): Promise<void> {
    if (!this.client.isConfigured()) return;

    try {
      const users = await this.usersService.findWithWindoorNames();
      const targets = users
        .map((user) => toTarget(user))
        .filter((target) => target.names.length > 0);
      if (targets.length === 0) return;

      const results = await this.syncMany(targets, {});
      for (const [userId, result] of results) {
        this.logger.log(
          `Daily sync for ${userId}: ${result.imported} imported, ${result.pending} pending, ${result.failedDays.length} failed days`,
        );
      }
    } catch (error) {
      this.logger.error('Daily sync failed', error as Error);
    }
  }

  async sync(userId: string, options: SyncOptions): Promise<SyncResultDto> {
    if (!this.client.isConfigured()) {
      throw new BadRequestException('Windoor sync is not configured');
    }

    const user = await this.usersService.findById(userId);
    if (!user) throw new NotFoundException('User not found');

    // Re-checked on every run, so a name that is no longer allowed is ignored
    const target = toTarget(user, userId);
    if (target.names.length === 0) {
      throw new BadRequestException('Choose the names you appear under first');
    }

    // Other users with names are only looked at to spot slots that two
    // accounts could both claim; nothing is written for them
    const others = (await this.usersService.findWithWindoorNames())
      .filter((other) => other._id.toString() !== userId)
      .map((user) => toTarget(user))
      .filter((other) => other.names.length > 0);

    const results = await this.syncMany([target], options, others);
    return results.get(userId) as SyncResultDto;
  }

  /**
   * Reads each day once and matches it against every target, so syncing many
   * users does not ask the tunnel for the same page repeatedly.
   */
  private async syncMany(
    targets: SyncTarget[],
    options: SyncOptions,
    observers: SyncTarget[] = [],
  ): Promise<Map<string, SyncResultDto>> {
    const today = toIsoDate(new Date());
    const to = options.to?.slice(0, 10) ?? today;
    const from =
      options.from?.slice(0, 10) ??
      toIsoDate(new Date(Date.parse(to) - DEFAULT_LOOKBACK_DAYS * DAY_MS));
    const dryRun = options.dryRun ?? false;

    const days = daysBetween(from, to);
    if (days.length === 0)
      throw new BadRequestException('"from" is after "to"');
    if (days.length > MAX_SYNC_DAYS) {
      throw new BadRequestException(
        `Sync at most ${MAX_SYNC_DAYS} days per request`,
      );
    }

    const results = new Map<string, SyncResultDto>(
      targets.map((target) => [
        target.userId,
        {
          from,
          to,
          dryRun,
          daysScanned: 0,
          imported: 0,
          pending: 0,
          skipped: 0,
          failedDays: [],
        },
      ]),
    );

    for (let i = 0; i < days.length; i += CONCURRENCY) {
      const batch = days.slice(i, i + CONCURRENCY);
      const pages = await Promise.allSettled(
        batch.map((day) => this.client.fetchDay(day)),
      );

      // Sequential on purpose: a day's slots write to the same collections
      for (const [index, page] of pages.entries()) {
        if (page.status === 'rejected') {
          this.logger.warn(`Could not read ${batch[index]}`);
          for (const result of results.values()) {
            result.failedDays.push(batch[index]);
          }
          continue;
        }

        const slots = parseDailyPage(page.value);
        for (const target of targets) {
          (results.get(target.userId) as SyncResultDto).daysScanned++;
        }

        for (const slot of slots) {
          const found = [...targets, ...observers].flatMap((target) => {
            const match = matchSlot(slot, target.names, {
              trustFirstName: target.trustFirstName,
            });
            return match ? [{ target, match }] : [];
          });

          // Two accounts under the same name: neither can be sure it is theirs
          const sharedWithOthers = found.length > 1;
          for (const { target, match } of found) {
            if (!targets.includes(target)) continue;
            await this.processSlot(
              target.userId,
              slot,
              match,
              sharedWithOthers,
              dryRun,
              results.get(target.userId) as SyncResultDto,
            );
          }
        }
      }
    }

    return results;
  }

  private async processSlot(
    userId: string,
    slot: ParsedSlot,
    match: SlotMatch,
    sharedWithOthers: boolean,
    dryRun: boolean,
    result: SyncResultDto,
  ): Promise<void> {
    const externalKey = `windoor:${slot.timestamp}`;
    const reason = sharedWithOthers
      ? pickReason([match.reason, 'OTHER_USER'])
      : match.reason;
    const note = [
      `${slot.time} · ${slot.title}`,
      match.matches > 1 ? `${match.matches} people with your name` : '',
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 300);

    if (dryRun) {
      const seen = await this.slotModel.exists({ user: userId, externalKey });
      if (seen) result.skipped++;
      else if (reason) result.pending++;
      else result.imported++;
      return;
    }

    const upserted = await this.slotModel.updateOne(
      { user: userId, externalKey },
      {
        $setOnInsert: {
          user: userId,
          externalKey,
          date: slot.date,
          time: slot.time,
          type: match.type,
          minutes: match.minutes,
          note,
          ...(reason && { reason }),
          status: reason ? SlotStatus.PENDING : SlotStatus.IMPORTED,
        },
      },
      { upsert: true },
    );

    if (!upserted.upsertedId) {
      result.skipped++;
      return;
    }

    if (reason) {
      result.pending++;
      return;
    }

    try {
      const entry = await this.entriesService.create(userId, {
        type: match.type,
        date: slot.date,
        minutes: match.minutes,
        note,
      });
      await this.slotModel.updateOne(
        { _id: upserted.upsertedId },
        { $set: { entry: entry.id } },
      );
      result.imported++;
    } catch (error) {
      // Forget the slot so the next sync tries again
      await this.slotModel.deleteOne({ _id: upserted.upsertedId });
      this.logger.error(`Could not create entry for ${slot.date}`, error);
      result.failedDays.push(slot.date);
    }
  }

  async findPending(userId: string): Promise<PendingSlotResponseDto[]> {
    const slots = await this.slotModel
      .find({ user: userId, status: SlotStatus.PENDING })
      .sort({ date: -1, time: -1 })
      .exec();
    return slots.map(mapSlotToResponse);
  }

  async confirm(id: string, userId: string): Promise<{ ok: true }> {
    // Claim the slot first so a double click creates one entry
    const slot = await this.slotModel
      .findOneAndUpdate(
        { _id: id, user: userId, status: SlotStatus.PENDING },
        { $set: { status: SlotStatus.IMPORTED } },
        { returnDocument: 'after' },
      )
      .exec();
    if (!slot) throw new NotFoundException('Pending slot not found');

    try {
      const entry = await this.entriesService.create(userId, {
        type: slot.type,
        date: slot.date,
        minutes: slot.minutes,
        note: slot.note,
      });
      await this.slotModel.updateOne(
        { _id: slot._id },
        { $set: { entry: entry.id } },
      );
    } catch (error) {
      await this.slotModel.updateOne(
        { _id: slot._id },
        { $set: { status: SlotStatus.PENDING } },
      );
      throw error;
    }
    return { ok: true };
  }

  async dismiss(id: string, userId: string): Promise<{ ok: true }> {
    const slot = await this.slotModel
      .findOneAndUpdate(
        { _id: id, user: userId, status: SlotStatus.PENDING },
        { $set: { status: SlotStatus.DISMISSED } },
      )
      .exec();
    if (!slot) throw new NotFoundException('Pending slot not found');
    return { ok: true };
  }
}
