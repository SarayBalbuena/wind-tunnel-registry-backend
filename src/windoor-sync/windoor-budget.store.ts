import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  WindoorRequest,
  WindoorRequestDocument,
} from './schemas/windoor-request.schema';

export const BUDGET_WINDOW_MS = 60 * 60 * 1000;

/**
 * Counts the requests made to the tunnel in the last hour, for every user and
 * instance together, so a hard cap can hold however many people sync.
 */
@Injectable()
export class WindoorBudgetStore {
  private readonly logger = new Logger(WindoorBudgetStore.name);

  constructor(
    @InjectModel(WindoorRequest.name)
    private readonly requestModel: Model<WindoorRequestDocument>,
  ) {}

  /** Requests in the last hour. 0 when MongoDB fails: the cap is best effort. */
  async used(now: Date = new Date()): Promise<number> {
    try {
      return await this.requestModel
        .countDocuments({
          at: { $gt: new Date(now.getTime() - BUDGET_WINDOW_MS) },
        })
        .exec();
    } catch (error) {
      this.logger.warn(
        `Request budget unavailable: ${(error as Error).message}`,
      );
      return 0;
    }
  }

  async record(now: Date = new Date()): Promise<void> {
    try {
      await this.requestModel.create({ at: now });
    } catch (error) {
      this.logger.warn(`Request not counted: ${(error as Error).message}`);
    }
  }
}
