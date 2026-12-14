import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { FlightType } from '../../entries/schemas/entry.schema';

export class UpdatePurchaseDto {
  @ApiPropertyOptional({
    enum: FlightType,
    enumName: 'FlightType',
    example: FlightType.INDIVIDUAL,
  })
  @IsEnum(FlightType)
  @IsOptional()
  type?: FlightType;

  @ApiPropertyOptional({ example: '2026-10-01' })
  @IsDateString()
  @IsOptional()
  date?: string;

  @ApiPropertyOptional({ example: 300, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  @IsOptional()
  quantity?: number;

  @ApiPropertyOptional({ example: 3, minimum: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  paidQuantity?: number;

  @ApiPropertyOptional({
    description: 'Send null to clear the price (unknown).',
    example: 3000,
    nullable: true,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  totalPrice?: number | null;

  @ApiPropertyOptional({
    description:
      'Manual price per hour or per paid session; replaces the total.',
    example: 600,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  unitPrice?: number;

  @ApiPropertyOptional({ example: '5 h pack' })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  note?: string;
}
