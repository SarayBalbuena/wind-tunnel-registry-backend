import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type WindoorStateDocument = HydratedDocument<WindoorState>;

/** Small shared state of the tunnel connection, one document per key. */
@Schema({ timestamps: false })
export class WindoorState {
  @Prop({ type: String, required: true, unique: true })
  key: string;

  /** Nothing is asked of the tunnel before this moment. */
  @Prop({ type: Date })
  blockedUntil?: Date;
}

export const WindoorStateSchema = SchemaFactory.createForClass(WindoorState);
