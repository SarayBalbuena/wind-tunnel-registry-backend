import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WindoorDay, WindoorDayDocument } from './schemas/windoor-day.schema';
import type { ParsedSlot } from './windoor.parser';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A day that can still change (today, or just ended) is re-read after this. */
export const OPEN_DAY_TTL_MS = 15 * MINUTE_MS;
/**
 * A finished day with no slots is re-read after this: an empty answer may be
 * a login page or an outage rather than a real empty day.
 */
export const EMPTY_DAY_TTL_MS = 7 * DAY_MS;

const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);

/** The schedule of each day, kept in MongoDB and shared by all users. */
@Injectable()
export class WindoorDayCache {
  private readonly logger = new Logger(WindoorDayCache.name);

  constructor(
    @InjectModel(WindoorDay.name)
    private readonly dayModel: Model<WindoorDayDocument>,
  ) {}

  /** The stored slots for the day, or null when it must be read again. */
  async get(
    date: string,
    now: Date = new Date(),
  ): Promise<ParsedSlot[] | null> {
    try {
      const stored = await this.dayModel
        .findOne({ date })
        .lean<Pick<WindoorDay, 'slots' | 'fetchedAt'>>()
        .exec();
      if (!stored) return null;

      const age = now.getTime() - stored.fetchedAt.getTime();
      // Read after the day was over: nothing will change on it any more
      const closed = toIsoDate(stored.fetchedAt) > date;
      const maxAge = !closed
        ? OPEN_DAY_TTL_MS
        : stored.slots.length === 0
          ? EMPTY_DAY_TTL_MS
          : Infinity;
      return age < maxAge ? stored.slots : null;
    } catch (error) {
      // The cache only saves requests; never fail a sync because of it
      this.logger.warn(`Day cache unavailable: ${(error as Error).message}`);
      return null;
    }
  }

  async set(
    date: string,
    slots: ParsedSlot[],
    now: Date = new Date(),
  ): Promise<void> {
    try {
      await this.dayModel
        .updateOne(
          { date },
          { $set: { slots, fetchedAt: now } },
          { upsert: true },
        )
        .exec();
    } catch (error) {
      this.logger.warn(`Day cache not saved: ${(error as Error).message}`);
    }
  }
}
