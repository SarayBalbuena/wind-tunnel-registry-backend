import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WindoorBlockStore } from './windoor-block.store';
import { WindoorBudgetStore } from './windoor-budget.store';

const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT = 'wind-tunnel-logbook/1.0 (personal logbook sync)';
/** After a 403 or 429 nothing is asked of the tunnel for this long. */
const DEFAULT_BLOCK_COOLDOWN_MS = 60 * 60 * 1000;
const MAX_BLOCK_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Minimum gap between two requests to the tunnel, whoever asks for them. */
const DEFAULT_MIN_INTERVAL_MS = 1000;
/** Most requests to the tunnel in any hour, for all users together. */
const DEFAULT_MAX_REQUESTS_PER_HOUR = 150;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The tunnel refused us (403/429): stop at once, retrying makes a ban longer. */
export class TunnelBlockedError extends Error {
  constructor(readonly status: number) {
    super(`The tunnel is refusing requests (${status})`);
  }
}

/** The hourly cap on requests is used up: wait, nothing is wrong with the tunnel. */
export class TunnelBudgetError extends Error {
  constructor() {
    super('The hourly limit of requests to the tunnel is used up');
  }
}

/** Fetches the tunnel's daily page. The token never appears in errors or logs. */
@Injectable()
export class WindoorClient {
  /** Block seen by this process; the store carries it to the others. */
  private localBlockUntil = 0;
  /** Requests being made right now, so two users share one answer. */
  private readonly inFlight = new Map<string, Promise<string>>();
  /** Every request to the tunnel goes through this chain, one at a time. */
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly blockStore: WindoorBlockStore,
    private readonly budgetStore: WindoorBudgetStore,
  ) {}

  /** When the tunnel can be asked again, or null when nothing is blocking us. */
  async blockedUntil(): Promise<Date | null> {
    const shared = await this.blockStore.get();
    const until = Math.max(this.localBlockUntil, shared?.getTime() ?? 0);
    return until > Date.now() ? new Date(until) : null;
  }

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

  /** Milliseconds between requests: `WINDOOR_MIN_INTERVAL_MS`, 1 s by default. */
  minIntervalMs(): number {
    const raw = Number(this.config.get<string>('WINDOOR_MIN_INTERVAL_MS'));
    return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_MIN_INTERVAL_MS;
  }

  /** `WINDOOR_MAX_REQUESTS_PER_HOUR`, 150 by default. */
  maxRequestsPerHour(): number {
    const raw = Number(
      this.config.get<string>('WINDOOR_MAX_REQUESTS_PER_HOUR'),
    );
    return Number.isInteger(raw) && raw > 0
      ? raw
      : DEFAULT_MAX_REQUESTS_PER_HOUR;
  }

  /** @param date YYYY-MM-DD */
  /** Requests still allowed in the current hour, for everyone together. */
  async remainingRequests(): Promise<number> {
    return Math.max(
      0,
      this.maxRequestsPerHour() - (await this.budgetStore.used()),
    );
  }

  async fetchDay(date: string): Promise<string> {
    const base = this.config.get<string>('WINDOOR_BASE_URL');
    const token = this.config.get<string>('WINDOOR_TOKEN');
    if (!base || !token) throw new Error('Windoor sync is not configured');

    if (await this.blockedUntil()) throw new TunnelBlockedError(429);

    const pending = this.inFlight.get(date);
    if (pending) return pending;

    const request = this.enqueue(() => this.request(date, base, token));
    this.inFlight.set(date, request);
    try {
      return await request;
    } finally {
      this.inFlight.delete(date);
    }
  }

  /** One request at a time, never closer together than the minimum interval. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      // A block that arrived while this waited in line cancels it
      if (Date.now() < this.localBlockUntil) throw new TunnelBlockedError(429);
      const wait = this.lastRequestAt + this.minIntervalMs() - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
      return task();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async request(
    date: string,
    base: string,
    token: string,
  ): Promise<string> {
    // Counted inside the queue, one request at a time, so the cap is exact
    if ((await this.budgetStore.used()) >= this.maxRequestsPerHour()) {
      throw new TunnelBudgetError();
    }
    await this.budgetStore.record();

    const url = new URL('/index.php', base);
    url.searchParams.set('ctrl', 'page');
    url.searchParams.set('page', 'backoffice-daily');
    url.searchParams.set('token', token);
    url.searchParams.set('time', date.replaceAll('-', '_'));

    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 403 || response.status === 429) {
      this.localBlockUntil = Date.now() + this.cooldownFrom(response);
      await this.blockStore.set(new Date(this.localBlockUntil));
      throw new TunnelBlockedError(response.status);
    }
    if (!response.ok) {
      throw new Error(`Windoor responded ${response.status} for ${date}`);
    }
    return response.text();
  }

  /** Honours `Retry-After` (seconds) when it is sent, within sane limits. */
  private cooldownFrom(response: Response): number {
    const seconds = Number(response.headers?.get('retry-after'));
    return Number.isFinite(seconds) && seconds > 0
      ? Math.min(seconds * 1000, MAX_BLOCK_COOLDOWN_MS)
      : DEFAULT_BLOCK_COOLDOWN_MS;
  }
}
