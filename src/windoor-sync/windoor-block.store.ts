import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  WindoorState,
  WindoorStateDocument,
} from './schemas/windoor-state.schema';

const KEY = 'block';

/**
 * Remembers in MongoDB that the tunnel refused us, so every instance and every
 * restart keeps away until the block should be over.
 */
@Injectable()
export class WindoorBlockStore {
  private readonly logger = new Logger(WindoorBlockStore.name);

  constructor(
    @InjectModel(WindoorState.name)
    private readonly stateModel: Model<WindoorStateDocument>,
  ) {}

  /** When the block ends, or null when there is none (or it already ended). */
  async get(now: Date = new Date()): Promise<Date | null> {
    try {
      const state = await this.stateModel
        .findOne({ key: KEY })
        .lean<Pick<WindoorState, 'blockedUntil'>>()
        .exec();
      const until = state?.blockedUntil;
      return until && until.getTime() > now.getTime() ? until : null;
    } catch (error) {
      this.logger.warn(`Block state unavailable: ${(error as Error).message}`);
      return null;
    }
  }

  async set(until: Date): Promise<void> {
    try {
      await this.stateModel
        .updateOne(
          { key: KEY },
          { $set: { blockedUntil: until } },
          { upsert: true },
        )
        .exec();
    } catch (error) {
      this.logger.warn(`Block state not saved: ${(error as Error).message}`);
    }
  }
}
