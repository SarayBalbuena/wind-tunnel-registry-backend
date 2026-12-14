import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PendingSlotResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: '2026-10-29' })
  date: string;

  @ApiProperty({ example: '20:30' })
  time: string;

  @ApiProperty({ example: 5 })
  minutes: number;

  @ApiPropertyOptional({ example: '20:30 · Reserved - SOUTH' })
  note?: string;
}
