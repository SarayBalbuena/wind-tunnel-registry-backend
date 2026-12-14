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
