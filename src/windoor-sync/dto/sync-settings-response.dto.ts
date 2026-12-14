import { ApiProperty } from '@nestjs/swagger';

export class SyncSettingsResponseDto {
  @ApiProperty({
    description: 'Whether the server can read the tunnel schedule right now',
  })
  available: boolean;

  @ApiProperty({
    type: [String],
    description:
      'Names this account may use, derived from the account name. Nothing else is accepted.',
    example: ['Saray Balbuena', 'Saray'],
  })
  allowedNames: string[];

  @ApiProperty({
    type: [String],
    description: 'Names currently used to find your flights',
    example: ['Saray'],
  })
  names: string[];
}
