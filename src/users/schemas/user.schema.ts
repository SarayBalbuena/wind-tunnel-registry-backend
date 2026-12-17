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

  /** Profile name, editable. Names built from it are never trusted on their own. */
  @Prop({ type: String })
  firstName?: string;

  /** Profile surname(s), editable. */
  @Prop({ type: String })
  lastName?: string;

  /**
   * Names the user chose to look for on the tunnel schedule. Only names
   * allowed for the account are ever used (see windoor.identity.ts).
   */
  @Prop({ type: [String], default: [] })
  windoorNames?: string[];

  /** Weekdays the user flies (0 Sunday … 6 Saturday). Empty uses the server default. */
  @Prop({ type: [Number], default: [] })
  windoorWeekdays?: number[];

  /** Nicknames the tunnel registers the user under. Matches always ask first. */
  @Prop({ type: [String], default: [] })
  windoorAliases?: string[];

  /** Import first-name-only matches of verified names without asking. */
  @Prop({ type: Boolean, default: false })
  windoorTrustFirstName?: boolean;

  /** Other accounts under the same name are also the user's: no doubt about sharing it. */
  @Prop({ type: Boolean, default: false })
  windoorOwnOtherAccounts?: boolean;

  /** Last day (YYYY-MM-DD) up to which the history scan has read the tunnel without gaps. */
  @Prop({ type: String })
  windoorHistoryScannedUntil?: string;

  /**
   * Oldest day (YYYY-MM-DD) the history scan has read back to, without gaps,
   * since it started from the newest days. It goes back towards
   * `windoorHistoryScannedUntil` (or the start of the logbook).
   */
  @Prop({ type: String })
  windoorHistoryScannedFrom?: string;

  /** When the user last started a history scan; scans need a pause between them. */
  @Prop({ type: Date })
  windoorHistoryStartedAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
