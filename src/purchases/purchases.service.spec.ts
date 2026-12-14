import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { FlightType } from '../entries/schemas/entry.schema';
import { PaymentsService } from '../payments/payments.service';
import { normalizePurchase, PurchasesService } from './purchases.service';
import { Purchase } from './schemas/purchase.schema';

describe('normalizePurchase', () => {
  it('should derive the total of an individual pack from the price per hour', () => {
    expect(
      normalizePurchase({
        type: FlightType.INDIVIDUAL,
        quantity: 300,
        unitPrice: 600,
      }),
    ).toEqual({ paidQuantity: undefined, totalPrice: 3000 });
  });

  it('should derive the total of a bundle from the price per paid session', () => {
    expect(
      normalizePurchase({
        type: FlightType.SHARED,
        quantity: 4,
        paidQuantity: 3,
        unitPrice: 60,
      }),
    ).toEqual({ paidQuantity: 3, totalPrice: 180 });
  });

  it('should default paidQuantity to quantity for group purchases', () => {
    expect(
      normalizePurchase({ type: FlightType.SHARED, quantity: 2 }).paidQuantity,
    ).toBe(2);
  });

  it('should keep an unknown price unknown', () => {
    expect(
      normalizePurchase({ type: FlightType.INDIVIDUAL, quantity: 60 })
        .totalPrice,
    ).toBeUndefined();
  });

  it.each([
    {
      name: 'both prices',
      shape: {
        type: FlightType.INDIVIDUAL,
        quantity: 60,
        totalPrice: 1,
        unitPrice: 1,
      },
    },
    {
      name: 'paidQuantity on an individual purchase',
      shape: { type: FlightType.INDIVIDUAL, quantity: 60, paidQuantity: 1 },
    },
    {
      name: 'paidQuantity above quantity',
      shape: { type: FlightType.SHARED, quantity: 3, paidQuantity: 4 },
    },
  ])('should reject $name', ({ shape }) => {
    expect(() => normalizePurchase(shape)).toThrow(BadRequestException);
  });
});

describe('PurchasesService', () => {
  let service: PurchasesService;
  const userId = '64b7f0c2a1b2c3d4e5f60718';

  const makeDoc = (overrides: Record<string, unknown> = {}) => ({
    _id: { toString: () => 'p1' },
    type: FlightType.INDIVIDUAL,
    date: '2026-10-01',
    quantity: 300,
    totalPrice: 3000,
    set: vi.fn(),
    save: vi.fn().mockImplementation(function (this: unknown) {
      return Promise.resolve(this);
    }),
    ...overrides,
  });

  const mockModel = {
    create: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    findOneAndDelete: vi.fn(),
  };
  const mockPayments = { getCoverage: vi.fn() };
  const exec = (value: unknown) => ({ exec: vi.fn().mockResolvedValue(value) });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PurchasesService,
        { provide: getModelToken(Purchase.name), useValue: mockModel },
        { provide: PaymentsService, useValue: mockPayments },
      ],
    }).compile();
    service = module.get(PurchasesService);
    vi.clearAllMocks();
  });

  describe('create', () => {
    it('should store the derived total with the authenticated user last', async () => {
      mockModel.create.mockResolvedValue(makeDoc());

      const result = await service.create(userId, {
        type: FlightType.INDIVIDUAL,
        date: '2026-10-01',
        quantity: 300,
        unitPrice: 600,
      });

      expect(mockModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ totalPrice: 3000, user: userId }),
      );
      expect(result).toMatchObject({
        id: 'p1',
        unit: 'MINUTES',
        unitPrice: 600,
      });
      expect(result).not.toHaveProperty('user');
    });
  });

  describe('findAll', () => {
    it('should add how much of each purchase has been used', async () => {
      mockModel.find.mockReturnValue({
        sort: vi.fn().mockReturnValue(exec([makeDoc()])),
      });
      mockPayments.getCoverage.mockResolvedValue({
        byPurchase: new Map([['p1', { used: 255, remaining: 45 }]]),
      });

      const [purchase] = await service.findAll(userId);

      expect(purchase).toMatchObject({ used: 255, remaining: 45 });
    });
  });

  describe('update', () => {
    it("should throw NotFoundException when the purchase is not the user's", async () => {
      mockModel.findOne.mockReturnValue(exec(null));

      await expect(
        service.update('p1', userId, { quantity: 60 }),
      ).rejects.toThrow(NotFoundException);
      expect(mockModel.findOne).toHaveBeenCalledWith({
        _id: 'p1',
        user: userId,
      });
    });

    it('should keep the price when only the quantity changes', async () => {
      const doc = makeDoc();
      mockModel.findOne.mockReturnValue(exec(doc));

      await service.update('p1', userId, { quantity: 600 });

      expect(doc.set).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: 600, totalPrice: 3000 }),
      );
    });

    it('should clear the price when totalPrice is null', async () => {
      const doc = makeDoc();
      mockModel.findOne.mockReturnValue(exec(doc));

      await service.update('p1', userId, { totalPrice: null });

      expect(doc.set).toHaveBeenCalledWith(
        expect.objectContaining({ totalPrice: undefined }),
      );
    });

    it('should drop paidQuantity when the type changes to individual', async () => {
      const doc = makeDoc({
        type: FlightType.SHARED,
        quantity: 4,
        paidQuantity: 3,
      });
      mockModel.findOne.mockReturnValue(exec(doc));

      await service.update('p1', userId, {
        type: FlightType.INDIVIDUAL,
        quantity: 60,
      });

      expect(doc.set).toHaveBeenCalledWith(
        expect.objectContaining({
          type: FlightType.INDIVIDUAL,
          paidQuantity: undefined,
        }),
      );
    });
  });

  describe('remove', () => {
    it('should throw NotFoundException when nothing matches', async () => {
      mockModel.findOneAndDelete.mockReturnValue(exec(null));

      await expect(service.remove('p1', userId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return ok when deleted', async () => {
      mockModel.findOneAndDelete.mockReturnValue(exec(makeDoc()));

      await expect(service.remove('p1', userId)).resolves.toEqual({ ok: true });
    });
  });
});
