import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { FlightType } from '../../entries/schemas/entry.schema';

export class CreatePurchaseDto {
  @ApiProperty({
    enum: FlightType,
    enumName: 'FlightType',
    example: FlightType.INDIVIDUAL,
    description: 'Flight type the purchase covers',
  })
  @IsEnum(FlightType)
  @IsNotEmpty()
  type: FlightType;

  @ApiProperty({
    description: 'Date of the purchase in YYYY-MM-DD format',
    example: '2026-10-01',
  })
  @IsDateString()
  @IsNotEmpty()
  date: string;

  @ApiProperty({
    description:
      'Minutes received (INDIVIDUAL) or sessions received (SHARED), e.g. 300 for a 5 h pack',
    example: 300,
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity: number;

  @ApiPropertyOptional({
    description:
      'SHARED only: sessions you pay for. A 4-session bundle paying 3 sends quantity 4 and paidQuantity 3. Defaults to quantity.',
    example: 3,
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  @IsOptional()
  paidQuantity?: number;

  @ApiPropertyOptional({
    description:
      'Total paid for the whole purchase. Leave out when the price is unknown. Send either totalPrice or unitPrice.',
    example: 3000,
    minimum: 0,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  totalPrice?: number;

  @ApiPropertyOptional({
    description:
      'Manual price per hour (INDIVIDUAL) or per paid session (SHARED); the total is derived from it. Send either totalPrice or unitPrice.',
    example: 600,
    minimum: 0,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  unitPrice?: number;

  @ApiPropertyOptional({
    description: 'Additional notes about the purchase',
    example: '5 h pack',
  })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  note?: string;
}
