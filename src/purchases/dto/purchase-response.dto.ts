import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FlightType } from '../../entries/schemas/entry.schema';
import { PurchaseUnit } from '../schemas/purchase.schema';

export class PurchaseResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the purchase',
    example: '60d5ecb8b39c0c001f8e4e1a',
  })
  id: string;

  @ApiProperty({
    enum: FlightType,
    enumName: 'FlightType',
    example: FlightType.INDIVIDUAL,
  })
  type: FlightType;

  @ApiProperty({
    enum: PurchaseUnit,
    enumName: 'PurchaseUnit',
    example: PurchaseUnit.MINUTES,
    description: 'What quantity is measured in',
  })
  unit: PurchaseUnit;

  @ApiProperty({ example: '2026-10-01' })
  date: string;

  @ApiProperty({ description: 'Minutes or sessions received', example: 300 })
  quantity: number;

  @ApiPropertyOptional({
    description: 'SHARED only: sessions paid for',
    example: 3,
  })
  paidQuantity?: number;

  @ApiPropertyOptional({
    description: 'Total paid; absent when the price is unknown',
    example: 3000,
  })
  totalPrice?: number;

  @ApiPropertyOptional({
    description: 'Per hour (INDIVIDUAL) or per paid session (SHARED)',
    example: 600,
  })
  unitPrice?: number;

  @ApiPropertyOptional({ example: '5 h pack' })
  note?: string;

  @ApiPropertyOptional({
    description: 'Units already used by flights. Only in the list.',
    example: 255,
  })
  used?: number;

  @ApiPropertyOptional({
    description: 'Units still available. Only in the list.',
    example: 45,
  })
  remaining?: number;
}
