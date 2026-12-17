import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EntriesService } from '../entries/entries.service';
import { FlightType } from '../entries/schemas/entry.schema';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { SyncHistoryEstimateDto } from './dto/sync-history-estimate.dto';
import { SyncHistoryStatusDto } from './dto/sync-history-status.dto';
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
import {
  TunnelBlockedError,
  TunnelBudgetError,
  WindoorClient,
} from './windoor.client';
import { WindoorDayCache } from './windoor-day.cache';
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

/** The first day of the logbook: nothing earlier is worth scanning. */
export const HISTORY_START = '2023-09-23';

/** A full scan is slow on purpose: one day at a time, with a pause. */
const HISTORY_CONCURRENCY = 1;
const HISTORY_PAUSE_MS = 1500;
const HISTORY_ABORT_AFTER_FAILURES = 3;
/** One scan reads about six months, so a mistake or a block costs little. */
export const HISTORY_PERIOD_DAYS = 186;
/**
 * Requests left untouched for everyone else in the hour: a scan only reads as
 * many days as fit in the rest, so it does not stop halfway on the limit.
 */
export const HISTORY_BUDGET_MARGIN = 10;
/** Pause between two history scans of the same user. */
export const HISTORY_COOLDOWN_MS = 15 * 60 * 1000;
/** Rough time of one request, to tell the user how long a scan takes. */
const ESTIMATED_REQUEST_MS = 1000;
const DEFAULT_LOOKBACK_DAYS = 14;
const CONCURRENCY = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);

const addDays = (date: string, days: number): string =>
  toIsoDate(new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS));

const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end; t += DAY_MS) {
    days.push(toIsoDate(new Date(t)));
  }
  return days;
};

/** Valid weekdays (0 Sunday … 6 Saturday), sorted; undefined when none are left. */
export const sanitizeWeekdays = (raw?: number[]): number[] | undefined => {
  const days = [
    ...new Set(
      (raw ?? []).filter(
        (day) => Number.isInteger(day) && day >= 0 && day <= 6,
      ),
    ),
  ].sort((a, b) => a - b);
  return days.length ? days : undefined;
};

interface SyncTarget {
  userId: string;
  names: ScheduleName[];
  trustFirstName: boolean;
  /** The user owns the other accounts under the same name: sharing it is not a doubt. */
  ownOtherAccounts: boolean;
  /** The days this user flies; the server default when absent. */
  weekdays?: number[];
}

const toTarget = (
  user: UserDocument,
  userId: string = user._id.toString(),
): SyncTarget => ({
  userId,
  names: selectedNames(nameSourceOf(user), user.windoorNames),
  trustFirstName: Boolean(user.windoorTrustFirstName),
  ownOtherAccounts: Boolean(user.windoorOwnOtherAccounts),
  weekdays: sanitizeWeekdays(user.windoorWeekdays),
});

interface SyncOptions {
  from?: string;
  to?: string;
  dryRun?: boolean;
  /** Days read at once. Defaults to a few; the history scan reads one. */
  concurrency?: number;
  /** Pause after each batch, so a long scan is gentle with the tunnel. */
  pauseMs?: number;
  /** Give up after this many batches in a row where nothing could be read. */
  abortAfterFailures?: number;
  /** Checked between batches; true ends the run early. */
  shouldStop?: () => boolean;
}

/** The tunnel stopped answering: keep going would only make things worse. */
export class TunnelUnreachableError extends ServiceUnavailableException {
  constructor() {
    super('The tunnel stopped answering');
  }
}

