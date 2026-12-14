import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Entry, EntryDocument } from '../entries/schemas/entry.schema';
import {
  Purchase,
  PurchaseDocument,
} from '../purchases/schemas/purchase.schema';
import { CoverageResult, computeCoverage } from './coverage';
import { PaymentStatusDto } from './dto/payment-status.dto';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectModel(Entry.name) private readonly entryModel: Model<EntryDocument>,
    @InjectModel(Purchase.name)
    private readonly purchaseModel: Model<PurchaseDocument>,
  ) {}

  /** Matches every entry of the user to their purchases, oldest first. */
  async getCoverage(userId: string): Promise<CoverageResult> {
    const [entries, purchases] = await Promise.all([
      this.entryModel
        .find({ user: userId })
        .sort({ date: 1, createdAt: 1 })
        .lean()
        .exec(),
      this.purchaseModel
        .find({ user: userId })
        .sort({ date: 1, createdAt: 1 })
        .lean()
        .exec(),
    ]);

    return computeCoverage(
      entries.map((entry) => ({
        id: entry._id.toString(),
        type: entry.type,
        minutes: entry.minutes,
        price: entry.price,
      })),
      purchases.map((purchase) => ({
        id: purchase._id.toString(),
        type: purchase.type,
        quantity: purchase.quantity,
        paidQuantity: purchase.paidQuantity,
        totalPrice: purchase.totalPrice,
      })),
    );
  }

  async getPaymentStatus(userId: string): Promise<PaymentStatusDto> {
    const { byType } = await this.getCoverage(userId);
    return { byType };
  }
}
