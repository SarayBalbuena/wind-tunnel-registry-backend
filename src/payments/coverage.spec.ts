import { FlightType } from '../entries/schemas/entry.schema';
import {
  computeCoverage,
  CoverageEntryInput,
  CoveragePurchaseInput,
} from './coverage';

const ind = (
  id: string,
  minutes: number,
  price?: number,
): CoverageEntryInput => ({
  id,
  type: FlightType.INDIVIDUAL,
  minutes,
  price,
});
const shared = (id: string, price?: number): CoverageEntryInput => ({
  id,
  type: FlightType.SHARED,
  minutes: 15,
  price,
});

const pack = (
  id: string,
  quantity: number,
  totalPrice?: number,
): CoveragePurchaseInput => ({
  id,
  type: FlightType.INDIVIDUAL,
  quantity,
  totalPrice,
});

const bundle = (
  id: string,
  quantity: number,
  paidQuantity: number,
  totalPrice?: number,
): CoveragePurchaseInput => ({
  id,
  type: FlightType.SHARED,
  quantity,
  paidQuantity,
  totalPrice,
});

const summary = (
  result: ReturnType<typeof computeCoverage>,
  type: FlightType,
) => result.byType.find((item) => item.type === type)!;

describe('computeCoverage', () => {
  describe('individual (minutes)', () => {
    const entries = [
      ind('a', 45),
      ind('b', 60),
      ind('c', 90),
      ind('d', 60),
      ind('e', 120),
    ];

    it('should consume a pack oldest first and leave the last entry partial', () => {
      const result = computeCoverage(entries, [pack('p1', 300, 3000)]);

      expect(result.byEntry.get('a')).toEqual({ status: 'PAID' });
      expect(result.byEntry.get('d')).toEqual({ status: 'PAID' });
      expect(result.byEntry.get('e')).toEqual({
        status: 'PARTIAL',
        uncoveredMinutes: 75,
      });
      expect(summary(result, FlightType.INDIVIDUAL)).toMatchObject({
        flown: 375,
        covered: 300,
        uncovered: 75,
        packRemaining: 0,
        amountPaid: 3000,
        amountOwed: null,
      });
    });

    it('should split an entry across two packs', () => {
      const result = computeCoverage(
        [ind('a', 100)],
        [pack('p1', 60), pack('p2', 60)],
      );

      expect(result.byEntry.get('a')).toEqual({ status: 'PAID' });
      expect(result.byPurchase.get('p1')).toEqual({ used: 60, remaining: 0 });
      expect(result.byPurchase.get('p2')).toEqual({ used: 40, remaining: 20 });
    });

    it('should mark everything unpaid, with unknown price, when there is no pack', () => {
      const result = computeCoverage(entries, []);

      expect(result.byEntry.get('a')).toEqual({ status: 'UNPAID' });
      expect(summary(result, FlightType.INDIVIDUAL)).toMatchObject({
        covered: 0,
        uncovered: 375,
        amountPaid: 0,
        amountOwed: null,
      });
    });

    it('should cover entries from before the purchase (pays what already exists)', () => {
      // The purchase has no date here: only its position matters
      const result = computeCoverage([ind('old', 30)], [pack('p1', 60)]);

      expect(result.byEntry.get('old')).toEqual({ status: 'PAID' });
      expect(result.byPurchase.get('p1')).toEqual({ used: 30, remaining: 30 });
    });

    it('should owe the prorated manual price of a partly covered entry', () => {
      const result = computeCoverage([ind('a', 100, 200)], [pack('p1', 60)]);

      // 40 of 100 minutes are uncovered: 40% of 200
      expect(summary(result, FlightType.INDIVIDUAL).amountOwed).toBe(80);
    });

    it('should owe 0 when everything is covered', () => {
      const result = computeCoverage([ind('a', 30)], [pack('p1', 60)]);

      expect(summary(result, FlightType.INDIVIDUAL).amountOwed).toBe(0);
    });
  });

  describe('group (sessions)', () => {
    const entries = ['s1', 's2', 's3', 's4', 's5', 's6'].map((id) =>
      shared(id),
    );

    it('should make the last session of a bundle a free one', () => {
      const result = computeCoverage(entries, [bundle('b1', 4, 3, 180)]);

      expect(
        ['s1', 's2', 's3'].map((id) => result.byEntry.get(id)?.status),
      ).toEqual(['PAID', 'PAID', 'PAID']);
      expect(result.byEntry.get('s4')).toEqual({ status: 'BONUS' });
      expect(result.byEntry.get('s5')).toEqual({ status: 'UNPAID' });
    });

    it('should owe the latest bundle price per session for uncovered sessions', () => {
      const result = computeCoverage(entries, [bundle('b1', 4, 3, 180)]);

      expect(summary(result, FlightType.SHARED)).toMatchObject({
        flown: 6,
        covered: 4,
        uncovered: 2,
        packRemaining: 0,
        amountPaid: 180,
        amountOwed: 120,
      });
    });

    it('should use the manual price of an entry instead of the bundle price', () => {
      const withManual = [
        ...entries.slice(0, 4),
        shared('s5', 75),
        shared('s6'),
      ];
      const result = computeCoverage(withManual, [bundle('b1', 4, 3, 180)]);

      expect(summary(result, FlightType.SHARED).amountOwed).toBe(135);
    });

    it('should owe an unknown amount when the bundle price is unknown', () => {
      const result = computeCoverage(entries, [bundle('b1', 4, 3)]);

      expect(summary(result, FlightType.SHARED).amountOwed).toBeNull();
    });

    it('should default paidQuantity to quantity (no free sessions)', () => {
      const result = computeCoverage(
        [shared('a'), shared('b')],
        [{ id: 'p', type: FlightType.SHARED, quantity: 2, totalPrice: 120 }],
      );

      expect(result.byEntry.get('b')).toEqual({ status: 'PAID' });
    });
  });

  describe('both types', () => {
    it('should not mix packs and bundles', () => {
      const result = computeCoverage(
        [ind('a', 30), shared('s')],
        [pack('p1', 30)],
      );

      expect(result.byEntry.get('a')).toEqual({ status: 'PAID' });
      expect(result.byEntry.get('s')).toEqual({ status: 'UNPAID' });
      expect(result.byType.map((item) => item.type)).toEqual([
        FlightType.INDIVIDUAL,
        FlightType.SHARED,
      ]);
    });

    it('should report empty summaries when there is nothing', () => {
      const result = computeCoverage([], []);

      expect(result.byType).toHaveLength(2);
      expect(summary(result, FlightType.SHARED)).toMatchObject({
        flown: 0,
        uncovered: 0,
        amountOwed: 0,
      });
    });
  });
});
