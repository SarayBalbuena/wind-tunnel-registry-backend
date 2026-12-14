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
   * Names the user appears under on the tunnel schedule. Only names that
   * match the account name are ever used (see windoor.identity.ts).
   */
  @Prop({ type: [String], default: [] })
  windoorNames?: string[];
}

export const UserSchema = SchemaFactory.createForClass(User);
