import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SyncHistoryStatusDto {
  @ApiProperty({ description: 'A scan is running right now' })
  running: boolean;

  @ApiPropertyOptional({ example: '2023-09-23' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-14' })
  to?: string;

  @ApiProperty({ description: 'Ranges of up to 31 days the scan is split in' })
  chunks: number;

  @ApiProperty({ description: 'Ranges finished so far' })
  done: number;

  @ApiProperty({ description: 'Entries created so far' })
  imported: number;

  @ApiProperty({ description: 'Slots waiting for confirmation so far' })
  pending: number;

  @ApiProperty({ description: 'Slots left alone: already in the logbook' })
  alreadyLogged: number;

  @ApiProperty({ description: 'Slots already seen in a previous sync' })
  skipped: number;

  @ApiProperty({
    description: 'Days the tunnel could not be read for; run the scan again',
  })
  failedDays: number;

  @ApiPropertyOptional({
    enum: ['CANCELLED', 'UNREACHABLE', 'LIMIT'],
    description:
      'Why the scan ended early: you stopped it, the tunnel stopped answering, or the hourly limit of requests to the tunnel was reached (run it again later)',
  })
  stopped?: 'CANCELLED' | 'UNREACHABLE' | 'LIMIT';
}
