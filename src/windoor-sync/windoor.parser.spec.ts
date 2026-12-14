import { DAILY_PAGE, EMPTY_PAGE } from './windoor.fixture';
import { parseDailyPage } from './windoor.parser';

describe('parseDailyPage', () => {
  it('parses every slot with its local date, time and title', () => {
    const slots = parseDailyPage(DAILY_PAGE);

    expect(slots.map((s) => [s.date, s.time])).toEqual([
      ['2026-10-29', '18:30'],
      ['2026-10-29', '19:00'],
      ['2026-10-29', '20:30'],
    ]);
    expect(slots[0].title).toBe('PRO - Precio normal - SOUTH');
    expect(slots[0].timestamp).toBe(1793295000);
  });

  it('reads each flyer with their own minutes, not the group header', () => {
    const [first, second, third] = parseDailyPage(DAILY_PAGE);

    expect(first.flyers).toEqual([{ name: 'Saray', minutes: 30 }]);
    expect(second.flyers).toEqual([
      { name: 'Ana Lopez', minutes: 3 },
      { name: 'Saray Perez', minutes: 3 },
    ]);
    expect(third.flyers.map((f) => f.minutes)).toEqual([30, 30, 5]);
  });

  it('decodes HTML entities in titles', () => {
    expect(parseDailyPage(DAILY_PAGE)[2].title).toBe('Reserved - SOUTH & Co');
  });

  it('returns no slots for a page without any', () => {
    expect(parseDailyPage(EMPTY_PAGE)).toEqual([]);
  });
});
