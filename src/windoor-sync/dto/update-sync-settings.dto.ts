import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Letters, spaces, hyphens and apostrophes; empty clears the field. */
const NAME_PATTERN = /^$|^[\p{L}][\p{L} '’-]*$/u;

/** Nicknames may also carry numbers and dots ("Alex R.", "Alex2"). */
const ALIAS_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .'’-]*$/u;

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
    type: [Number],
    description:
      'Weekdays you fly, 0 (Sunday) to 6 (Saturday). Only these days are read from the tunnel for you.',
    example: [4],
    minItems: 1,
    maxItems: 7,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  @IsOptional()
  weekdays?: number[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Nicknames the tunnel registers you under. Flights found with them always need your confirmation.',
    example: ['Lexi'],
    maxItems: 3,
  })
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(40, { each: true })
  @Matches(ALIAS_PATTERN, {
    each: true,
    message: 'aliases may use letters, numbers, spaces, dots and hyphens',
  })
  @IsOptional()
  aliases?: string[];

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

  @ApiPropertyOptional({
    description:
      'Other accounts under the same name are also mine: their sessions are imported without asking. Off by default: two people can share a name.',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  ownOtherAccounts?: boolean;
}
