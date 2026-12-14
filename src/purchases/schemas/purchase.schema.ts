import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, Schema as MongooseSchema } from 'mongoose';
import { FlightType } from '../../entries/schemas/entry.schema';

export type PurchaseDocument = HydratedDocument<Purchase>;

/** Individual time is bought in minutes, group time in sessions. */
export enum PurchaseUnit {
  MINUTES = 'MINUTES',
  SESSIONS = 'SESSIONS',
}

export const unitForType = (type: FlightType): PurchaseUnit =>
  type === FlightType.INDIVIDUAL ? PurchaseUnit.MINUTES : PurchaseUnit.SESSIONS;

@Schema({ timestamps: true })
export class Purchase {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    select: false,
  })
  user: Types.ObjectId;

  @Prop({ type: String, required: true, enum: FlightType })
  type: FlightType;

  @Prop({ type: String, required: true })
  date: string;

  /** What you receive: minutes (INDIVIDUAL) or sessions (SHARED). */
  @Prop({ type: Number, required: true, min: 1 })
  quantity: number;

  /** SHARED only: sessions you pay for, e.g. 3 of a 4-session bundle. */
  @Prop({ type: Number, min: 1 })
  paidQuantity?: number;

  /** Money paid for the whole purchase; unknown when absent. */
  @Prop({ type: Number, min: 0 })
  totalPrice?: number;

  @Prop({ type: String })
  note?: string;
}

export const PurchaseSchema = SchemaFactory.createForClass(Purchase);

PurchaseSchema.index({ user: 1, date: -1 });
