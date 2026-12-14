import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FlightType } from '../../entries/schemas/entry.schema';
import { PurchaseUnit } from '../../purchases/schemas/purchase.schema';

export class EntryCoverageDto {
  @ApiProperty({
    enum: ['PAID', 'BONUS', 'PARTIAL', 'UNPAID'],
    example: 'PAID',
    description:
      'PAID: covered by a purchase. BONUS: free session of a bundle. PARTIAL: only part of the minutes covered. UNPAID: not covered.',
  })
  status: 'PAID' | 'BONUS' | 'PARTIAL' | 'UNPAID';

  @ApiPropertyOptional({
    description: 'Minutes not covered, for PARTIAL individual entries',
    example: 75,
  })
  uncoveredMinutes?: number;
}

export class PaymentStatusByTypeDto {
  @ApiProperty({
    enum: FlightType,
    enumName: 'FlightType',
    example: FlightType.INDIVIDUAL,
  })
  type: FlightType;

  @ApiProperty({ enum: PurchaseUnit, enumName: 'PurchaseUnit' })
  unit: PurchaseUnit;

  @ApiProperty({ description: 'Minutes or sessions flown', example: 375 })
  flown: number;

  @ApiProperty({ description: 'Units covered by purchases', example: 300 })
  covered: number;

  @ApiProperty({ description: 'Units not covered', example: 75 })
  uncovered: number;

  @ApiProperty({
    description: 'Units still available in purchases',
    example: 0,
  })
  packRemaining: number;

  @ApiProperty({
    description: 'Sum of the known purchase prices',
    example: 3000,
  })
  amountPaid: number;

  @ApiProperty({
    description:
      'Estimated amount still to pay; null when some uncovered units have no known price',
    example: null,
    nullable: true,
    type: Number,
  })
  amountOwed: number | null;
}

export class PaymentStatusDto {
  @ApiProperty({ type: [PaymentStatusByTypeDto] })
  byType: PaymentStatusByTypeDto[];
}
