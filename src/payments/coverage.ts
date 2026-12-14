import { FlightType } from '../entries/schemas/entry.schema';
import { PurchaseUnit } from '../purchases/schemas/purchase.schema';

/**
 * Pure payment coverage logic. Callers pass entries and purchases in
 * chronological order (date, then creation); purchases are consumed oldest
 * first, and may cover flights from before their own date.
 */

export type CoverageStatus = 'PAID' | 'BONUS' | 'PARTIAL' | 'UNPAID';

export interface EntryCoverage {
  status: CoverageStatus;
  /** Minutes not covered; only for partly covered individual entries. */
  uncoveredMinutes?: number;
}

export interface CoverageEntryInput {
  id: string;
  type: FlightType;
  minutes: number;
  /** Manual price of the whole entry. */
  price?: number | null;
}

export interface CoveragePurchaseInput {
  id: string;
  type: FlightType;
  quantity: number;
  /** SHARED only; defaults to quantity. */
  paidQuantity?: number | null;
  totalPrice?: number | null;
}

export interface TypePaymentSummary {
  type: FlightType;
  unit: PurchaseUnit;
  flown: number;
  covered: number;
  uncovered: number;
  packRemaining: number;
  amountPaid: number;
  /** `null` when some uncovered units have no known price. */
  amountOwed: number | null;
}

export interface CoverageResult {
  byEntry: Map<string, EntryCoverage>;
  byPurchase: Map<string, { used: number; remaining: number }>;
  byType: TypePaymentSummary[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

interface Pool {
  id: string;
  quantity: number;
  paid: number;
  used: number;
  totalPrice: number | null;
}

export function computeCoverage(
  entries: CoverageEntryInput[],
  purchases: CoveragePurchaseInput[],
): CoverageResult {
  const byEntry = new Map<string, EntryCoverage>();
  const byPurchase = new Map<string, { used: number; remaining: number }>();

  const byType = [FlightType.INDIVIDUAL, FlightType.SHARED].map((type) => {
    const isMinutes = type === FlightType.INDIVIDUAL;

    const pools: Pool[] = purchases
      .filter((purchase) => purchase.type === type)
      .map((purchase) => ({
        id: purchase.id,
        quantity: purchase.quantity,
        paid: purchase.paidQuantity ?? purchase.quantity,
        used: 0,
        totalPrice: purchase.totalPrice ?? null,
      }));

    let cursor = 0;
    let flown = 0;
    let covered = 0;
    const uncoveredEntries: { entry: CoverageEntryInput; units: number }[] = [];

    for (const entry of entries.filter((item) => item.type === type)) {
      const wanted = isMinutes ? entry.minutes : 1;
      flown += wanted;

      let got = 0;
      let bonus = false;
      while (got < wanted) {
        while (
          cursor < pools.length &&
          pools[cursor].used >= pools[cursor].quantity
        ) {
          cursor += 1;
        }
        if (cursor >= pools.length) break;

        const pool = pools[cursor];
        if (isMinutes) {
          const take = Math.min(wanted - got, pool.quantity - pool.used);
          pool.used += take;
          got += take;
        } else {
          // The sessions you do not pay for (the free ones) come last
          bonus = pool.used >= pool.paid;
          pool.used += 1;
          got += 1;
        }
      }

      covered += got;

      if (got >= wanted) {
        byEntry.set(entry.id, { status: bonus ? 'BONUS' : 'PAID' });
      } else if (got > 0) {
        byEntry.set(entry.id, {
          status: 'PARTIAL',
          uncoveredMinutes: entry.minutes - got,
        });
        uncoveredEntries.push({ entry, units: wanted - got });
      } else {
        byEntry.set(entry.id, { status: 'UNPAID' });
        uncoveredEntries.push({ entry, units: wanted });
      }
    }

    for (const pool of pools) {
      byPurchase.set(pool.id, {
        used: pool.used,
        remaining: pool.quantity - pool.used,
      });
    }

    // Sessions are a flat price: the latest known bundle price is the best guess
    const lastKnown = [...pools].reverse().find((p) => p.totalPrice !== null);
    const fallbackPerSession =
      !isMinutes && lastKnown
        ? (lastKnown.totalPrice ?? 0) / lastKnown.paid
        : null;

    let owed = 0;
    let unknown = false;
    for (const { entry, units } of uncoveredEntries) {
      if (entry.price !== undefined && entry.price !== null) {
        owed += isMinutes ? entry.price * (units / entry.minutes) : entry.price;
      } else if (fallbackPerSession !== null) {
        owed += fallbackPerSession;
      } else {
        unknown = true;
      }
    }

    return {
      type,
      unit: isMinutes ? PurchaseUnit.MINUTES : PurchaseUnit.SESSIONS,
      flown,
      covered,
      uncovered: flown - covered,
      packRemaining: pools.reduce(
        (sum, pool) => sum + pool.quantity - pool.used,
        0,
      ),
      amountPaid: round2(
        pools.reduce((sum, pool) => sum + (pool.totalPrice ?? 0), 0),
      ),
      amountOwed:
        uncoveredEntries.length === 0 ? 0 : unknown ? null : round2(owed),
    };
  });

  return { byEntry, byPurchase, byType };
}
