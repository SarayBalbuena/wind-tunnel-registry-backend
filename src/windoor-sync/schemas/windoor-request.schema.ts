import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type WindoorRequestDocument = HydratedDocument<WindoorRequest>;

/** One request made to the tunnel. MongoDB deletes it after an hour. */
@Schema({ timestamps: false })
export class WindoorRequest {
  @Prop({ type: Date, required: true, expires: 60 * 60 })
  at: Date;
}

export const WindoorRequestSchema =
  SchemaFactory.createForClass(WindoorRequest);
