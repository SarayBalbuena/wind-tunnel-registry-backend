import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Request } from 'express';
import { vi } from 'vitest';
import {
  HISTORY_THROTTLE_TTL_MS,
  WindoorSyncController,
} from './windoor-sync.controller';
import { WindoorSyncService } from './windoor-sync.service';

describe('WindoorSyncController', () => {
  let controller: WindoorSyncController;

  const mockService = {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    sync: vi.fn(),
    startHistory: vi.fn(),
    estimateHistory: vi.fn(),
    getHistory: vi.fn(),
    cancelHistory: vi.fn(),
    findPending: vi.fn(),
    confirm: vi.fn(),
    dismiss: vi.fn(),
  };
  const mockRequest = {
    user: { _id: { toString: () => 'id' } },
  } as unknown as Request;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [WindoorSyncController],
      providers: [{ provide: WindoorSyncService, useValue: mockService }],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = app.get(WindoorSyncController);
    vi.clearAllMocks();
  });

  describe('history throttle', () => {
    it('allows a few scans a day per user', () => {
      const handler = (controller as unknown as Record<string, object>)
        .startHistory;
      expect(Reflect.getMetadata('THROTTLER:LIMITwindoor-sync', handler)).toBe(
        4,
      );
      expect(Reflect.getMetadata('THROTTLER:TTLwindoor-sync', handler)).toBe(
        HISTORY_THROTTLE_TTL_MS,
      );
    });
  });

  describe('settings', () => {
    it('should read the settings of the authenticated user', () => {
      mockService.getSettings.mockReturnValue('settings');

      expect(controller.getSettings(mockRequest)).toBe('settings');
      expect(mockService.getSettings).toHaveBeenCalledWith('id');
    });

    it('should save the names for the authenticated user only', () => {
      mockService.updateSettings.mockReturnValue('saved');
      const dto = { names: ['Alex'] };

      expect(controller.updateSettings(dto, mockRequest)).toBe('saved');
      expect(mockService.updateSettings).toHaveBeenCalledWith('id', dto);
    });
  });

  describe('history', () => {
    it('should start the scan for the authenticated user from the given day', () => {
      mockService.startHistory.mockReturnValue('started');

      expect(
        controller.startHistory(
          { from: '2024-01-01', to: '2024-03-31' },
          mockRequest,
        ),
      ).toBe('started');
      expect(mockService.startHistory).toHaveBeenCalledWith(
        'id',
        '2024-01-01',
        '2024-03-31',
      );
    });

    it('should estimate the next scan for the authenticated user', () => {
      mockService.estimateHistory.mockReturnValue('estimate');

      expect(controller.estimateHistory(mockRequest)).toBe('estimate');
      expect(mockService.estimateHistory).toHaveBeenCalledWith('id');
    });

    it('should stop the scan of the authenticated user only', () => {
      mockService.cancelHistory.mockReturnValue('stopping');

      expect(controller.cancelHistory(mockRequest)).toBe('stopping');
      expect(mockService.cancelHistory).toHaveBeenCalledWith('id');
    });

    it('should read the progress of the authenticated user only', () => {
      mockService.getHistory.mockReturnValue('progress');

      expect(controller.getHistory(mockRequest)).toBe('progress');
      expect(mockService.getHistory).toHaveBeenCalledWith('id');
    });
  });

  describe('sync', () => {
    it('should sync for the authenticated user', () => {
      mockService.sync.mockReturnValue('result');
      const dto = { from: '2026-10-01', dryRun: true };

      expect(controller.sync(dto, mockRequest)).toBe('result');
      expect(mockService.sync).toHaveBeenCalledWith('id', dto);
    });
  });

  describe('pending sessions', () => {
    it('should list the pending sessions of the authenticated user', () => {
      mockService.findPending.mockReturnValue(['slot']);

      expect(controller.findPending(mockRequest)).toEqual(['slot']);
      expect(mockService.findPending).toHaveBeenCalledWith('id');
    });

    it('should confirm a session for the authenticated user', () => {
      mockService.confirm.mockReturnValue({ ok: true });

      expect(controller.confirm('slot-id', mockRequest)).toEqual({ ok: true });
      expect(mockService.confirm).toHaveBeenCalledWith('slot-id', 'id');
    });

    it('should dismiss a session for the authenticated user', () => {
      mockService.dismiss.mockReturnValue({ ok: true });

      expect(controller.dismiss('slot-id', mockRequest)).toEqual({ ok: true });
      expect(mockService.dismiss).toHaveBeenCalledWith('slot-id', 'id');
    });
  });
});
