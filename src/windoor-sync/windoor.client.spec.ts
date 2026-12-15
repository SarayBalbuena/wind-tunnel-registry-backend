import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import {
  TunnelBlockedError,
  TunnelBudgetError,
  WindoorClient,
} from './windoor.client';
import { WindoorBlockStore } from './windoor-block.store';
import { WindoorBudgetStore } from './windoor-budget.store';

/** A block store that lives in memory, shared by the clients that get it. */
const memoryStore = () => {
  let until: Date | null = null;
  return {
    get: vi.fn(() => Promise.resolve(until)),
    set: vi.fn((value: Date) => {
      until = value;
      return Promise.resolve();
    }),
  };
};

/** A request counter that lives in memory. */
const memoryBudget = (used = 0) => {
  let count = used;
  return {
    used: vi.fn(() => Promise.resolve(count)),
    record: vi.fn(() => {
      count += 1;
      return Promise.resolve();
    }),
  };
};

const clientWith = (
  env: Record<string, string | undefined>,
  store = memoryStore(),
  budget = memoryBudget(),
) =>
  new WindoorClient(
    { get: (key: string) => env[key] } as unknown as ConfigService,
    store as unknown as WindoorBlockStore,
    budget as unknown as WindoorBudgetStore,
  );

describe('WindoorClient', () => {
  describe('syncWeekdays', () => {
    it('reads only Thursdays by default', () => {
      expect(clientWith({}).syncWeekdays()).toEqual([4]);
    });

    it('takes a list of weekdays', () => {
      expect(
        clientWith({ WINDOOR_SYNC_WEEKDAYS: '1, 4,4' }).syncWeekdays(),
      ).toEqual([1, 4]);
    });

    it('reads every day when asked with a star', () => {
      expect(clientWith({ WINDOOR_SYNC_WEEKDAYS: '*' }).syncWeekdays()).toEqual(
        [0, 1, 2, 3, 4, 5, 6],
      );
    });

    it('falls back to Thursdays when the list is not usable', () => {
      expect(
        clientWith({ WINDOOR_SYNC_WEEKDAYS: 'thu,9,' }).syncWeekdays(),
      ).toEqual([4]);
    });
  });

  describe('maxRequestsPerHour', () => {
    it('allows 150 by default and takes a positive number', () => {
      expect(clientWith({}).maxRequestsPerHour()).toBe(150);
      expect(
        clientWith({
          WINDOOR_MAX_REQUESTS_PER_HOUR: '60',
        }).maxRequestsPerHour(),
      ).toBe(60);
      expect(
        clientWith({ WINDOOR_MAX_REQUESTS_PER_HOUR: '0' }).maxRequestsPerHour(),
      ).toBe(150);
      expect(
        clientWith({
          WINDOOR_MAX_REQUESTS_PER_HOUR: 'many',
        }).maxRequestsPerHour(),
      ).toBe(150);
    });
  });

  describe('isAutoSyncEnabled', () => {
    it('is off unless it is set to true', () => {
      expect(clientWith({}).isAutoSyncEnabled()).toBe(false);
      expect(clientWith({ WINDOOR_AUTO_SYNC: 'yes' }).isAutoSyncEnabled()).toBe(
        false,
      );
      expect(
        clientWith({ WINDOOR_AUTO_SYNC: 'true' }).isAutoSyncEnabled(),
      ).toBe(true);
    });
  });

  describe('fetchDay', () => {
    it('asks for the day without leaking the token in errors', async () => {
      const client = clientWith({
        WINDOOR_BASE_URL: 'https://tunnel.example',
        WINDOOR_TOKEN: 'secret-token',
      });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 503 }),
      );

      await expect(client.fetchDay('2026-10-29')).rejects.toThrow(
        'Windoor responded 503 for 2026-10-29',
      );
      const url = String((fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]);
      expect(url).toContain('time=2026_10_29');
      vi.unstubAllGlobals();
    });

    const configured = () =>
      clientWith({
        WINDOOR_BASE_URL: 'https://tunnel.example',
        WINDOOR_TOKEN: 'secret-token',
        WINDOOR_MIN_INTERVAL_MS: '0',
      });
    const page = (body: string) => ({
      ok: true,
      status: 200,
      text: () => Promise.resolve(body),
    });

    afterEach(() => vi.unstubAllGlobals());

    it('identifies itself with its own User-Agent', async () => {
      const fetchMock = vi.fn().mockResolvedValue(page('x'));
      vi.stubGlobal('fetch', fetchMock);

      await configured().fetchDay('2020-01-02');

      const init = fetchMock.mock.calls[0][1] as { headers: object };
      expect(init.headers).toMatchObject({
        'User-Agent': expect.stringContaining('wind-tunnel-logbook') as string,
      });
    });

    it('stops asking for a while after a 403 or 429', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 429, headers: new Headers() });
      vi.stubGlobal('fetch', fetchMock);
      const client = configured();

      await expect(client.fetchDay('2020-01-02')).rejects.toBeInstanceOf(
        TunnelBlockedError,
      );
      await expect(client.fetchDay('2020-01-03')).rejects.toBeInstanceOf(
        TunnelBlockedError,
      );
      // The second call never reached the tunnel
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('shares the block with other instances through the store', async () => {
      const store = memoryStore();
      const env = {
        WINDOOR_BASE_URL: 'https://tunnel.example',
        WINDOOR_TOKEN: 'secret-token',
        WINDOOR_MIN_INTERVAL_MS: '0',
      };
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 403,
          headers: new Headers(),
        }),
      );
      await expect(
        clientWith(env, store).fetchDay('2020-01-02'),
      ).rejects.toBeInstanceOf(TunnelBlockedError);
      expect(store.set).toHaveBeenCalledTimes(1);

      // Another instance (or a restart) has no memory of it, only the store
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const other = clientWith(env, store);
      await expect(other.fetchDay('2020-01-03')).rejects.toBeInstanceOf(
        TunnelBlockedError,
      );
      expect(fetchMock).not.toHaveBeenCalled();
      await expect(other.blockedUntil()).resolves.toBeInstanceOf(Date);
    });

    it('counts every request and stops once the hourly cap is used up', async () => {
      const fetchMock = vi.fn().mockResolvedValue(page('x'));
      vi.stubGlobal('fetch', fetchMock);
      const budget = memoryBudget();
      const client = clientWith(
        {
          WINDOOR_BASE_URL: 'https://tunnel.example',
          WINDOOR_TOKEN: 'secret-token',
          WINDOOR_MIN_INTERVAL_MS: '0',
          WINDOOR_MAX_REQUESTS_PER_HOUR: '2',
        },
        memoryStore(),
        budget,
      );

      await client.fetchDay('2020-01-02');
      await client.fetchDay('2020-01-03');
      await expect(client.fetchDay('2020-01-04')).rejects.toBeInstanceOf(
        TunnelBudgetError,
      );

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(budget.record).toHaveBeenCalledTimes(2);
    });

    it('does not treat other errors as a block', async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
      vi.stubGlobal('fetch', fetchMock);
      const client = configured();

      await expect(client.fetchDay('2020-01-02')).rejects.not.toBeInstanceOf(
        TunnelBlockedError,
      );
      await expect(client.fetchDay('2020-01-03')).rejects.not.toBeInstanceOf(
        TunnelBlockedError,
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('shares one request between callers asking for the same day', async () => {
      const fetchMock = vi.fn().mockResolvedValue(page('<p>day</p>'));
      vi.stubGlobal('fetch', fetchMock);
      const client = configured();

      const [a, b] = await Promise.all([
        client.fetchDay('2020-01-02'),
        client.fetchDay('2020-01-02'),
      ]);

      expect(a).toBe(b);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('spaces requests out, one at a time, for all callers', async () => {
      vi.useFakeTimers();
      try {
        const starts: number[] = [];
        vi.stubGlobal(
          'fetch',
          vi.fn().mockImplementation(() => {
            starts.push(Date.now());
            return Promise.resolve(page('x'));
          }),
        );
        const client = clientWith({
          WINDOOR_BASE_URL: 'https://tunnel.example',
          WINDOOR_TOKEN: 'secret-token',
          WINDOOR_MIN_INTERVAL_MS: '1000',
        });

        const all = Promise.all([
          client.fetchDay('2020-01-02'),
          client.fetchDay('2020-01-03'),
          client.fetchDay('2020-01-04'),
        ]);
        await vi.advanceTimersByTimeAsync(3000);
        await all;

        expect(starts).toHaveLength(3);
        expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1000);
        expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1000);
      } finally {
        vi.useRealTimers();
      }
    });

    it('drops queued requests once the tunnel refuses one', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 403, headers: new Headers() });
      vi.stubGlobal('fetch', fetchMock);
      const client = configured();

      const results = await Promise.allSettled([
        client.fetchDay('2020-01-02'),
        client.fetchDay('2020-01-03'),
        client.fetchDay('2020-01-04'),
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(results.every((r) => r.status === 'rejected')).toBe(true);
    });
  });
});
