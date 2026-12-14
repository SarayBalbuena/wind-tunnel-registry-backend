import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Letters, spaces, hyphens and apostrophes; empty clears the field. */
const NAME_PATTERN = /^$|^[\p{L}][\p{L} '’-]*$/u;

export class UpdateSyncSettingsDto {
  @ApiPropertyOptional({
    description:
      'First name. Only accepted when your account name does not provide one.',
    example: 'Alex',
  })
  @IsString()
  @MaxLength(40)
  @Matches(NAME_PATTERN, { message: 'firstName has invalid characters' })
  @IsOptional()
  firstName?: string;

  @ApiPropertyOptional({
    description:
      'Surname(s). Only accepted when your account name does not provide them. Names built from it always need your confirmation.',
    example: 'Rivera Gómez',
  })
  @IsString()
  @MaxLength(60)
  @Matches(NAME_PATTERN, { message: 'lastName has invalid characters' })
  @IsOptional()
  lastName?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Names to look for on the tunnel schedule. Each one must be in allowedNames. An empty list pauses the sync.',
    example: ['Alex'],
    maxItems: 5,
  })
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(60, { each: true })
  @IsOptional()
  names?: string[];

  @ApiPropertyOptional({
    description:
      'Import matches on a verified first name alone without asking. Off by default: two people can share a first name.',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  trustFirstName?: boolean;
}
