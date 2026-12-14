import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, Schema as MongooseSchema } from 'mongoose';
import { FlightType } from '../../entries/schemas/entry.schema';

export type SyncedSlotDocument = HydratedDocument<SyncedSlot>;

export enum SlotStatus {
  /** Detected, waiting for the user to confirm or dismiss it. */
  PENDING = 'PENDING',
  /** An entry was created (automatically or after confirming). */
  IMPORTED = 'IMPORTED',
  DISMISSED = 'DISMISSED',
  /** The logbook already had an entry for that day and type, so nothing was created. */
  LOGGED = 'LOGGED',
}

/**
 * Ledger of every tunnel slot the sync has seen. It makes the sync idempotent
 * and means an entry the user deleted is not created again.
 */
@Schema({ timestamps: true })
export class SyncedSlot {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    select: false,
  })
  user: Types.ObjectId;

  /** `windoor:<unix seconds of the slot>` */
  @Prop({ type: String, required: true })
  externalKey: string;

  @Prop({ type: String, required: true })
  date: string;

  @Prop({ type: String, required: true })
  time: string;

  @Prop({ type: String, required: true, enum: FlightType })
  type: FlightType;

  @Prop({ type: Number, required: true, min: 1 })
  minutes: number;

  @Prop({ type: String })
  note?: string;

  /** Why the slot was only proposed. Absent when it was imported directly. */
  @Prop({ type: String })
  reason?: string;

  @Prop({ type: String, required: true, enum: SlotStatus })
  status: SlotStatus;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Entry' })
  entry?: Types.ObjectId;
}

export const SyncedSlotSchema = SchemaFactory.createForClass(SyncedSlot);

SyncedSlotSchema.index({ user: 1, externalKey: 1 }, { unique: true });
SyncedSlotSchema.index({ user: 1, status: 1, date: -1 });
