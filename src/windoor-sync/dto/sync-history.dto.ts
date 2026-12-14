import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';

export class SyncHistoryDto {
  @ApiPropertyOptional({
    description: 'First day to scan (YYYY-MM-DD). Defaults to 2023-09-23.',
    example: '2023-09-23',
  })
  @IsDateString()
  @IsOptional()
  from?: string;
}
