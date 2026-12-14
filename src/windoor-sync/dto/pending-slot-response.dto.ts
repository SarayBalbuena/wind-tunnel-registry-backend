import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FlightType } from '../../entries/schemas/entry.schema';

export class PendingSlotResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: '2026-10-29' })
  date: string;

  @ApiProperty({ example: '20:30' })
  time: string;

  @ApiProperty({ example: 5 })
  minutes: number;

  @ApiProperty({ enum: FlightType, enumName: 'FlightType' })
  type: FlightType;

  @ApiPropertyOptional({ example: '20:30 · Reserved - SOUTH' })
  note?: string;

  @ApiPropertyOptional({
    enum: [
      'UNVERIFIED',
      'OTHER_USER',
      'DUPLICATE_NAME',
      'FIRST_NAME',
      'SHARED',
    ],
    description: 'Why this needs your confirmation',
  })
  reason?: string;
}
