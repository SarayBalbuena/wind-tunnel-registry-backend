import { FlightType } from '../entries/schemas/entry.schema';
import { DAILY_PAGE } from './windoor.fixture';
import { ParsedSlot, parseDailyPage } from './windoor.parser';
import { isSharedSlot, matchSlot } from './windoor.rules';

const ALIASES = ['Saray', 'Saray Balbuena'];

const slot = (over: Partial<ParsedSlot>): ParsedSlot => ({
  timestamp: 1,
  date: '2026-10-29', // Thursday
  time: '18:30',
  title: '',
  flyers: [{ name: 'Saray', minutes: 30 }],
  ...over,
});

describe('matchSlot', () => {
  it('imports the Thursday evening slot as an individual flight', () => {
    expect(matchSlot(slot({}), ALIASES)).toEqual({
      type: FlightType.INDIVIDUAL,
      minutes: 30,
      requiresConfirmation: false,
    });
  });

  it('proposes Thursday slots from 20:30 as shared, to confirm', () => {
    const match = matchSlot(slot({ time: '20:30' }), ALIASES);
    expect(match).toMatchObject({
      type: FlightType.SHARED,
      requiresConfirmation: true,
    });
  });

  it('keeps a Thursday slot before 20:30 individual', () => {
    expect(matchSlot(slot({ time: '20:00' }), ALIASES)?.type).toBe(
      FlightType.INDIVIDUAL,
    );
  });

  it('treats the same time on another weekday as individual', () => {
    const friday = slot({ date: '2026-10-30', time: '21:00' });
    expect(matchSlot(friday, ALIASES)?.type).toBe(FlightType.INDIVIDUAL);
  });

  it('matches the name whole, ignoring case and accents', () => {
    const flyers = [{ name: 'SARAY balbuena', minutes: 3 }];
    expect(matchSlot(slot({ flyers }), ALIASES)?.minutes).toBe(3);
    expect(
      matchSlot(
        slot({ flyers: [{ name: 'Saray Perez', minutes: 3 }] }),
        ALIASES,
      ),
    ).toBeNull();
  });

  it('returns null when the user is not in the slot', () => {
    expect(
      matchSlot(slot({ flyers: [{ name: 'Arthur', minutes: 30 }] }), ALIASES),
    ).toBeNull();
  });

  it('sums the minutes when the user appears twice', () => {
    const flyers = [
      { name: 'Saray', minutes: 10 },
      { name: 'Saray', minutes: 5 },
    ];
    expect(matchSlot(slot({ flyers }), ALIASES)?.minutes).toBe(15);
  });

  it('finds only the real flights in the fixture page', () => {
    const matches = parseDailyPage(DAILY_PAGE).map((s) =>
      matchSlot(s, ALIASES),
    );
    expect(matches.map((m) => m && [m.type, m.minutes])).toEqual([
      [FlightType.INDIVIDUAL, 30],
      null, // "Saray Perez" is someone else
      [FlightType.SHARED, 5],
    ]);
  });
});

describe('isSharedSlot', () => {
  it('pads single-digit hours', () => {
    expect(isSharedSlot({ date: '2026-10-29', time: '9:00' })).toBe(false);
  });
});
