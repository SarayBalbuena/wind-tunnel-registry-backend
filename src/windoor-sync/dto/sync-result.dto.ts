import { ApiProperty } from '@nestjs/swagger';

export class SyncResultDto {
  @ApiProperty({ example: '2026-12-01' })
  from: string;

  @ApiProperty({ example: '2026-12-14' })
  to: string;

  @ApiProperty()
  dryRun: boolean;

  @ApiProperty({ description: 'Days read from the tunnel page' })
  daysScanned: number;

  @ApiProperty({ description: 'Individual entries created (or to create)' })
  imported: number;

  @ApiProperty({ description: 'Shared slots waiting for confirmation' })
  pending: number;

  @ApiProperty({ description: 'Slots already seen in a previous sync' })
  skipped: number;

  @ApiProperty({
    type: [String],
    description: 'Days that could not be read; the next sync retries them',
  })
  failedDays: string[];
}
