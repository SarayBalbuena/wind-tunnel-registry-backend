import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateSyncSettingsDto {
  @ApiProperty({
    type: [String],
    description:
      'Names you appear under on the tunnel schedule, matched whole. An empty list pauses the sync.',
    example: ['Saray', 'Saray Balbuena'],
    maxItems: 5,
  })
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(60, { each: true })
  names: string[];
}
