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
      'Names to look for on the tunnel schedule. Each one must match your account name (see allowedNames). An empty list pauses the sync.',
    example: ['Saray'],
    maxItems: 5,
  })
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(60, { each: true })
  names: string[];
}
