import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Request } from 'express';
import { vi } from 'vitest';
import { FlightType } from '../entries/schemas/entry.schema';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';

describe('PurchasesController', () => {
  let controller: PurchasesController;

  const mockService = {
    create: vi.fn(),
    findAll: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };
  const mockRequest = {
    user: { _id: { toString: () => 'id' } },
  } as unknown as Request;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [PurchasesController],
      providers: [{ provide: PurchasesService, useValue: mockService }],
    }).compile();
    controller = app.get(PurchasesController);
    vi.clearAllMocks();
  });

  describe('create', () => {
    it('should create the purchase for the authenticated user', () => {
      const dto = {
        type: FlightType.SHARED,
        date: '2026-10-15',
        quantity: 4,
        paidQuantity: 3,
        totalPrice: 180,
      };
      mockService.create.mockReturnValue('created');

      expect(controller.create(dto, mockRequest)).toBe('created');
      expect(mockService.create).toHaveBeenCalledWith('id', dto);
    });
  });

  describe('list', () => {
    it('should list the purchases of the authenticated user', () => {
      mockService.findAll.mockReturnValue(['p']);

      expect(controller.list(mockRequest)).toEqual(['p']);
      expect(mockService.findAll).toHaveBeenCalledWith('id');
    });
  });

  describe('update', () => {
    it('should update with the id, the user and the dto', () => {
      controller.update('p1', { quantity: 60 }, mockRequest);

      expect(mockService.update).toHaveBeenCalledWith('p1', 'id', {
        quantity: 60,
      });
    });

    it('should propagate NotFoundException', () => {
      mockService.update.mockImplementation(() => {
        throw new NotFoundException('Purchase not found');
      });

      expect(() => controller.update('p1', {}, mockRequest)).toThrow(
        NotFoundException,
      );
    });
  });

  describe('remove', () => {
    it('should delete scoped to the authenticated user', () => {
      controller.remove('p1', mockRequest);

      expect(mockService.remove).toHaveBeenCalledWith('p1', 'id');
    });
  });
});
