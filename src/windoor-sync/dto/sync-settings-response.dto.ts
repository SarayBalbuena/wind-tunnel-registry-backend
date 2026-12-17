import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ScheduleNameDto {
  @ApiProperty({ example: 'Alex Rivera' })
  name: string;

  @ApiProperty({
    enum: ['FULL', 'FIRST'],
    description: 'FIRST is a first name alone, which several people can share',
  })
  kind: 'FULL' | 'FIRST';

  @ApiProperty({
    enum: ['ACCOUNT', 'PROFILE', 'ALIAS'],
    description:
      'ACCOUNT comes from the account name; PROFILE from a surname you added; ALIAS from a nickname you added',
  })
  origin: 'ACCOUNT' | 'PROFILE' | 'ALIAS';

  @ApiProperty({
    description:
      'Comes from the account name. Unverified names always need your confirmation.',
  })
  verified: boolean;
}

export class SyncSettingsResponseDto {
  @ApiProperty({
    description: 'Whether the server can read the tunnel schedule right now',
  })
  available: boolean;

  @ApiPropertyOptional({
    example: '2026-12-15T18:30:00.000Z',
    description:
      'Set while the tunnel is refusing requests: nothing is asked of it before this moment, so syncing will fail until then',
  })
  blockedUntil?: string;

  @ApiProperty({
    type: [Number],
    example: [4],
    description:
      'Weekdays read for you, 0 (Sunday) to 6 (Saturday): the ones you chose, or the server default. Other days are never requested.',
  })
  weekdays: number[];

  @ApiProperty({
    description:
      'Whether the tunnel is also read automatically every morning. When false it is only read on request.',
  })
  autoSync: boolean;

  @ApiProperty({ example: 'Alex' })
  firstName: string;

  @ApiProperty({ example: 'Rivera' })
  lastName: string;

  @ApiProperty({
    description: 'False when the first name comes from the account',
  })
  firstNameEditable: boolean;

  @ApiProperty({
    description: 'False when the surname(s) come from the account',
  })
  lastNameEditable: boolean;

  @ApiProperty({ type: [String], example: ['Lexi'] })
  aliases: string[];

  @ApiProperty()
  trustFirstName: boolean;

  @ApiProperty()
  ownOtherAccounts: boolean;

  @ApiProperty({ type: [ScheduleNameDto] })
  allowedNames: ScheduleNameDto[];

  @ApiProperty({
    type: [String],
    description: 'Names currently used to find your flights',
    example: ['Alex'],
  })
  names: string[];
}
