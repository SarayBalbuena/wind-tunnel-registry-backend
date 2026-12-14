import { vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EntriesService } from '../entries/entries.service';
import { UsersService } from '../users/users.service';
import { normalizeNames, WindoorSyncService } from './windoor-sync.service';
import { WindoorClient } from './windoor.client';
import { DAILY_PAGE, EMPTY_PAGE } from './windoor.fixture';
import { SyncedSlot } from './schemas/synced-slot.schema';

describe('WindoorSyncService', () => {
  let service: WindoorSyncService;
  const userId = '64b7f0c2a1b2c3d4e5f60718';

  const slotModel = {
    updateOne: vi.fn(),
    deleteOne: vi.fn(),
    exists: vi.fn(),
    find: vi.fn(),
    findOneAndUpdate: vi.fn(),
  };
  const entries = { create: vi.fn() };
  const client = { isConfigured: vi.fn(), fetchDay: vi.fn() };
  const users = {
    findById: vi.fn(),
    findSyncEnabled: vi.fn(),
    updateWindoorNames: vi.fn(),
  };
  const enabledUser = {
    windoorSyncEnabled: true,
    windoorNames: ['Saray', 'Saray Balbuena'],
  };

  const exec = <T>(value: T) => ({ exec: () => Promise.resolve(value) });

  beforeEach(async () => {
    vi.resetAllMocks();
    users.findById.mockResolvedValue(enabledUser);
    client.isConfigured.mockReturnValue(true);
    client.fetchDay.mockResolvedValue(EMPTY_PAGE);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WindoorSyncService,
        { provide: getModelToken(SyncedSlot.name), useValue: slotModel },
        { provide: EntriesService, useValue: entries },
        { provide: UsersService, useValue: users },
        { provide: WindoorClient, useValue: client },
      ],
    }).compile();
    service = module.get(WindoorSyncService);
  });

  describe('sync', () => {
    it('creates the individual entry and proposes the shared one', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });

      const result = await service.sync(userId, {
        from: '2026-10-29',
        to: '2026-10-29',
      });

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
    });

    it('skips slots already in the ledger', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.updateOne.mockResolvedValue({ upsertedId: null });

      const result = await service.sync(userId, {
        from: '2026-10-29',
        to: '2026-10-29',
      });

      expect(result).toMatchObject({ imported: 0, pending: 0, skipped: 2 });
      expect(entries.create).not.toHaveBeenCalled();
    });

    it('writes nothing on a dry run', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      slotModel.exists.mockResolvedValue(null);

      const result = await service.sync(userId, {
        from: '2026-10-29',
        to: '2026-10-29',
        dryRun: true,
      });

      expect(result).toMatchObject({ imported: 1, pending: 1 });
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

      const result = await service.sync(userId, {
        from: '2026-10-29',
        to: '2026-10-29',
      });

      expect(slotModel.deleteOne).toHaveBeenCalledWith({ _id: 'slot-id' });
      expect(result.imported).toBe(0);
      expect(result.failedDays).toContain('2026-10-29');
    });

    it('rejects ranges over 31 days', async () => {
      await expect(
        service.sync(userId, { from: '2026-01-01', to: '2026-03-01' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects users the sync is not enabled for', async () => {
      users.findById.mockResolvedValue({
        windoorSyncEnabled: false,
        windoorNames: ['Saray'],
      });
      await expect(service.sync(userId, {})).rejects.toThrow(
        ForbiddenException,
      );
      expect(client.fetchDay).not.toHaveBeenCalled();
    });

    it('asks for names first when the user has none', async () => {
      users.findById.mockResolvedValue({
        windoorSyncEnabled: true,
        windoorNames: [],
      });
      await expect(service.sync(userId, {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('matches the names of the requesting user, not anyone else', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      users.findById.mockResolvedValue({
        windoorSyncEnabled: true,
        windoorNames: ['Arthur'],
      });
      slotModel.updateOne.mockResolvedValue({ upsertedId: 'slot-id' });
      entries.create.mockResolvedValue({ id: 'entry-id' });

      const result = await service.sync(userId, {
        from: '2026-10-29',
        to: '2026-10-29',
      });

      // Arthur only appears in the 20:30 shared slot (30')
      expect(result).toMatchObject({ imported: 0, pending: 1 });
    });

    it('rejects when not configured', async () => {
      client.isConfigured.mockReturnValue(false);
      await expect(service.sync(userId, {})).rejects.toThrow(
        BadRequestException,
      );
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

  describe('syncDaily', () => {
    it('reads each day once and syncs every enabled user', async () => {
      client.fetchDay.mockResolvedValue(DAILY_PAGE);
      users.findSyncEnabled.mockResolvedValue([
        { _id: { toString: () => 'user-a' }, windoorNames: ['Saray'] },
        { _id: { toString: () => 'user-b' }, windoorNames: ['Arthur'] },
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

    it('does nothing when no user has the sync enabled', async () => {
      users.findSyncEnabled.mockResolvedValue([]);
      await service.syncDaily();
      expect(client.fetchDay).not.toHaveBeenCalled();
    });

    it('does nothing when the tunnel is not configured', async () => {
      client.isConfigured.mockReturnValue(false);
      await service.syncDaily();
      expect(users.findSyncEnabled).not.toHaveBeenCalled();
    });
  });

  describe('settings', () => {
    it('reports whether the sync is enabled and the saved names', async () => {
      await expect(service.getSettings(userId)).resolves.toEqual({
        enabled: true,
        names: ['Saray', 'Saray Balbuena'],
      });
    });

    it('reports disabled for a user without the flag', async () => {
      users.findById.mockResolvedValue({ windoorNames: [] });
      await expect(service.getSettings(userId)).resolves.toEqual({
        enabled: false,
        names: [],
      });
    });

    it('saves the names tidied up', async () => {
      users.updateWindoorNames.mockResolvedValue({
        windoorNames: ['Saray', 'Saray Balbuena'],
      });

      await service.updateSettings(userId, {
        names: ['  Saray ', 'saray', 'Saray   Balbuena', ''],
      });

      expect(users.updateWindoorNames).toHaveBeenCalledWith(userId, [
        'Saray',
        'Saray Balbuena',
      ]);
    });

    it('refuses to save names when the sync is not enabled', async () => {
      users.updateWindoorNames.mockResolvedValue(null);
      await expect(
        service.updateSettings(userId, { names: ['Saray'] }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('normalizeNames', () => {
    it('collapses spaces and drops empty or repeated names', () => {
      expect(normalizeNames([' Ana  Lopez', 'ana lopez', ' ', 'Pol'])).toEqual([
        'Ana Lopez',
        'Pol',
      ]);
    });
  });
});
