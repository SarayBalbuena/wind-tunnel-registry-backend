import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SyncHistoryEstimateDto {
  @ApiProperty({
    example: '2023-09-23',
    description: 'First day of the next scan',
  })
  from: string;

  @ApiProperty({
    example: '2024-03-26',
    description: 'Last day of the next scan',
  })
  to: string;

  @ApiProperty({
    example: 27,
    description:
      'Days of the period on the weekdays you fly. Days already stored are not asked of the tunnel again, so it can take less.',
  })
  days: number;

  @ApiProperty({
    example: 2,
    description: 'Rough duration, at least 1 when there are days',
  })
  estimatedMinutes: number;

  @ApiPropertyOptional({
    example: '2023-09-22',
    description: 'The history has been read without gaps up to this day',
  })
  scannedUntil?: string;

  @ApiPropertyOptional({
    example: '2026-06-15',
    description:
      'Scans go from the newest days backwards: everything from this day to the first scan has been read without gaps',
  })
  scannedFrom?: string;

  @ApiPropertyOptional({
    example: '2026-12-15T18:30:00.000Z',
    description:
      'Set while a pause between scans is running: the next scan can start at this moment',
  })
  nextScanAt?: string;

  @ApiProperty({ description: 'There is nothing left to scan' })
  complete: boolean;
}
