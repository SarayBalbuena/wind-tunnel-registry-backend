import { vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { EntriesService } from '../entries/entries.service';
import { UsersService } from '../users/users.service';
import {
  normalizeNames,
  sanitizeWeekdays,
  WindoorSyncService,
} from './windoor-sync.service';
import {
  TunnelBlockedError,
  TunnelBudgetError,
  WindoorClient,
} from './windoor.client';
import { WindoorDayCache } from './windoor-day.cache';
import { DAILY_PAGE, EMPTY_PAGE } from './windoor.fixture';
import { SyncedSlot } from './schemas/synced-slot.schema';

// The 18:30 slot with the full name instead of the first name alone
const FULL_NAME_PAGE = DAILY_PAGE.replace(
  `proflyer">Alex</span></strong> (30')`,
  `proflyer">Alex Rivera</span></strong> (30')`,
);

const isoToday = () => new Date().toISOString().slice(0, 10);
const shiftDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

describe('WindoorSyncService', () => {
  let service: WindoorSyncService;
  const userId = '64b7f0c2a1b2c3d4e5f60718';

  const slotModel = {
    updateOne: vi.fn(),
    deleteOne: vi.fn(),
    exists: vi.fn(),
    find: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
  };
  const entries = { create: vi.fn(), countOn: vi.fn() };
  const client = {
    isConfigured: vi.fn(),
    isAutoSyncEnabled: vi.fn(),
    syncWeekdays: vi.fn(),
    fetchDay: vi.fn(),
    blockedUntil: vi.fn(),
    remainingRequests: vi.fn(),
  };
  const dayCache = { get: vi.fn(), set: vi.fn() };
  const users = {
    findById: vi.fn(),
    findWithWindoorNames: vi.fn(),
    findOtherDisplayNames: vi.fn(),
    updateWindoorSettings: vi.fn(),
    setWindoorHistoryScannedUntil: vi.fn(),
    setWindoorHistoryScannedFrom: vi.fn(),
    setWindoorHistoryStartedAt: vi.fn(),
  };

  /** Trusts first names, so the fixture's "Alex" flights are imported. */
  const trusting = {
    displayName: 'Alex Rivera',
    windoorNames: ['Alex', 'Alex Rivera'],
    windoorTrustFirstName: true,
  };
  const cautious = { ...trusting, windoorTrustFirstName: false };

  const exec = <T>(value: T) => ({ exec: () => Promise.resolve(value) });
  const oneDay = { from: '2026-10-29', to: '2026-10-29' };

  /** Waits for the background history scan of a user to end. */
  const settle = async (userId_: string) => {
    while (service.getHistory(userId_).running) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };

  /** What the ledger was asked to store, by slot time. */
  const storedSlots = () =>
    slotModel.updateOne.mock.calls
      .map(
        ([, update]) =>
          (update as { $setOnInsert?: Record<string, unknown> }).$setOnInsert,
      )
      .filter(Boolean) as Record<string, unknown>[];

  beforeEach(async () => {
    vi.resetAllMocks();
    entries.countOn.mockResolvedValue(0);
    slotModel.countDocuments.mockResolvedValue(0);
    users.findById.mockResolvedValue(trusting);
    users.findWithWindoorNames.mockResolvedValue([]);
    users.findOtherDisplayNames.mockResolvedValue([]);
    client.isConfigured.mockReturnValue(true);
    client.isAutoSyncEnabled.mockReturnValue(true);
    // Every day by default; the Thursday tests narrow it
    client.syncWeekdays.mockReturnValue([0, 1, 2, 3, 4, 5, 6]);
    client.fetchDay.mockResolvedValue(EMPTY_PAGE);
    client.blockedUntil.mockResolvedValue(null);
    client.remainingRequests.mockResolvedValue(150);
    dayCache.get.mockResolvedValue(null);
    dayCache.set.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WindoorSyncService,
        { provide: getModelToken(SyncedSlot.name), useValue: slotModel },
        { provide: EntriesService, useValue: entries },
        { provide: UsersService, useValue: users },
        { provide: WindoorClient, useValue: client },
        { provide: WindoorDayCache, useValue: dayCache },
      ],
    }).compile();
    service = module.get(WindoorSyncService);
    service.historyPauseMs = 0;
  });

  describe('sync', () => {
    it('creates the individual entry and proposes the shared one', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 1, pending: 1, skipped: 0 });
      expect(entries.create).toHaveBeenCalledTimes(1);
      expect(entries.create).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          type: 'INDIVIDUAL',
          date: '2026-10-29',
          minutes: 30,
        }),
      );
      expect(storedSlots().map((slot) => slot.reason)).toEqual([
        undefined,
        'SHARED',
      ]);
    });

    it('proposes first-name-only matches by default instead of importing them', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      users.findById.mockResolvedValue(cautious);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 0, pending: 2 });
      expect(entries.create).not.toHaveBeenCalled();
      expect(storedSlots().map((slot) => slot.reason)).toEqual([
        'FIRST_NAME',
        'FIRST_NAME',
      ]);
    });

    it('proposes flights found with an alias, even when trusting first names', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      // The fixture's shared slot has "Casey": pretend it is this user's alias
      users.findById.mockResolvedValue({
        ...trusting,
        windoorAliases: ['Casey'],
        windoorNames: ['Casey'],
      });
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 0, pending: 1 });
      expect(storedSlots().map((slot) => slot.reason)).toEqual(['UNVERIFIED']);
    });

    it('imports a full-name match without asking', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      // Only the full name is chosen: the fixture's "Alex" rows are not looked for
      users.findById.mockResolvedValue({
        ...cautious,
        windoorNames: ['Alex Rivera'],
      });

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 0, pending: 0 });
    });

    it('proposes a slot that another account could also claim', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Torres',
          windoorNames: ['Alex'],
          windoorTrustFirstName: true,
        },
      ]);

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 0, pending: 2 });
      expect(entries.create).not.toHaveBeenCalled();
      expect(storedSlots().map((slot) => slot.reason)).toEqual([
        'OTHER_USER',
        'OTHER_USER',
      ]);
    });

    it('imports a shared name without asking when the user owns the other accounts', async () => {
      client.fetchDay.mockResolvedValue(FULL_NAME_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findById.mockResolvedValue({
        ...trusting,
        windoorNames: ['Alex Rivera'],
        windoorOwnOtherAccounts: true,
      });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Rivera',
          windoorNames: ['Alex Rivera'],
          windoorTrustFirstName: true,
        },
      ]);

      const result = await service.sync(userId, oneDay);

      expect(storedSlots().map((slot) => slot.reason)).toEqual([undefined]);
      expect(result.pending).toBe(0);
    });

    it('still asks about a first name alone when the user owns the other accounts', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findById.mockResolvedValue({
        ...trusting,
        windoorNames: ['Alex'],
        windoorOwnOtherAccounts: true,
      });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Torres',
          windoorNames: ['Alex'],
          windoorTrustFirstName: true,
        },
      ]);

      await service.sync(userId, oneDay);

      expect(entries.create).not.toHaveBeenCalled();
      expect(new Set(storedSlots().map((slot) => slot.reason))).toEqual(
        new Set(['OTHER_USER']),
      );
    });

    it('still asks about an alias when the user owns the other accounts', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findById.mockResolvedValue({
        ...trusting,
        windoorAliases: ['Casey'],
        windoorNames: ['Casey'],
        windoorOwnOtherAccounts: true,
      });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Rivera',
          windoorAliases: ['Casey'],
          windoorNames: ['Casey'],
          windoorTrustFirstName: true,
        },
      ]);

      const result = await service.sync(userId, oneDay);

      expect(entries.create).not.toHaveBeenCalled();
      expect(result.pending).toBe(1);
      expect(storedSlots().map((slot) => slot.reason)).toEqual(['UNVERIFIED']);
    });

    it('asks as before when only the other account owns its accounts', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findById.mockResolvedValue(trusting);
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Rivera',
          windoorNames: ['Alex'],
          windoorTrustFirstName: true,
          windoorOwnOtherAccounts: true,
        },
      ]);

      await service.sync(userId, oneDay);

      expect(storedSlots().map((slot) => slot.reason)).toEqual([
        'OTHER_USER',
        'OTHER_USER',
      ]);
    });

    it('imports a slot left pending for a shared name once the user owns the other account', async () => {
      client.fetchDay.mockResolvedValue(FULL_NAME_PAGE);
      // The slots already exist as pending, so the upsert inserts nothing
      slotModel.updateOne.mockResolvedValue({ upsertedId: null });
      slotModel.exists.mockResolvedValueOnce({
        _id: { toString: () => 'slot-1' },
      });
      slotModel.findOneAndUpdate.mockReturnValue({
        exec: () =>
          Promise.resolve({
            _id: 'slot-1',
            type: 'INDIVIDUAL',
            date: '2026-10-29',
            minutes: 30,
            note: 'x',
          }),
      });
      entries.create.mockResolvedValue({ id: 'entry-1' });
      users.findById.mockResolvedValue({
        ...trusting,
        windoorNames: ['Alex Rivera'],
        windoorOwnOtherAccounts: true,
      });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Rivera',
          windoorNames: ['Alex Rivera'],
          windoorTrustFirstName: true,
        },
      ]);

      const result = await service.sync(userId, oneDay);

      expect(slotModel.findOneAndUpdate).toHaveBeenCalled();
      expect(entries.create).toHaveBeenCalled();
      expect(result.imported).toBeGreaterThan(0);
    });

    it('never writes anything for the other accounts it only looks at', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      users.findWithWindoorNames.mockResolvedValue([
        {
          _id: { toString: () => 'other-user' },
          displayName: 'Alex Torres',
          windoorNames: ['Alex'],
          windoorTrustFirstName: true,
        },
      ]);

      await service.sync(userId, oneDay);

      const owners = slotModel.updateOne.mock.calls
        .map(([filter]) => (filter as { user?: string }).user)
        .filter(Boolean);
      expect(new Set(owners)).toEqual(new Set([userId]));
    });

    describe('when the logbook already has entries by hand', () => {
      it('leaves the day alone, even the shared proposal', async () => {
        client.fetchDay.mockResolvedValue(DAILY_PAGE);
        slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
        entries.countOn.mockResolvedValue(1);

        const result = await service.sync(userId, oneDay);

        expect(result).toMatchObject({
          imported: 0,
          pending: 0,
          alreadyLogged: 2,
        });
        expect(entries.create).not.toHaveBeenCalled();
        expect(storedSlots().map((slot) => slot.status)).toEqual([
          'LOGGED',
          'LOGGED',
        ]);
      });

      it('still imports a second flight the sync itself added that day', async () => {
        client.fetchDay.mockResolvedValue(DAILY_PAGE);
        slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
        entries.create.mockResolvedValue({ id: 'entry-id' });
        // One entry on the day, and the ledger already links it
        entries.countOn.mockResolvedValue(1);
        slotModel.countDocuments.mockResolvedValue(1);

        const result = await service.sync(userId, oneDay);

        expect(result.alreadyLogged).toBe(0);
        expect(entries.create).toHaveBeenCalledTimes(1);
      });

      it('only counts them on a dry run, writing nothing', async () => {
        client.fetchDay.mockResolvedValue(DAILY_PAGE);
        slotModel.exists.mockResolvedValue(null);
        entries.countOn.mockResolvedValue(1);

        const result = await service.sync(userId, { ...oneDay, dryRun: true });

        expect(result).toMatchObject({
          imported: 0,
          pending: 0,
          alreadyLogged: 2,
        });
        expect(slotModel.updateOne).not.toHaveBeenCalled();
      });
    });

    it('skips slots already in the ledger', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: null });

      const result = await service.sync(userId, oneDay);

      expect(result).toMatchObject({ imported: 0, pending: 0, skipped: 2 });
      expect(entries.create).not.toHaveBeenCalled();
    });

    it('writes nothing on a dry run', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.exists.mockResolvedValue(null);

      const result = await service.sync(userId, { ...oneDay, dryRun: true });

      expect(result).toMatchObject({ pending: 1 });
      expect(slotModel.updateOne).not.toHaveBeenCalled();
      expect(entries.create).not.toHaveBeenCalled();
    });

    it('reports unreadable days and keeps going', async () => {
      client.fetchDay
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(EMPTY_PAGE);

      const result = await service.sync(userId, {
        from: '2026-10-28',
        to: '2026-10-29',
      });

      expect(result.failedDays).toEqual(['2026-10-28']);
      expect(result.daysScanned).toBe(1);
    });

    it('forgets the slot when creating the entry fails, so it is retried', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockRejectedValue(new Error('db down'));

      const result = await service.sync(userId, oneDay);

      expect(slotModel.deleteOne).toHaveBeenCalledWith({ _id: 'slot-id' });
      expect(result.imported).toBe(0);
      expect(result.failedDays).toContain('2026-10-29');
    });

    describe('when it only reads Thursdays', () => {
      beforeEach(() => client.syncWeekdays.mockReturnValue([4]));

      it('asks the tunnel for the Thursdays of the range only', async () => {
        const result = await service.sync(userId, {
          from: '2026-10-26',
          to: '2026-11-08',
        });

        expect(
          client.fetchDay.mock.calls.map(([day]) => day as string),
        ).toEqual(['2026-10-29', '2026-11-05']);
        expect(result.daysScanned).toBe(2);
      });

      it('reads nothing, without failing, for a range with no Thursday', async () => {
        const result = await service.sync(userId, {
          from: '2026-10-30',
          to: '2026-11-04',
        });

        expect(client.fetchDay).not.toHaveBeenCalled();
        expect(result).toMatchObject({ daysScanned: 0, imported: 0 });
      });

      it('still rejects a range that is too long or backwards', async () => {
        await expect(
          service.sync(userId, { from: '2026-10-01', to: '2026-12-01' }),
        ).rejects.toThrow(/at most 31/);
        await expect(
          service.sync(userId, { from: '2026-11-05', to: '2026-11-01' }),
        ).rejects.toThrow(/after/);
      });

      it('scans the newest period of the history first, on Thursdays only', async () => {
        await service.startHistory(userId);
        await settle(userId);

        const days = client.fetchDay.mock.calls.map(([day]) => day as string);
        expect(days.every((day) => new Date(day).getUTCDay() === 4)).toBe(true);
        // The newest range is read first; the last Thursday up to today is in it
        const newest = [...days].sort().at(-1) as string;
        expect(shiftDays(newest, 7) > isoToday()).toBe(true);
        // About six months of Thursdays, not the whole logbook
        expect(days.length).toBeGreaterThan(20);
        expect(days.length).toBeLessThan(35);
      });
    });

    describe('when the user chose their own days', () => {
      it('reads those days instead of the server default', async () => {
        client.syncWeekdays.mockReturnValue([4]);
        users.findById.mockResolvedValue({
          ...trusting,
          windoorWeekdays: [2, 6],
        });

        await service.sync(userId, { from: '2026-10-26', to: '2026-11-01' });

        expect(
          client.fetchDay.mock.calls.map(([day]) => day as string),
        ).toEqual(['2026-10-27', '2026-10-31']);
      });

      it('scans the first period on their days', async () => {
        client.syncWeekdays.mockReturnValue([4]);
        users.findById.mockResolvedValue({ ...trusting, windoorWeekdays: [0] });

        await service.startHistory(userId);
        await settle(userId);

        const days = client.fetchDay.mock.calls.map(([day]) => day as string);
        expect(days.every((day) => new Date(day).getUTCDay() === 0)).toBe(true);
        expect(days.length).toBeGreaterThan(20);
        expect(days.length).toBeLessThan(35);
      });

      it('ignores invalid saved days and falls back to the default', async () => {
        client.syncWeekdays.mockReturnValue([4]);
        users.findById.mockResolvedValue({
          ...trusting,
          windoorWeekdays: [9, -1],
        });

        await service.sync(userId, { from: '2026-10-26', to: '2026-11-01' });

        expect(
          client.fetchDay.mock.calls.map(([day]) => day as string),
        ).toEqual(['2026-10-29']);
      });
    });

    it('keeps reading when some days fail on a normal sync', async () => {
      client.fetchDay.mockRejectedValue(new Error('down'));

      const result = await service.sync(userId, {
        from: '2026-10-01',
        to: '2026-10-20',
      });

      expect(client.fetchDay).toHaveBeenCalledTimes(20);
      expect(result.failedDays).toHaveLength(20);
    });

    it('rejects ranges over 31 days', async () => {
      await expect(
        service.sync(userId, { from: '2026-01-01', to: '2026-03-01' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('ignores a saved name that is not allowed for the account', async () => {
      users.findById.mockResolvedValue({
        displayName: 'Sam Ruiz',
        windoorNames: ['Alex'],
      });

      await expect(service.sync(userId, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(client.fetchDay).not.toHaveBeenCalled();
    });

    it('asks for names first when the user has none', async () => {
      users.findById.mockResolvedValue({
        displayName: 'Alex Rivera',
        windoorNames: [],
      });
      await expect(service.sync(userId, {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects an unknown user', async () => {
      users.findById.mockResolvedValue(null);
      await expect(service.sync(userId, {})).rejects.toThrow(NotFoundException);
    });

    it('rejects when not configured', async () => {
      client.isConfigured.mockReturnValue(false);
      await expect(service.sync(userId, {})).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('history', () => {
    it('scans in ranges of 31 days from the given day to today', async () => {
      slotModel.updateOne.mockResolvedValue({ upsertedId: null });

      const started = await service.startHistory(userId, '2023-09-23');
      await settle(userId);

      const days =
        Math.round(
          (Date.parse(started.to as string) - Date.parse('2023-09-23')) /
            86_400_000,
        ) + 1;
      expect(started).toMatchObject({
        running: true,
        from: '2023-09-23',
        chunks: Math.ceil(days / 31),
      });
      const final = service.getHistory(userId);
      expect(final).toMatchObject({ running: false, done: started.chunks });
      expect(client.fetchDay).toHaveBeenCalledTimes(days);
    });

    it('adds up what each range did', async () => {
      client.fetchDay.mockImplementation((day: string) =>
        Promise.resolve(day === '2026-10-29' ? DAILY_PAGE : EMPTY_PAGE),
      );
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });

      await service.startHistory(userId, '2026-10-01');
      await settle(userId);

      expect(service.getHistory(userId)).toMatchObject({
        running: false,
        imported: 1,
        pending: 1,
        failedDays: 0,
      });
    });

    it('counts the days it could not read and keeps going', async () => {
      client.fetchDay.mockImplementation((day: string) =>
        day === '2026-12-03'
          ? Promise.reject(new Error('timeout'))
          : Promise.resolve(EMPTY_PAGE),
      );

      await service.startHistory(userId, '2026-12-01');
      await settle(userId);

      const status = service.getHistory(userId);
      expect(status).toMatchObject({ running: false, failedDays: 1 });
      expect(status.stopped).toBeUndefined();
      expect(status.done).toBe(status.chunks);
    });

    it('refuses to start a second scan while one is running', async () => {
      let release: (page: string) => void = () => undefined;
      client.fetchDay.mockReturnValue(
        new Promise<string>((resolve) => {
          release = resolve;
        }),
      );

      await service.startHistory(userId, '2026-12-01');

      await expect(service.startHistory(userId, '2026-12-01')).rejects.toThrow(
        /already running/,
      );
      release(EMPTY_PAGE);
      await settle(userId);
    });

    it('does not start when not configured, without names, or for a future start', async () => {
      client.isConfigured.mockReturnValue(false);
      await expect(service.startHistory(userId)).rejects.toThrow(
        BadRequestException,
      );

      client.isConfigured.mockReturnValue(true);
      users.findById.mockResolvedValue({ ...trusting, windoorNames: [] });
      await expect(service.startHistory(userId)).rejects.toThrow(
        /Choose the names/,
      );

      users.findById.mockResolvedValue(trusting);
      await expect(service.startHistory(userId, '2999-01-01')).rejects.toThrow(
        /future/,
      );
      users.findById.mockResolvedValue(null);
      await expect(service.startHistory(userId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('reads one day at a time, so the tunnel is not hammered', async () => {
      let inFlight = 0;
      let peak = 0;
      client.fetchDay.mockImplementation(async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        inFlight -= 1;
        return EMPTY_PAGE;
      });

      await service.startHistory(userId, '2026-11-20');
      await settle(userId);

      expect(peak).toBe(1);
    });

    it('pauses between days when a pause is set', async () => {
      service.historyPauseMs = 20;
      client.fetchDay.mockResolvedValue(EMPTY_PAGE);
      const started = Date.now();

      await service.startHistory(
        userId,
        new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10),
      );
      await settle(userId);

      // 5 days, a pause between each pair
      expect(Date.now() - started).toBeGreaterThanOrEqual(75);
    });

    it('stops when asked, after the day it is reading', async () => {
      let reads = 0;
      client.fetchDay.mockImplementation(() => {
        reads += 1;
        if (reads === 3) service.cancelHistory(userId);
        return Promise.resolve(EMPTY_PAGE);
      });

      await service.startHistory(userId, '2026-10-01');
      await settle(userId);

      expect(reads).toBeLessThan(10);
      expect(service.getHistory(userId)).toMatchObject({
        running: false,
        stopped: 'CANCELLED',
      });
    });

    it('does nothing when cancelling with no scan running', () => {
      expect(service.cancelHistory('idle-user')).toMatchObject({
        running: false,
      });
      expect(service.getHistory('idle-user').stopped).toBeUndefined();
    });

    it('gives up when the tunnel stops answering, instead of trying every day', async () => {
      client.fetchDay.mockRejectedValue(new Error('down'));

      await service.startHistory(userId);
      await settle(userId);

      // 3 failed days in a row, out of the whole period
      expect(client.fetchDay).toHaveBeenCalledTimes(3);
      expect(service.getHistory(userId)).toMatchObject({
        running: false,
        stopped: 'UNREACHABLE',
      });
    });

    it('stops on the first refusal (403/429) instead of insisting', async () => {
      client.fetchDay.mockRejectedValue(new TunnelBlockedError(429));

      await service.startHistory(userId);
      await settle(userId);

      expect(client.fetchDay).toHaveBeenCalledTimes(1);
      expect(service.getHistory(userId)).toMatchObject({
        running: false,
        stopped: 'UNREACHABLE',
      });
    });

    it('lets a new scan start after one was stopped', async () => {
      client.fetchDay.mockRejectedValue(new Error('down'));
      await service.startHistory(userId);
      await settle(userId);

      client.fetchDay.mockResolvedValue(EMPTY_PAGE);
      await service.startHistory(userId, '2026-12-10');
      await settle(userId);

      expect(service.getHistory(userId).stopped).toBeUndefined();
    });

    it('reports an idle scan before any run', () => {
      expect(service.getHistory('someone-else')).toMatchObject({
        running: false,
        chunks: 0,
      });
    });
  });

  describe('history in periods', () => {
    const fetchedDays = () =>
      client.fetchDay.mock.calls.map(([day]) => day as string);

    // Plenty of requests left, so the period is not cut by the hourly limit
    beforeEach(() => client.remainingRequests.mockResolvedValue(1000));

    it('reads the newest six months first, up to today', async () => {
      const today = isoToday();
      const started = await service.startHistory(userId);
      await settle(userId);

      expect(started).toMatchObject({
        from: shiftDays(today, -185),
        to: today,
      });
      // Newest range first
      expect(fetchedDays()[0] > fetchedDays().at(-1)!).toBe(true);
    });

    it('remembers how far back it got after each complete range', async () => {
      const today = isoToday();
      const started = await service.startHistory(userId);
      await settle(userId);

      const saved = users.setWindoorHistoryScannedFrom.mock.calls.map(
        ([, date]) => date as string,
      );
      // 186 days in ranges of 31 days, newest first
      expect(saved).toHaveLength(6);
      expect(saved[0]).toBe(shiftDays(today, -30));
      expect(saved.at(-1)).toBe(started.from);
      expect(users.setWindoorHistoryScannedUntil).not.toHaveBeenCalled();
    });

    it('continues back from the oldest day it read', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedFrom: '2026-06-15',
      });

      const started = await service.startHistory(userId);
      await settle(userId);

      expect(started).toMatchObject({ from: '2025-12-11', to: '2026-06-14' });
    });

    it('stops where an older forward scan already got to', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedUntil: '2024-03-26',
        windoorHistoryScannedFrom: '2024-06-01',
      });

      const started = await service.startHistory(userId);
      await settle(userId);

      expect(started).toMatchObject({ from: '2024-03-27', to: '2024-05-31' });
    });

    it('refuses to start when going back has reached the forward progress', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedUntil: '2024-03-26',
        windoorHistoryScannedFrom: '2024-03-27',
      });

      await expect(service.startHistory(userId)).rejects.toThrow(
        /fully scanned/,
      );
    });

    it('reads only as many days as the hourly limit still allows', async () => {
      client.syncWeekdays.mockReturnValue([0, 1, 2, 3, 4, 5, 6]);
      client.remainingRequests.mockResolvedValue(30);

      const started = await service.startHistory(userId);
      await settle(userId);

      // 30 left, 10 kept for everyone else
      expect(fetchedDays()).toHaveLength(20);
      expect(started).toMatchObject({
        from: shiftDays(isoToday(), -19),
        to: isoToday(),
      });
    });

    it('refuses with 429 when the hourly limit is used up', async () => {
      client.remainingRequests.mockResolvedValue(10);

      const refused = service.startHistory(userId);
      await expect(refused).rejects.toMatchObject({ status: 429 });
      await expect(refused).rejects.toThrow(/hourly limit/);
      expect(client.fetchDay).not.toHaveBeenCalled();
    });

    it('stops at today instead of reading the future', async () => {
      const today = new Date().toISOString().slice(0, 10);
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedUntil: '2026-12-01',
      });

      const started = await service.startHistory(userId);
      await settle(userId);

      expect(started.to).toBe(today);
    });

    it('does not move the progress past a range with unreadable days', async () => {
      let reads = 0;
      client.fetchDay.mockImplementation(() => {
        reads += 1;
        return reads === 1
          ? Promise.reject(new Error('timeout'))
          : Promise.resolve(EMPTY_PAGE);
      });

      await service.startHistory(userId);
      await settle(userId);

      // The newest range has a gap; older ones must not hide it
      expect(users.setWindoorHistoryScannedFrom).not.toHaveBeenCalled();
    });

    it('does not count a range that was cut short', async () => {
      let reads = 0;
      client.fetchDay.mockImplementation(() => {
        reads += 1;
        if (reads === 2) service.cancelHistory(userId);
        return Promise.resolve(EMPTY_PAGE);
      });

      await service.startHistory(userId);
      await settle(userId);

      expect(users.setWindoorHistoryScannedFrom).not.toHaveBeenCalled();
    });

    it('does not touch the progress when an explicit range is scanned', async () => {
      await service.startHistory(userId, '2026-11-01', '2026-11-30');
      await settle(userId);

      expect(users.setWindoorHistoryScannedUntil).not.toHaveBeenCalled();
      expect(users.setWindoorHistoryScannedFrom).not.toHaveBeenCalled();
    });

    it('scans an explicit range up to the given day', async () => {
      const started = await service.startHistory(
        userId,
        '2026-11-01',
        '2026-11-30',
      );
      await settle(userId);

      expect(started).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
      expect(
        Math.max(...fetchedDays().map((day) => Date.parse(day))),
      ).toBeLessThanOrEqual(Date.parse('2026-11-30'));
    });

    it('refuses to start when everything is already scanned', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedUntil: new Date().toISOString().slice(0, 10),
      });

      await expect(service.startHistory(userId)).rejects.toThrow(
        /fully scanned/,
      );
    });
  });

  describe('pause between history scans', () => {
    const minutesAgo = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000);

    it('remembers when a scan started', async () => {
      await service.startHistory(userId);
      await settle(userId);

      expect(users.setWindoorHistoryStartedAt).toHaveBeenCalledWith(
        userId,
        expect.any(Date),
      );
    });

    it('refuses another scan during the pause, with 429 and the wait', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryStartedAt: minutesAgo(5),
      });

      const attempt = service.startHistory(userId);

      await expect(attempt).rejects.toBeInstanceOf(HttpException);
      await expect(attempt).rejects.toMatchObject({ status: 429 });
      await expect(attempt).rejects.toThrow(/Try again in 10 minutes/);
      expect(client.fetchDay).not.toHaveBeenCalled();
      expect(users.setWindoorHistoryStartedAt).not.toHaveBeenCalled();
    });

    it('allows it again once the pause is over', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryStartedAt: minutesAgo(16),
      });

      await expect(service.startHistory(userId)).resolves.toMatchObject({
        running: true,
      });
      await settle(userId);
    });

    it('tells in the estimate when the next scan can start', async () => {
      const started = minutesAgo(5);
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryStartedAt: started,
      });

      const estimate = await service.estimateHistory(userId);

      expect(estimate.nextScanAt).toBe(
        new Date(started.getTime() + 15 * 60_000).toISOString(),
      );
    });

    it('leaves it out when the user can scan', async () => {
      const estimate = await service.estimateHistory(userId);
      expect(estimate.nextScanAt).toBeUndefined();
    });
  });

  describe('hourly request limit', () => {
    it('pauses the scan with its own reason when the cap is used up', async () => {
      client.fetchDay.mockRejectedValue(new TunnelBudgetError());

      await service.startHistory(userId);
      await settle(userId);

      expect(client.fetchDay).toHaveBeenCalledTimes(1);
      expect(service.getHistory(userId)).toMatchObject({
        running: false,
        stopped: 'LIMIT',
      });
    });

    it('answers 503 to a plain sync instead of failing silently', async () => {
      client.fetchDay.mockRejectedValue(new TunnelBudgetError());

      await expect(service.sync(userId, oneDay)).rejects.toMatchObject({
        status: 503,
      });
    });
  });

  describe('estimateHistory', () => {
    it('tells what the next period reads and how long it takes', async () => {
      client.syncWeekdays.mockReturnValue([4]);

      const estimate = await service.estimateHistory(userId);

      expect(estimate).toMatchObject({
        from: shiftDays(isoToday(), -185),
        to: isoToday(),
        complete: false,
      });
      // Thursdays only: about 27 days, at 1.9 s each
      expect(estimate.days).toBeGreaterThan(20);
      expect(estimate.days).toBeLessThan(35);
      expect(estimate.estimatedMinutes).toBe(1);
      expect(estimate.scannedUntil).toBeUndefined();
    });

    it('starts from the saved progress', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedFrom: '2026-06-15',
      });

      await expect(service.estimateHistory(userId)).resolves.toMatchObject({
        to: '2026-06-14',
        scannedFrom: '2026-06-15',
      });
    });

    it('fits the next scan in what is left of the hourly limit', async () => {
      client.syncWeekdays.mockReturnValue([0, 1, 2, 3, 4, 5, 6]);
      client.remainingRequests.mockResolvedValue(25);

      await expect(service.estimateHistory(userId)).resolves.toMatchObject({
        days: 15,
        to: isoToday(),
      });
    });

    it('shows the whole next period when the hourly limit is used up', async () => {
      client.remainingRequests.mockResolvedValue(0);

      await expect(service.estimateHistory(userId)).resolves.toMatchObject({
        from: shiftDays(isoToday(), -185),
        complete: false,
      });
    });

    it('says it is complete when there is nothing left', async () => {
      users.findById.mockResolvedValue({
        ...trusting,
        windoorHistoryScannedUntil: new Date().toISOString().slice(0, 10),
      });

      await expect(service.estimateHistory(userId)).resolves.toMatchObject({
        complete: true,
        days: 0,
        estimatedMinutes: 0,
      });
    });

    it('fails for an unknown user', async () => {
      users.findById.mockResolvedValue(null);

      await expect(service.estimateHistory(userId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('block status in the settings', () => {
    it('reports until when the tunnel is refusing requests', async () => {
      client.blockedUntil.mockResolvedValue(new Date('2026-12-15T18:30:00Z'));

      await expect(service.getSettings(userId)).resolves.toMatchObject({
        blockedUntil: '2026-12-15T18:30:00.000Z',
      });
    });

    it('leaves it out when nothing is blocking', async () => {
      const settings = await service.getSettings(userId);

      expect(settings.blockedUntil).toBeUndefined();
    });
  });

  describe('shared day cache', () => {
    it('does not ask the tunnel for a day that is already stored', async () => {
      dayCache.get.mockResolvedValue([]);

      const result = await service.sync(userId, oneDay);

      expect(client.fetchDay).not.toHaveBeenCalled();
      expect(result.daysScanned).toBe(1);
    });

    it('stores what it read for the next user', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });

      await service.sync(userId, oneDay);

      expect(dayCache.set).toHaveBeenCalledWith(
        '2026-10-29',
        expect.arrayContaining([expect.objectContaining({ time: '18:30' })]),
      );
    });

    it('does not store a day it could not read', async () => {
      client.fetchDay.mockRejectedValue(new Error('down'));

      await service.sync(userId, oneDay);

      expect(dayCache.set).not.toHaveBeenCalled();
    });
  });

  describe('syncDaily', () => {
    const user = (
      id: string,
      displayName: string,
      windoorNames: string[],
      windoorTrustFirstName = true,
    ) => ({
      _id: { toString: () => id },
      displayName,
      windoorNames,
      windoorTrustFirstName,
    });

    it('reads each day once and syncs every user with allowed names', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      users.findWithWindoorNames.mockResolvedValue([
        user('user-a', 'Alex Rivera', ['Alex']),
        user('user-b', 'Jordan Lee', ['Jordan']),
      ]);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-30T10:00:00Z'));

      await service.syncDaily();
      vi.useRealTimers();

      // Last 14 days = 15 pages, however many users there are
      expect(client.fetchDay).toHaveBeenCalledTimes(15);
      expect(entries.create).toHaveBeenCalledWith(
        'user-a',
        expect.objectContaining({ minutes: 30 }),
      );
    });

    it('never syncs a name that is not allowed for the account', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      // Saved before the rule, or edited in the database: still not used
      users.findWithWindoorNames.mockResolvedValue([
        user('user-c', 'Sam Ruiz', ['Alex', 'Jordan']),
      ]);

      await service.syncDaily();

      expect(client.fetchDay).not.toHaveBeenCalled();
      expect(entries.create).not.toHaveBeenCalled();
    });

    it('proposes slots that two accounts could both claim', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      users.findWithWindoorNames.mockResolvedValue([
        user('user-a', 'Alex Rivera', ['Alex']),
        user('user-b', 'Alex Torres', ['Alex']),
      ]);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });

      await service.syncDaily();

      expect(entries.create).not.toHaveBeenCalled();
      expect(new Set(storedSlots().map((slot) => slot.reason))).toEqual(
        new Set(['OTHER_USER']),
      );
    });

    it('does nothing when nobody picked names', async () => {
      users.findWithWindoorNames.mockResolvedValue([]);
      await service.syncDaily();
      expect(client.fetchDay).not.toHaveBeenCalled();
    });

    it('reads the days of every user and gives each only their own', async () => {
      client.fetchDay.mockImplementation((day: string) =>
        Promise.resolve(day === '2026-10-29' ? DAILY_PAGE : EMPTY_PAGE),
      );
      client.syncWeekdays.mockReturnValue([4]);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });
      const thursdayUser = { _id: 'u-thu', ...trusting };
      const tuesdayUser = {
        _id: 'u-tue',
        ...trusting,
        windoorWeekdays: [2],
      };
      users.findWithWindoorNames.mockResolvedValue([thursdayUser, tuesdayUser]);

      // The daily sync looks at the last two weeks: put the fixture inside them
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-11-02T08:00:00Z'),
      });
      try {
        await service.syncDaily();
      } finally {
        vi.useRealTimers();
      }

      // Thursdays and Tuesdays are read once each
      const read = client.fetchDay.mock.calls.map(([day]) => day as string);
      expect(
        read.every((day) => [2, 4].includes(new Date(day).getUTCDay())),
      ).toBe(true);
      expect(new Set(read).size).toBe(read.length);
      // Only the Thursday user got the Thursday flights
      const owners = slotModel.updateOne.mock.calls
        .map(([filter]) => (filter as { user?: string }).user)
        .filter(Boolean);
      expect(owners.length).toBeGreaterThan(0);
      expect(new Set(owners)).toEqual(new Set(['u-thu']));
    });

    it('does nothing unless the automatic sync is turned on', async () => {
      client.isAutoSyncEnabled.mockReturnValue(false);
      users.findWithWindoorNames.mockResolvedValue([
        { _id: userId, ...trusting },
      ]);

      await service.syncDaily();

      expect(client.fetchDay).not.toHaveBeenCalled();
      expect(users.findWithWindoorNames).not.toHaveBeenCalled();
    });

    it('does nothing when the tunnel is not configured', async () => {
      client.isConfigured.mockReturnValue(false);
      await service.syncDaily();
      expect(users.findWithWindoorNames).not.toHaveBeenCalled();
    });
  });

  describe('settings', () => {
    it('shows the account name locked and the names it allows', async () => {
      await expect(service.getSettings(userId)).resolves.toEqual({
        available: true,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        autoSync: true,
        firstName: 'Alex',
        lastName: 'Rivera',
        firstNameEditable: false,
        lastNameEditable: false,
        aliases: [],
        trustFirstName: true,
        ownOtherAccounts: false,
        allowedNames: [
          {
            name: 'Alex Rivera',
            kind: 'FULL',
            origin: 'ACCOUNT',
            verified: true,
          },
          { name: 'Alex', kind: 'FIRST', origin: 'ACCOUNT', verified: true },
        ],
        names: ['Alex Rivera', 'Alex'],
      });
    });

    it('lets the user fill in the surname when the account has none', async () => {
      users.findById.mockResolvedValue({
        displayName: 'Alex',
        windoorNames: [],
      });

      await expect(service.getSettings(userId)).resolves.toMatchObject({
        firstName: 'Alex',
        lastName: '',
        firstNameEditable: false,
        lastNameEditable: true,
      });
    });

    it('reports the days the user chose, or the server default', async () => {
      client.syncWeekdays.mockReturnValue([4]);
      users.findById.mockResolvedValue({
        ...trusting,
        windoorWeekdays: [6, 2],
      });
      expect((await service.getSettings(userId)).weekdays).toEqual([2, 6]);

      users.findById.mockResolvedValue({ ...trusting, windoorWeekdays: [] });
      expect((await service.getSettings(userId)).weekdays).toEqual([4]);
    });

    it('tells which weekdays are read and whether the sync is automatic', async () => {
      client.syncWeekdays.mockReturnValue([4]);
      client.isAutoSyncEnabled.mockReturnValue(false);

      expect(await service.getSettings(userId)).toMatchObject({
        weekdays: [4],
        autoSync: false,
      });
    });

    it('reports unavailable when the tunnel is not configured', async () => {
      client.isConfigured.mockReturnValue(false);
      await expect(service.getSettings(userId)).resolves.toMatchObject({
        available: false,
      });
    });

    it('does not report saved names that stopped being allowed', async () => {
      users.findById.mockResolvedValue({
        displayName: 'Sam Ruiz',
        windoorNames: ['Alex'],
      });
      await expect(service.getSettings(userId)).resolves.toMatchObject({
        names: [],
      });
    });

    describe('updateSettings', () => {
      it('saves the names tidied up and the trust choice', async () => {
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, {
          names: ['  Alex ', 'alex', 'Alex   Rivera', ''],
          trustFirstName: false,
          ownOtherAccounts: true,
        });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          windoorNames: ['Alex', 'Alex Rivera'],
          windoorTrustFirstName: false,
          windoorOwnOtherAccounts: true,
        });
      });

      it('keeps the saved names when only the trust choice changes', async () => {
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { trustFirstName: true });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          windoorNames: ['Alex', 'Alex Rivera'],
          windoorTrustFirstName: true,
        });
      });

      it('lets the user add the surname the account does not provide', async () => {
        const account = { displayName: 'Alex', windoorNames: [] };
        users.findById.mockResolvedValue(account);
        users.updateWindoorSettings.mockResolvedValue({
          ...account,
          lastName: 'Rivera',
          windoorNames: ['Alex Rivera'],
        });

        const result = await service.updateSettings(userId, {
          lastName: ' Rivera ',
          names: ['Alex Rivera'],
        });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          lastName: 'Rivera',
          windoorNames: ['Alex Rivera'],
        });
        // It depends on what the user typed, so it is not verified
        expect(result.allowedNames).toContainEqual({
          name: 'Alex Rivera',
          kind: 'FULL',
          origin: 'PROFILE',
          verified: false,
        });
      });

      it('saves aliases tidied up, so the user can choose them', async () => {
        users.updateWindoorSettings.mockImplementation(
          (_id: string, update: Record<string, unknown>) => ({
            ...trusting,
            ...update,
          }),
        );

        const result = await service.updateSettings(userId, {
          aliases: [' Lexi ', 'lexi', 'Alex  R.'],
          names: ['Alex', 'Lexi'],
        });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          windoorAliases: ['Lexi', 'Alex R.'],
          windoorNames: ['Alex', 'Lexi'],
        });
        expect(result.allowedNames).toContainEqual({
          name: 'Lexi',
          kind: 'FIRST',
          origin: 'ALIAS',
          verified: false,
        });
      });

      it("refuses an alias that is another account's name", async () => {
        users.findOtherDisplayNames.mockResolvedValue(['Sam Torres']);

        await expect(
          service.updateSettings(userId, { aliases: ['sam  torres'] }),
        ).rejects.toThrow(/another account/);
        expect(users.updateWindoorSettings).not.toHaveBeenCalled();
      });

      it('lets an alias that is only part of another name through', async () => {
        users.findOtherDisplayNames.mockResolvedValue(['Sam Torres']);
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { aliases: ['Sam'] });

        expect(users.updateWindoorSettings).toHaveBeenCalled();
      });

      it('does not recheck aliases that were already saved', async () => {
        users.findById.mockResolvedValue({
          ...trusting,
          windoorAliases: ['Sam Torres'],
        });
        users.findOtherDisplayNames.mockResolvedValue(['Sam Torres']);
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { aliases: ['Sam Torres'] });

        expect(users.updateWindoorSettings).toHaveBeenCalled();
      });

      it('saves the days the user flies, sorted and without repeats', async () => {
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { weekdays: [6, 2, 6] });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(
          userId,
          expect.objectContaining({ windoorWeekdays: [2, 6] }),
        );
      });

      it('leaves the days alone when they are not sent', async () => {
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { trustFirstName: true });

        expect(users.updateWindoorSettings.mock.calls[0][1]).not.toHaveProperty(
          'windoorWeekdays',
        );
      });

      it('drops a saved alias from the names when the alias is removed', async () => {
        users.findById.mockResolvedValue({
          ...trusting,
          windoorAliases: ['Lexi'],
          windoorNames: ['Alex', 'Lexi'],
        });
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, { aliases: [] });

        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          windoorAliases: [],
          windoorNames: ['Alex'],
        });
      });

      it('refuses choosing an alias that is not saved', async () => {
        await expect(
          service.updateSettings(userId, { names: ['Lexi'] }),
        ).rejects.toThrow(/Lexi/);
      });

      it('refuses to change what the account provides', async () => {
        await expect(
          service.updateSettings(userId, { lastName: 'Torres' }),
        ).rejects.toThrow(/comes from your account/);
        await expect(
          service.updateSettings(userId, { firstName: 'Sam' }),
        ).rejects.toThrow(/comes from your account/);
        expect(users.updateWindoorSettings).not.toHaveBeenCalled();
      });

      it('accepts the account value being sent back unchanged', async () => {
        users.updateWindoorSettings.mockResolvedValue(trusting);

        await service.updateSettings(userId, {
          firstName: 'alex',
          lastName: 'Rivera',
          names: ['Alex'],
        });

        // Nothing to store: both come from the account
        expect(users.updateWindoorSettings).toHaveBeenCalledWith(userId, {
          windoorNames: ['Alex'],
        });
      });

      it('refuses a name that is not allowed', async () => {
        await expect(
          service.updateSettings(userId, { names: ['Alex', 'Sam Torres'] }),
        ).rejects.toThrow(/Sam Torres/);
        expect(users.updateWindoorSettings).not.toHaveBeenCalled();
      });

      it('refuses a name built from a surname that is not saved', async () => {
        users.findById.mockResolvedValue({
          displayName: 'Alex',
          windoorNames: [],
        });

        await expect(
          service.updateSettings(userId, { names: ['Alex Rivera'] }),
        ).rejects.toThrow(/Alex Rivera/);
      });

      it('refuses an unknown user', async () => {
        users.findById.mockResolvedValue(null);
        await expect(
          service.updateSettings(userId, { names: ['Alex'] }),
        ).rejects.toThrow(NotFoundException);
      });
    });
  });

  describe('confirm', () => {
    it('creates the entry from the pending slot', async () => {
      slotModel.findOneAndUpdate.mockReturnValue(
        exec({
          _id: 'slot-id',
          type: 'SHARED',
          date: '2026-10-29',
          minutes: 5,
          note: '20:30 · SOUTH',
        }),
      );
      entries.create.mockResolvedValue({ id: 'entry-id' });

      await expect(service.confirm('slot-id', userId)).resolves.toEqual({
        ok: true,
      });
      expect(entries.create).toHaveBeenCalledWith(userId, {
        type: 'SHARED',
        date: '2026-10-29',
        minutes: 5,
        note: '20:30 · SOUTH',
      });
    });

    it('throws NotFoundException when the slot is not pending', async () => {
      slotModel.findOneAndUpdate.mockReturnValue(exec(null));
      await expect(service.confirm('x', userId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('dismiss', () => {
    it('throws NotFoundException when the slot is not pending', async () => {
      slotModel.findOneAndUpdate.mockReturnValue(exec(null));
      await expect(service.dismiss('x', userId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('sanitizeWeekdays', () => {
    it('keeps valid weekdays sorted, without repeats', () => {
      expect(sanitizeWeekdays([6, 2, 2, 0])).toEqual([0, 2, 6]);
    });

    it('drops invalid ones and returns nothing when none are left', () => {
      expect(sanitizeWeekdays([7, -1, 1.5])).toBeUndefined();
      expect(sanitizeWeekdays([])).toBeUndefined();
      expect(sanitizeWeekdays(undefined)).toBeUndefined();
    });
  });

  describe('normalizeNames', () => {
    it('collapses spaces and drops empty or repeated names', () => {
      expect(normalizeNames([' Ana  Lopez', 'ana lopez', ' ', 'Sam'])).toEqual([
        'Ana Lopez',
        'Sam',
      ]);
    });
  });
});
