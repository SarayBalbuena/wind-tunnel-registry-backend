import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';

export class SyncHistoryDto {
  @ApiPropertyOptional({
    description:
      'First day to scan (YYYY-MM-DD). Leave it out to continue the scan where it stopped: the next period of about six months. An explicit range does not move that progress.',
    example: '2023-09-23',
  })
  @IsDateString()
  @IsOptional()
  from?: string;

  @ApiPropertyOptional({
    description:
      'Last day to scan (YYYY-MM-DD). Defaults to today when `from` is given.',
    example: '2024-03-31',
  })
  @IsDateString()
  @IsOptional()
  to?: string;
}
