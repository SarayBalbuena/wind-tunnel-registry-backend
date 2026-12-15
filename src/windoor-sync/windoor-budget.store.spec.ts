import { vi } from 'vitest';
import { BUDGET_WINDOW_MS, WindoorBudgetStore } from './windoor-budget.store';

describe('WindoorBudgetStore', () => {
  const exec = vi.fn();
  const model = {
    countDocuments: vi.fn(() => ({ exec })),
    create: vi.fn(),
  };
  const store = new WindoorBudgetStore(model as never);
  const now = new Date('2026-12-15T12:00:00Z');

  beforeEach(() => vi.clearAllMocks());

  it('counts the requests of the last hour', async () => {
    exec.mockResolvedValue(42);

    await expect(store.used(now)).resolves.toBe(42);
    expect(model.countDocuments).toHaveBeenCalledWith({
      at: { $gt: new Date(now.getTime() - BUDGET_WINDOW_MS) },
    });
  });

  it('counts nothing when MongoDB fails, so a sync is not blocked by it', async () => {
    exec.mockRejectedValue(new Error('db down'));

    await expect(store.used(now)).resolves.toBe(0);
  });

  it('records a request with its time', async () => {
    model.create.mockResolvedValue({});

    await store.record(now);

    expect(model.create).toHaveBeenCalledWith({ at: now });
  });

  it('does not fail when the request cannot be recorded', async () => {
    model.create.mockRejectedValue(new Error('db down'));

    await expect(store.record(now)).resolves.toBeUndefined();
  });
});
