import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsOptional } from 'class-validator';

export class SyncWindoorDto {
  @ApiPropertyOptional({
    description: 'First day to sync (YYYY-MM-DD). Defaults to 14 days ago.',
    example: '2023-09-23',
  })
  @IsDateString()
  @IsOptional()
  from?: string;

  @ApiPropertyOptional({
    description: 'Last day to sync (YYYY-MM-DD). Defaults to today.',
    example: '2023-10-23',
  })
  @IsDateString()
  @IsOptional()
  to?: string;

  @ApiPropertyOptional({
    description: 'Only report what would be created; write nothing.',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  dryRun?: boolean;
}
