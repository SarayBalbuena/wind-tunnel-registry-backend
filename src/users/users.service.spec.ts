import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { User } from './schemas/user.schema';

describe('UsersService', () => {
  let service: UsersService;
  const userModel = {
    find: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    updateOne: vi.fn(),
  };
  const exec = <T>(value: T) => ({ exec: () => Promise.resolve(value) });
  const collection = {
    indexes: vi.fn(),
    dropIndex: vi.fn(),
    createIndex: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: { collection, ...userModel },
        },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  describe('onModuleInit', () => {
    it('replaces a non-sparse googleId index with a sparse one', async () => {
      collection.indexes.mockResolvedValue([
        { name: '_id_' },
        { name: 'googleId_1', unique: true },
      ]);

      await service.onModuleInit();

      expect(collection.dropIndex).toHaveBeenCalledWith('googleId_1');
      expect(collection.createIndex).toHaveBeenCalledWith(
        { googleId: 1 },
        { name: 'googleId_1', unique: true, sparse: true },
      );
    });

    it('does nothing when the index is already sparse', async () => {
      collection.indexes.mockResolvedValue([
        { name: 'googleId_1', unique: true, sparse: true },
      ]);

      await service.onModuleInit();

      expect(collection.dropIndex).not.toHaveBeenCalled();
      expect(collection.createIndex).not.toHaveBeenCalled();
    });

    it('does not crash startup when the migration fails', async () => {
      collection.indexes.mockRejectedValue(new Error('no connection'));

      await expect(service.onModuleInit()).resolves.toBeUndefined();
    });
  });

  describe('findWithWindoorNames', () => {
    it('only asks for users that picked at least one name', async () => {
      userModel.find.mockReturnValue(exec([{ email: 'a@b.c' }]));

      await expect(service.findWithWindoorNames()).resolves.toHaveLength(1);
      expect(userModel.find).toHaveBeenCalledWith({
        'windoorNames.0': { $exists: true },
      });
    });
  });

  describe('findOtherDisplayNames', () => {
    it('lists the display names of every account but the given one', async () => {
      const chain = {
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: () =>
          Promise.resolve([{ displayName: 'Sam Torres' }, { displayName: '' }]),
      };
      userModel.find.mockReturnValue(chain);

      const names = await service.findOtherDisplayNames('user-1');

      expect(userModel.find).toHaveBeenCalledWith({ _id: { $ne: 'user-1' } });
      expect(names).toEqual(['Sam Torres']);
    });
  });

  describe('setWindoorHistoryStartedAt', () => {
    it('saves when the scan started', async () => {
      userModel.updateOne.mockReturnValue(exec({}));
      const at = new Date('2026-12-15T10:00:00Z');

      await service.setWindoorHistoryStartedAt('user-id', at);

      expect(userModel.updateOne).toHaveBeenCalledWith(
        { _id: 'user-id' },
        { $set: { windoorHistoryStartedAt: at } },
      );
    });
  });

  describe('setWindoorHistoryScannedUntil', () => {
    it('only moves the progress forward', async () => {
      userModel.updateOne.mockReturnValue(exec({}));

      await service.setWindoorHistoryScannedUntil('user-id', '2024-03-26');

      expect(userModel.updateOne).toHaveBeenCalledWith(
        { _id: 'user-id' },
        { $max: { windoorHistoryScannedUntil: '2024-03-26' } },
      );
    });
  });

  describe('updateWindoorSettings', () => {
    it('sets the values and clears the empty ones', async () => {
      userModel.findByIdAndUpdate.mockReturnValue(exec({ email: 'a@b.c' }));

      await service.updateWindoorSettings('user-id', {
        lastName: '',
        windoorNames: ['Alex'],
        windoorTrustFirstName: false,
      });

      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'user-id',
        {
          $set: { windoorNames: ['Alex'], windoorTrustFirstName: false },
          $unset: { lastName: '' },
        },
        { returnDocument: 'after' },
      );
    });

    it('leaves out what was not sent', async () => {
      userModel.findByIdAndUpdate.mockReturnValue(exec({ email: 'a@b.c' }));

      await service.updateWindoorSettings('user-id', {
        windoorNames: ['Alex'],
      });

      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'user-id',
        { $set: { windoorNames: ['Alex'] } },
        { returnDocument: 'after' },
      );
    });
  });
});
