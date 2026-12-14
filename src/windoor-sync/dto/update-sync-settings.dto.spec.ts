import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateSyncSettingsDto } from './update-sync-settings.dto';

const errorsFor = async (body: Record<string, unknown>) =>
  (await validate(plainToInstance(UpdateSyncSettingsDto, body))).map(
    (error) => error.property,
  );

describe('UpdateSyncSettingsDto', () => {
  it('accepts nicknames with numbers, dots and spaces', async () => {
    await expect(errorsFor({ aliases: ['Alex R.', 'Lexi2'] })).resolves.toEqual(
      [],
    );
  });

  it('rejects aliases with symbols, too short or too many', async () => {
    await expect(errorsFor({ aliases: ['<b>x</b>'] })).resolves.toEqual([
      'aliases',
    ]);
    await expect(errorsFor({ aliases: ['A'] })).resolves.toEqual(['aliases']);
    await expect(
      errorsFor({ aliases: ['Aa', 'Bb', 'Cc', 'Dd'] }),
    ).resolves.toEqual(['aliases']);
  });

  it('accepts an empty surname to clear it, and rejects digits in it', async () => {
    await expect(errorsFor({ lastName: '' })).resolves.toEqual([]);
    await expect(errorsFor({ lastName: 'R1vera' })).resolves.toEqual([
      'lastName',
    ]);
  });

  it('accepts the days a user flies', async () => {
    await expect(errorsFor({ weekdays: [4] })).resolves.toEqual([]);
    await expect(
      errorsFor({ weekdays: [0, 1, 2, 3, 4, 5, 6] }),
    ).resolves.toEqual([]);
  });

  it('rejects no days, days out of range, or not whole numbers', async () => {
    await expect(errorsFor({ weekdays: [] })).resolves.toEqual(['weekdays']);
    await expect(errorsFor({ weekdays: [7] })).resolves.toEqual(['weekdays']);
    await expect(errorsFor({ weekdays: [-1] })).resolves.toEqual(['weekdays']);
    await expect(errorsFor({ weekdays: [1.5] })).resolves.toEqual(['weekdays']);
    await expect(
      errorsFor({ weekdays: [0, 1, 2, 3, 4, 5, 6, 0] }),
    ).resolves.toEqual(['weekdays']);
  });
});
