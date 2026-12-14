import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EntriesModule } from '../entries/entries.module';
import { UsersModule } from '../users/users.module';
import { SyncedSlot, SyncedSlotSchema } from './schemas/synced-slot.schema';
import { WindoorClient } from './windoor.client';
import { WindoorSyncController } from './windoor-sync.controller';
import { WindoorSyncService } from './windoor-sync.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SyncedSlot.name, schema: SyncedSlotSchema },
    ]),
    EntriesModule,
    UsersModule,
  ],
  controllers: [WindoorSyncController],
  providers: [WindoorSyncService, WindoorClient],
})
export class WindoorSyncModule {}
