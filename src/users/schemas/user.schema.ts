import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true })
export class User {
  @Prop({ unique: true, sparse: true })
  googleId?: string;

  @Prop({ required: true, unique: true })
  email: string;

  @Prop({ required: true })
  displayName: string;

  @Prop({ type: String })
  picture?: string;

  /**
   * Whether the tunnel schedule sync runs for this user. Not exposed or
   * editable through the API: an operator turns it on directly in the database.
   */
  @Prop({ type: Boolean, default: false })
  windoorSyncEnabled?: boolean;

  /** Names the user appears under on the tunnel schedule, e.g. "Saray". */
  @Prop({ type: [String], default: [] })
  windoorNames?: string[];
}

export const UserSchema = SchemaFactory.createForClass(User);
