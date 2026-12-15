import { vi } from 'vitest';
import {
  EMPTY_DAY_TTL_MS,
  OPEN_DAY_TTL_MS,
  WindoorDayCache,
} from './windoor-day.cache';
import type { ParsedSlot } from './windoor.parser';

const slot: ParsedSlot = {
  timestamp: 1793295000,
  date: '2026-10-29',
  time: '18:30',
  title: 'PRO',
  flyers: [],
};

describe('WindoorDayCache', () => {
  const exec = vi.fn();
  const model = {
    findOne: vi.fn(() => ({ lean: () => ({ exec }) })),
    updateOne: vi.fn(() => ({ exec: () => Promise.resolve() })),
  };
  const cache = new WindoorDayCache(model as never);
  const at = (iso: string) => new Date(iso);

  beforeEach(() => vi.clearAllMocks());

  it('has nothing for a day it never read', async () => {
    exec.mockResolvedValue(null);
    expect(await cache.get('2026-10-29')).toBeNull();
  });

  it('keeps a day read after it ended, for good', async () => {
    exec.mockResolvedValue({
      slots: [slot],
      fetchedAt: at('2026-10-30T09:00:00Z'),
    });
    expect(await cache.get('2026-10-29', at('2027-05-01T00:00:00Z'))).toEqual([
      slot,
    ]);
  });

  it('re-reads a day that was read while it was still open', async () => {
    exec.mockResolvedValue({
      slots: [slot],
      fetchedAt: at('2026-10-29T10:00:00Z'),
    });
    expect(await cache.get('2026-10-29', at('2026-10-29T10:05:00Z'))).toEqual([
      slot,
    ]);
    const later = new Date(
      at('2026-10-29T10:00:00Z').getTime() + OPEN_DAY_TTL_MS + 1,
    );
    expect(await cache.get('2026-10-29', later)).toBeNull();
  });

  it('re-reads an empty finished day after a week', async () => {
    exec.mockResolvedValue({
      slots: [],
      fetchedAt: at('2026-10-30T09:00:00Z'),
    });
    expect(await cache.get('2026-10-29', at('2026-11-02T00:00:00Z'))).toEqual(
      [],
    );
    const later = new Date(
      at('2026-10-30T09:00:00Z').getTime() + EMPTY_DAY_TTL_MS + 1,
    );
    expect(await cache.get('2026-10-29', later)).toBeNull();
  });

  it('behaves as empty when MongoDB fails', async () => {
    exec.mockRejectedValue(new Error('db down'));
    expect(await cache.get('2026-10-29')).toBeNull();
  });

  it('upserts the day', async () => {
    await cache.set('2026-10-29', [slot], at('2026-10-30T09:00:00Z'));
    expect(model.updateOne).toHaveBeenCalledWith(
      { date: '2026-10-29' },
      { $set: { slots: [slot], fetchedAt: at('2026-10-30T09:00:00Z') } },
      { upsert: true },
    );
  });
});