/** The hourly cap on requests to the tunnel is used up; try again later. */
export class TunnelLimitError extends ServiceUnavailableException {
  constructor() {
    super(
      'The hourly limit of requests to the tunnel is used up. Try again later',
    );
  }
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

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
    private readonly dayCache: WindoorDayCache,
  ) {}

  async getSettings(userId: string): Promise<SyncSettingsResponseDto> {
    const user = await this.usersService.findById(userId);
    return this.buildSettings(user, await this.client.blockedUntil());
  }

  private buildSettings(
    user: UserDocument | null,
    blockedUntil: Date | null = null,
  ): SyncSettingsResponseDto {
    const displayName = user?.displayName ?? '';
    const account = accountParts(displayName);
    const source = nameSourceOf(user ?? { displayName });
    return {
      available: this.client.isConfigured(),
      blockedUntil: blockedUntil?.toISOString(),
      weekdays:
        sanitizeWeekdays(user?.windoorWeekdays) ?? this.client.syncWeekdays(),
      autoSync: this.client.isAutoSyncEnabled(),
      firstName: account.firstName || user?.firstName || '',
      lastName: account.lastName || user?.lastName || '',
      // What the account provides is shown but cannot be changed
      firstNameEditable: !account.firstName,
      lastNameEditable: !account.lastName,
      aliases: user?.windoorAliases ?? [],
      trustFirstName: Boolean(user?.windoorTrustFirstName),
      ownOtherAccounts: Boolean(user?.windoorOwnOtherAccounts),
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
    const weekdays =
      dto.weekdays === undefined ? undefined : sanitizeWeekdays(dto.weekdays);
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
      ...(weekdays !== undefined && { windoorWeekdays: weekdays }),
      ...(aliases !== undefined && { windoorAliases: aliases }),
      windoorNames: names,
      ...(dto.trustFirstName !== undefined && {
        windoorTrustFirstName: dto.trustFirstName,
      }),
      ...(dto.ownOtherAccounts !== undefined && {
        windoorOwnOtherAccounts: dto.ownOtherAccounts,
      }),
    });
    return this.buildSettings(updated, await this.client.blockedUntil());
  }

  /** Runs for every user that picked names, once a day. */
  @Cron('0 7 * * *', { timeZone: 'Europe/Madrid' })
  async syncDaily(): Promise<void> {
    // Opt-in: by default the tunnel is only read when a user asks for it
    if (!this.client.isConfigured() || !this.client.isAutoSyncEnabled()) return;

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

    const calendar = daysBetween(from, to);
    if (calendar.length === 0)
      throw new BadRequestException('"from" is after "to"');
    if (calendar.length > MAX_SYNC_DAYS) {
      throw new BadRequestException(
        `Sync at most ${MAX_SYNC_DAYS} days per request`,
      );
    }
    const days = this.readableDays(calendar, targets);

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
          alreadyLogged: 0,
          failedDays: [],
        },
      ]),
    );

    const step = Math.max(1, options.concurrency ?? CONCURRENCY);
    let failedInARow = 0;
    for (let i = 0; i < days.length; i += step) {
      if (options.shouldStop?.()) break;
      const batch = days.slice(i, i + step);
      const pages = await Promise.allSettled(
        batch.map((day) => this.readDay(day)),
      );

      // The hourly cap is shared by everyone: stop and let the hour pass
      if (
        pages.some(
          (page) =>
            page.status === 'rejected' &&
            page.reason instanceof TunnelBudgetError,
        )
      ) {
        throw new TunnelLimitError();
      }

      // A refusal (403/429) ends the run at once: insisting only extends a ban
      if (
        pages.some(
          (page) =>
            page.status === 'rejected' &&
            page.reason instanceof TunnelBlockedError,
        )
      ) {
        throw new TunnelUnreachableError();
      }

      failedInARow = pages.every((page) => page.status === 'rejected')
        ? failedInARow + 1
        : 0;
      if (
        options.abortAfterFailures &&
        failedInARow >= options.abortAfterFailures
      ) {
        throw new TunnelUnreachableError();
      }

      // Sequential on purpose: a day's slots write to the same collections
      for (const [index, page] of pages.entries()) {
        // Only the users who fly that weekday: the page may be read for others
        const dayTargets = targets.filter((target) =>
          this.allowsDay(target, batch[index]),
        );

        if (page.status === 'rejected') {
          this.logger.warn(`Could not read ${batch[index]}`);
          for (const target of dayTargets) {
            (results.get(target.userId) as SyncResultDto).failedDays.push(
              batch[index],
            );
          }
          continue;
        }

        const slots = page.value;
        for (const target of dayTargets) {
          (results.get(target.userId) as SyncResultDto).daysScanned++;
        }

        for (const slot of slots) {
          const found = [...dayTargets, ...observers].flatMap((target) => {
            const match = matchSlot(slot, target.names, {
              trustFirstName: target.trustFirstName,
            });
            return match ? [{ target, match }] : [];
          });

          for (const { target, match } of found) {
            if (!dayTargets.includes(target)) continue;
            // Two accounts under the same name: neither can be sure it is
            // theirs. The user can say the other accounts are also theirs,
            // but only for a name and surname: a first name alone is shared
            // by too many people to be trusted
            const sharedWithOthers =
              found.length > 1 && !(target.ownOtherAccounts && match.fullName);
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

      if (options.pauseMs && i + step < days.length) {
        await sleep(options.pauseMs);
      }
    }

    return results;
  }

  /** The slots of a day: from the shared cache, or else from the tunnel. */
  private async readDay(day: string): Promise<ParsedSlot[]> {
    const cached = await this.dayCache.get(day);
    if (cached) return cached;

    const slots = parseDailyPage(await this.client.fetchDay(day));
    await this.dayCache.set(day, slots);
    return slots;
  }

  private weekdaysOf(target: SyncTarget): number[] {
    return target.weekdays ?? this.client.syncWeekdays();
  }

  private allowsDay(target: SyncTarget, day: string): boolean {
    return this.weekdaysOf(target).includes(
      new Date(`${day}T00:00:00Z`).getUTCDay(),
    );
  }

  /** Only the days at least one of the users flies; the rest are never requested. */
  private readableDays(days: string[], targets: SyncTarget[]): string[] {
    return days.filter((day) =>
      targets.some((target) => this.allowsDay(target, day)),
    );
  }

  /**
   * Whether the logbook holds an entry for that day and type that the sync did
   * not create. Entries the sync made are linked from the ledger, so a second
   * flight the same day is still imported.
   */
  private async hasManualEntry(
    userId: string,
    date: string,
    type: FlightType,
  ): Promise<boolean> {
    const [entries, synced] = await Promise.all([
      this.entriesService.countOn(userId, date, type),
      this.slotModel.countDocuments({
        user: userId,
        date,
        type,
        entry: { $exists: true },
      }),
    ]);
    return entries > synced;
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
      else if (await this.hasManualEntry(userId, slot.date, match.type)) {
        result.alreadyLogged++;
      } else if (reason) result.pending++;
      else result.imported++;
      return;
    }

    // Flights the user logged by hand are theirs: never add a second one
    const logged = await this.hasManualEntry(userId, slot.date, match.type);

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
          status: logged
            ? SlotStatus.LOGGED
            : reason
              ? SlotStatus.PENDING
              : SlotStatus.IMPORTED,
        },
      },
      { upsert: true },
    );

    if (!upserted.upsertedId) {
      // A slot that only waited because of another account under the same
      // name is imported now that the user owns that account
      if (
        !reason &&
        !logged &&
        (await this.resolveSharedPending(userId, slot, externalKey, result))
      ) {
        return;
      }
      result.skipped++;
      return;
    }

    if (logged) {
      result.alreadyLogged++;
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

  /** Imports a slot that was left pending only for sharing the name with another account. */
  private async resolveSharedPending(
    userId: string,
    slot: ParsedSlot,
    externalKey: string,
    result: SyncResultDto,
  ): Promise<boolean> {
    const pending = await this.slotModel.exists({
      user: userId,
      externalKey,
      status: SlotStatus.PENDING,
      reason: 'OTHER_USER',
    });
    if (!pending) return false;

    try {
      await this.confirm(pending._id.toString(), userId);
      result.imported++;
    } catch (error) {
      this.logger.error(`Could not import pending slot ${externalKey}`, error);
      result.failedDays.push(slot.date);
    }
    return true;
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

  private readonly histories = new Map<string, SyncHistoryStatusDto>();
  private readonly cancelRequests = new Set<string>();

  /** Pause between days of a full scan. Public so tests can skip it. */
  historyPauseMs = HISTORY_PAUSE_MS;

  /** Asks a running scan to stop; it ends after the day it is reading. */
  cancelHistory(userId: string): SyncHistoryStatusDto {
    const status = this.getHistory(userId);
    if (status.running) this.cancelRequests.add(userId);
    return { ...status };
  }

  /** What the last (or current) history scan of the user has done so far. */
  getHistory(userId: string): SyncHistoryStatusDto {
    return (
      this.histories.get(userId) ?? {
        running: false,
        chunks: 0,
        done: 0,
        imported: 0,
        pending: 0,
        alreadyLogged: 0,
        skipped: 0,
        failedDays: 0,
      }
    );
  }

  /**
   * What the next history scan would read. Without `from` it reads the newest
   * days not read yet and goes back one scan at a time: from today (or the day
   * before the oldest day read) towards the start of the logbook, or towards
   * `windoorHistoryScannedUntil` for users who scanned forwards before. It
   * stops at about six months, or earlier when the rest of the hourly request
   * limit (`maxDays` days) runs out. With `from` it is an explicit range up to
   * `to` (today by default) that does not move the progress.
   */
  private planHistory(
    user: UserDocument,
    userId: string,
    from?: string,
    to?: string,
    maxDays: number = Number.POSITIVE_INFINITY,
  ) {
    const today = toIsoDate(new Date());
    const scannedUntil = user.windoorHistoryScannedUntil;
    const scannedFrom = user.windoorHistoryScannedFrom;
    const target = [toTarget(user, userId)];

    if (from) {
      const start = from.slice(0, 10);
      const requested = to?.slice(0, 10) ?? today;
      const end = requested < today ? requested : today;
      const calendar = start <= end ? daysBetween(start, end) : [];
      const days = this.readableDays(calendar, target);
      return {
        start,
        end,
        calendar,
        days,
        scannedUntil,
        scannedFrom,
        explicit: true,
        complete: calendar.length === 0,
      };
    }

    const floor = scannedUntil ? addDays(scannedUntil, 1) : HISTORY_START;
    const ceiling = scannedFrom ? addDays(scannedFrom, -1) : today;
    const end = ceiling < today ? ceiling : today;
    const oldest = addDays(end, -(HISTORY_PERIOD_DAYS - 1));
    const limit = oldest > floor ? oldest : floor;

    // Walk back from the newest day until the period or the budget ends
    let start = addDays(end, 1);
    let readable = 0;
    for (let day = end; day >= limit; day = addDays(day, -1)) {
      if (this.allowsDay(target[0], day)) {
        if (readable >= maxDays) break;
        readable++;
      }
      start = day;
    }

    const calendar = start <= end ? daysBetween(start, end) : [];
    const days = this.readableDays(calendar, target);
    return {
      start,
      end,
      calendar,
      days,
      scannedUntil,
      scannedFrom,
      explicit: false,
      complete: floor > end,
    };
  }

  /** Days a scan may read now without reaching the hourly request limit. */
  private async historyDayBudget(): Promise<number> {
    return Math.max(
      0,
      (await this.client.remainingRequests()) - HISTORY_BUDGET_MARGIN,
    );
  }

  /** When the user may start another history scan; null when they already can. */
  private nextScanAt(user: UserDocument): Date | null {
    const startedAt = user.windoorHistoryStartedAt;
    if (!startedAt) return null;
    const next = new Date(startedAt.getTime() + HISTORY_COOLDOWN_MS);
    return next.getTime() > Date.now() ? next : null;
  }

  /** What the next scan would read and roughly how long it takes. */
  async estimateHistory(userId: string): Promise<SyncHistoryEstimateDto> {
    const user = await this.usersService.findById(userId);
    if (!user) throw new NotFoundException('User not found');

    const budget = await this.historyDayBudget();
    const plan = this.planHistory(
      user,
      userId,
      undefined,
      undefined,
      budget || undefined,
    );
    return {
      from: plan.start,
      to: plan.end,
      days: plan.days.length,
      estimatedMinutes: plan.days.length
        ? Math.max(
            1,
            Math.ceil(
              (plan.days.length *
                (this.historyPauseMs + ESTIMATED_REQUEST_MS)) /
                60_000,
            ),
          )
        : 0,
      scannedUntil: plan.scannedUntil,
      scannedFrom: plan.scannedFrom,
      nextScanAt: this.nextScanAt(user)?.toISOString(),
      complete: plan.complete,
    };
  }

  /**
   * Scans the logbook in the background, 31 days at a time, and returns at
   * once; progress is read with `getHistory`. Without `from` it reads the next
   * period back in time (newest first, at most what the hourly limit allows)
   * and remembers how far back it got, so a stop or a block loses nothing. Safe to run again: slots seen before are skipped and
   * the logbook is never duplicated.
   */
  async startHistory(
    userId: string,
    from?: string,
    to?: string,
  ): Promise<SyncHistoryStatusDto> {
    if (!this.client.isConfigured()) {
      throw new BadRequestException('Windoor sync is not configured');
    }
    const user = await this.usersService.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    if (toTarget(user, userId).names.length === 0) {
      throw new BadRequestException('Choose the names you appear under first');
    }
    if (this.histories.get(userId)?.running) {
      throw new ConflictException('A history scan is already running');
    }

    const next = this.nextScanAt(user);
    if (next) {
      const minutes = Math.ceil((next.getTime() - Date.now()) / 60_000);
      throw new HttpException(
        `Scans need a pause between them. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Only as many days as the hourly limit still allows, so it does not stop halfway
    const budget = from ? undefined : await this.historyDayBudget();
    if (budget === 0) {
      throw new HttpException(
        'The hourly limit of requests to the tunnel is used up. Try again later in the hour',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const plan = this.planHistory(user, userId, from, to, budget);
    if (plan.complete || plan.calendar.length === 0) {
      throw new BadRequestException(
        plan.explicit
          ? '"from" is in the future'
          : 'The history is already fully scanned',
      );
    }

    // Newest range first: the recent flights show up first, and the progress
    // moves back one complete range at a time
    const ranges: { from: string; to: string }[] = [];
    for (let i = plan.calendar.length; i > 0; i -= MAX_SYNC_DAYS) {
      const chunk = plan.calendar.slice(Math.max(0, i - MAX_SYNC_DAYS), i);
      ranges.push({ from: chunk[0], to: chunk[chunk.length - 1] });
    }
    if (plan.explicit) ranges.reverse();

    const status: SyncHistoryStatusDto = {
      running: true,
      from: plan.start,
      to: plan.end,
      chunks: ranges.length,
      done: 0,
      imported: 0,
      pending: 0,
      alreadyLogged: 0,
      skipped: 0,
      failedDays: 0,
    };
    this.histories.set(userId, status);
    await this.usersService.setWindoorHistoryStartedAt(userId, new Date());
    void this.runHistory(
      userId,
      ranges,
      status,
      toTarget(user, userId),
      !plan.explicit,
    );
    return { ...status };
  }

  private async runHistory(
    userId: string,
    ranges: { from: string; to: string }[],
    status: SyncHistoryStatusDto,
    target: SyncTarget,
    trackProgress: boolean,
  ): Promise<void> {
    const shouldStop = () => this.cancelRequests.has(userId);
    // Progress only moves over ranges read completely, one after the other
    let contiguous = trackProgress;
    try {
      for (const range of ranges) {
        if (shouldStop()) {
          status.stopped = 'CANCELLED';
          break;
        }
        try {
          const result = await this.sync(userId, {
            ...range,
            concurrency: HISTORY_CONCURRENCY,
            pauseMs: this.historyPauseMs,
            abortAfterFailures: HISTORY_ABORT_AFTER_FAILURES,
            shouldStop,
          });
          status.imported += result.imported;
          status.pending += result.pending;
          status.alreadyLogged += result.alreadyLogged;
          status.skipped += result.skipped;
          status.failedDays += result.failedDays.length;
          if (contiguous && result.failedDays.length === 0 && !shouldStop()) {
            await this.usersService.setWindoorHistoryScannedFrom(
              userId,
              range.from,
            );
          } else {
            contiguous = false;
          }
        } catch (error) {
          if (error instanceof TunnelLimitError) {
            this.logger.warn(
              'History scan paused: hourly request limit reached',
            );
            status.stopped = 'LIMIT';
            break;
          }
          if (error instanceof TunnelUnreachableError) {
            this.logger.warn(
              'History scan stopped: the tunnel is not answering',
            );
            status.stopped = 'UNREACHABLE';
            break;
          }
          this.logger.error(
            `History scan failed for ${range.from}..${range.to}`,
            error,
          );
          status.failedDays += this.readableDays(
            daysBetween(range.from, range.to),
            [target],
          ).length;
        }
        status.done++;
      }
      if (shouldStop() && !status.stopped) status.stopped = 'CANCELLED';
    } finally {
      this.cancelRequests.delete(userId);
      status.running = false;
    }
  }
}
