import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const REQUEST_TIMEOUT_MS = 15_000;

/** Fetches the tunnel's daily page. The token never appears in errors or logs. */
@Injectable()
export class WindoorClient {
  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('WINDOOR_TOKEN'));
  }

  /**
   * Weekdays the sync reads, 0 (Sunday) to 6 (Saturday). Thursday by default:
   * that is when the flights are, and every other day is a wasted request to
   * the tunnel. `WINDOOR_SYNC_WEEKDAYS` takes a list such as "1,4", or "*".
   */
  syncWeekdays(): number[] {
    const raw = this.config.get<string>('WINDOOR_SYNC_WEEKDAYS')?.trim() ?? '';
    if (raw === '*') return [0, 1, 2, 3, 4, 5, 6];
    const days = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^[0-6]$/.test(part))
      .map(Number);
    return days.length ? [...new Set(days)] : [4];
  }

  /** The daily automatic sync is opt-in: `WINDOOR_AUTO_SYNC=true`. */
  isAutoSyncEnabled(): boolean {
    return this.config.get<string>('WINDOOR_AUTO_SYNC') === 'true';
  }

  /** @param date YYYY-MM-DD */
  async fetchDay(date: string): Promise<string> {
    const base = this.config.get<string>('WINDOOR_BASE_URL');
    const token = this.config.get<string>('WINDOOR_TOKEN');
    if (!base || !token) throw new Error('Windoor sync is not configured');

    const url = new URL('/index.php', base);
    url.searchParams.set('ctrl', 'page');
    url.searchParams.set('page', 'backoffice-daily');
    url.searchParams.set('token', token);
    url.searchParams.set('time', date.replaceAll('-', '_'));

    const response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Windoor responded ${response.status} for ${date}`);
    }
    return response.text();
  }
}
