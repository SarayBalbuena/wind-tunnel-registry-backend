import { ApiProperty } from '@nestjs/swagger';

export class SyncSettingsResponseDto {
  @ApiProperty({
    description:
      'Whether the schedule sync is turned on for this account (set by an operator)',
  })
  enabled: boolean;

  @ApiProperty({ type: [String], example: ['Saray'] })
  names: string[];
}
