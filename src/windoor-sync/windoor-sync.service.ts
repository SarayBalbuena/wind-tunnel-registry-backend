import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EntriesService } from '../entries/entries.service';
import { UsersService } from '../users/users.service';
import { SyncResultDto } from './dto/sync-result.dto';
import { PendingSlotResponseDto } from './dto/pending-slot-response.dto';
import { mapSlotToResponse } from './mappers/synced-slot.mapper';
import {
  SlotStatus,
  SyncedSlot,
  SyncedSlotDocument,
} from './schemas/synced-slot.schema';
import { WindoorClient } from './windoor.client';
import { parseDailyPage } from './windoor.parser';
import { matchSlot } from './windoor.rules';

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

@Injectable()
export class WindoorSyncService {
  private readonly logger = new Logger(WindoorSyncService.name);

  constructor(
    @InjectModel(SyncedSlot.name)
    private readonly slotModel: Model<SyncedSlotDocument>,
    private readonly entriesService: EntriesService,
    private readonly usersService: UsersService,
    private readonly client: WindoorClient,
    private readonly config: ConfigService,
  ) {}

  /** Names the user appears under on the tunnel page. */
  private aliases(): string[] {
    return (this.config.get<string>('WINDOOR_FLYER_NAMES') ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
  }

  @Cron('0 7 * * *', { timeZone: 'Europe/Madrid' })
  async syncDaily(): Promise<void> {
    const email = this.config.get<string>('WINDOOR_SYNC_USER_EMAIL');
    if (!this.client.isConfigured() || !email) return;

    try {
      const user = await this.usersService.findByEmail(email);
      if (!user) {
        this.logger.warn('WINDOOR_SYNC_USER_EMAIL does not match any user');
        return;
      }
      const result = await this.sync(user._id.toString(), {});
      this.logger.log(
        `Daily sync: ${result.imported} imported, ${result.pending} pending, ${result.failedDays.length} failed days`,
      );
    } catch (error) {
      this.logger.error('Daily sync failed', error as Error);
    }
  }

  async sync(
    userId: string,
    options: { from?: string; to?: string; dryRun?: boolean },
  ): Promise<SyncResultDto> {
    const aliases = this.aliases();
    if (!this.client.isConfigured() || aliases.length === 0) {
      throw new BadRequestException('Windoor sync is not configured');
    }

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

    const result: SyncResultDto = {
      from,
      to,
      dryRun,
      daysScanned: 0,
      imported: 0,
      pending: 0,
      skipped: 0,
      failedDays: [],
    };

    for (let i = 0; i < days.length; i += CONCURRENCY) {
      const batch = days.slice(i, i + CONCURRENCY);
      const pages = await Promise.allSettled(
        batch.map((day) => this.client.fetchDay(day)),
      );

      // Sequential on purpose: a day's slots write to the same collections
      for (const [index, page] of pages.entries()) {
        if (page.status === 'rejected') {
          result.failedDays.push(batch[index]);
          this.logger.warn(`Could not read ${batch[index]}`);
          continue;
        }
        result.daysScanned++;
        await this.processPage(userId, page.value, aliases, dryRun, result);
      }
    }

    return result;
  }

  private async processPage(
    userId: string,
    html: string,
    aliases: string[],
    dryRun: boolean,
    result: SyncResultDto,
  ): Promise<void> {
    for (const slot of parseDailyPage(html)) {
      const match = matchSlot(slot, aliases);
      if (!match) continue;

      const externalKey = `windoor:${slot.timestamp}`;
      const note = `${slot.time} · ${slot.title}`.slice(0, 300);

      if (dryRun) {
        const seen = await this.slotModel.exists({ user: userId, externalKey });
        if (seen) result.skipped++;
        else if (match.requiresConfirmation) result.pending++;
        else result.imported++;
        continue;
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
            status: match.requiresConfirmation
              ? SlotStatus.PENDING
              : SlotStatus.IMPORTED,
          },
        },
        { upsert: true },
      );

      if (!upserted.upsertedId) {
        result.skipped++;
        continue;
      }

      if (match.requiresConfirmation) {
        result.pending++;
        continue;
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
