import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { ParsedSlot } from '../windoor.parser';

export type WindoorDayDocument = HydratedDocument<WindoorDay>;

/**
 * What the tunnel's schedule said for one day, shared by every user so the
 * tunnel is asked once per day instead of once per user.
 */
@Schema({ timestamps: false })
export class WindoorDay {
  /** YYYY-MM-DD */
  @Prop({ type: String, required: true, unique: true })
  date: string;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  slots: ParsedSlot[];

  @Prop({ type: Date, required: true })
  fetchedAt: Date;
}

export const WindoorDaySchema = SchemaFactory.createForClass(WindoorDay);
