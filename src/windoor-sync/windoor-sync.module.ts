import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { EntriesModule } from '../entries/entries.module';
import { UsersModule } from '../users/users.module';
import { SyncedSlot, SyncedSlotSchema } from './schemas/synced-slot.schema';
import { WindoorDay, WindoorDaySchema } from './schemas/windoor-day.schema';
import {
  WindoorState,
  WindoorStateSchema,
} from './schemas/windoor-state.schema';
import {
  WindoorRequest,
  WindoorRequestSchema,
} from './schemas/windoor-request.schema';
import { WindoorClient } from './windoor.client';
import { WindoorBudgetStore } from './windoor-budget.store';
import { WindoorBlockStore } from './windoor-block.store';
import { WindoorDayCache } from './windoor-day.cache';
import { WindoorSyncController } from './windoor-sync.controller';
import { WindoorSyncService } from './windoor-sync.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SyncedSlot.name, schema: SyncedSlotSchema },
      { name: WindoorDay.name, schema: WindoorDaySchema },
      { name: WindoorState.name, schema: WindoorStateSchema },
      { name: WindoorRequest.name, schema: WindoorRequestSchema },
    ]),
    // Per user (the guard runs after JwtAuthGuard), shared by the sync and the
    // settings routes: each sync reads up to 31 pages from the tunnel.
    ThrottlerModule.forRoot([
      {
        name: 'windoor-sync',
        ttl: 60 * 60 * 1000,
        limit: 10,
        getTracker: (req: Record<string, any>) =>
          String((req.user as { _id?: unknown } | undefined)?._id ?? req.ip),
      },
    ]),
    EntriesModule,
    UsersModule,
  ],
  controllers: [WindoorSyncController],
  providers: [
    WindoorSyncService,
    WindoorClient,
    WindoorDayCache,
    WindoorBlockStore,
    WindoorBudgetStore,
  ],
})
export class WindoorSyncModule {}
