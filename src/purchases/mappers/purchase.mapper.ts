import { FlightType } from '../../entries/schemas/entry.schema';
import { PurchaseResponseDto } from '../dto/purchase-response.dto';
import { PurchaseDocument, unitForType } from '../schemas/purchase.schema';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Per hour for INDIVIDUAL, per paid session for SHARED. */
export function getUnitPrice(
  type: FlightType,
  quantity: number,
  paidQuantity: number | undefined,
  totalPrice: number | undefined,
): number | undefined {
  if (totalPrice === undefined || totalPrice === null) return undefined;

  return type === FlightType.INDIVIDUAL
    ? round2((totalPrice / quantity) * 60)
    : round2(totalPrice / (paidQuantity ?? quantity));
}

export function mapPurchaseToResponse(
  purchase: PurchaseDocument,
  usage?: { used: number; remaining: number },
): PurchaseResponseDto {
  return {
    id: purchase._id.toString(),
    type: purchase.type,
    unit: unitForType(purchase.type),
    date: purchase.date,
    quantity: purchase.quantity,
    paidQuantity: purchase.paidQuantity,
    totalPrice: purchase.totalPrice,
    unitPrice: getUnitPrice(
      purchase.type,
      purchase.quantity,
      purchase.paidQuantity,
      purchase.totalPrice,
    ),
    note: purchase.note,
    ...(usage && { used: usage.used, remaining: usage.remaining }),
  };
}
