import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { FlightType } from '../entries/schemas/entry.schema';
import { PaymentsService } from '../payments/payments.service';
import { CreatePurchaseDto } from './dto/create-purchase.dto';
import { PurchaseResponseDto } from './dto/purchase-response.dto';
import { UpdatePurchaseDto } from './dto/update-purchase.dto';
import { mapPurchaseToResponse } from './mappers/purchase.mapper';
import { Purchase, PurchaseDocument } from './schemas/purchase.schema';

const round2 = (value: number) => Math.round(value * 100) / 100;

interface PurchaseShape {
  type: FlightType;
  quantity: number;
  paidQuantity?: number;
  totalPrice?: number;
  unitPrice?: number;
}

/** Validates the combination of fields and derives what is stored. */
export function normalizePurchase(shape: PurchaseShape): {
  paidQuantity?: number;
  totalPrice?: number;
} {
  const { type, quantity, paidQuantity, totalPrice, unitPrice } = shape;

  if (totalPrice !== undefined && unitPrice !== undefined) {
    throw new BadRequestException(
      'Send either totalPrice or unitPrice, not both',
    );
  }

  let paid: number | undefined;
  if (type === FlightType.INDIVIDUAL) {
    if (paidQuantity !== undefined) {
      throw new BadRequestException(
        'paidQuantity only applies to SHARED purchases',
      );
    }
  } else {
    paid = paidQuantity ?? quantity;
    if (paid > quantity) {
      throw new BadRequestException(
        'paidQuantity cannot be greater than quantity',
      );
    }
  }

  let total = totalPrice;
  if (unitPrice !== undefined) {
    total = round2(
      type === FlightType.INDIVIDUAL
        ? (unitPrice * quantity) / 60
        : unitPrice * (paid ?? quantity),
    );
  }

  return { paidQuantity: paid, totalPrice: total };
}

@Injectable()
export class PurchasesService {
  constructor(
    @InjectModel(Purchase.name)
    private readonly purchaseModel: Model<PurchaseDocument>,
    private readonly paymentsService: PaymentsService,
  ) {}

  async create(
    userId: string,
    dto: CreatePurchaseDto,
  ): Promise<PurchaseResponseDto> {
    const { paidQuantity, totalPrice } = normalizePurchase(dto);

    const purchase = await this.purchaseModel.create({
      type: dto.type,
      date: dto.date,
      quantity: dto.quantity,
      paidQuantity,
      totalPrice,
      note: dto.note,
      user: userId,
    });
    return mapPurchaseToResponse(purchase);
  }

  async findAll(userId: string): Promise<PurchaseResponseDto[]> {
    const [purchases, coverage] = await Promise.all([
      this.purchaseModel
        .find({ user: userId })
        .sort({ date: -1, createdAt: -1 })
        .exec(),
      this.paymentsService.getCoverage(userId),
    ]);

    return purchases.map((purchase) =>
      mapPurchaseToResponse(
        purchase,
        coverage.byPurchase.get(purchase._id.toString()),
      ),
    );
  }

  async update(
    id: string,
    userId: string,
    dto: UpdatePurchaseDto,
  ): Promise<PurchaseResponseDto> {
    const current = await this.purchaseModel
      .findOne({ _id: id, user: userId })
      .exec();
    if (!current) throw new NotFoundException('Purchase not found');

    const type = dto.type ?? current.type;
    const typeChanged = type !== current.type;
    const quantity = dto.quantity ?? current.quantity;
    // A kept paidQuantity only makes sense for the same type
    const paidQuantity =
      dto.paidQuantity ?? (typeChanged ? undefined : current.paidQuantity);

    let totalPrice: number | undefined;
    if (dto.totalPrice !== undefined) totalPrice = dto.totalPrice ?? undefined;
    else if (dto.unitPrice === undefined) totalPrice = current.totalPrice;

    const normalized = normalizePurchase({
      type,
      quantity,
      paidQuantity,
      totalPrice,
      unitPrice: dto.unitPrice,
    });

    current.set({
      type,
      date: dto.date ?? current.date,
      quantity,
      paidQuantity: normalized.paidQuantity,
      totalPrice: normalized.totalPrice,
      note: dto.note ?? current.note,
    });
    const saved = await current.save();
    return mapPurchaseToResponse(saved);
  }

  async remove(id: string, userId: string) {
    const purchase = await this.purchaseModel
      .findOneAndDelete({ _id: id, user: userId })
      .exec();
    if (!purchase) throw new NotFoundException('Purchase not found');
    return { ok: true };
  }
}
