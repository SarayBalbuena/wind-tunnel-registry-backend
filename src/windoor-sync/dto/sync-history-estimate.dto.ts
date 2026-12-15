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

  @ApiProperty({ description: 'There is nothing left to scan' })
  complete: boolean;
}
