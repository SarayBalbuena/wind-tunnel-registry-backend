import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { WindoorClient } from './windoor.client';

const clientWith = (env: Record<string, string | undefined>) =>
  new WindoorClient({
    get: (key: string) => env[key],
  } as unknown as ConfigService);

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
  });
});
