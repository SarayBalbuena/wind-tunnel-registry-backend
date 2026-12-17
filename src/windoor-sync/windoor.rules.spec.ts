import { FlightType } from '../entries/schemas/entry.schema';
import { DAILY_PAGE } from './windoor.fixture';
import { NameSource, selectedNames } from './windoor.identity';
import { ParsedSlot, parseDailyPage } from './windoor.parser';
import { isSharedSlot, matchSlot, pickReason } from './windoor.rules';

const ACCOUNT: NameSource = { displayName: 'Alex Rivera' };
/** Both names of the account, chosen by the user. */
const BOTH = selectedNames(ACCOUNT, ['Alex', 'Alex Rivera']);
const FULL_ONLY = selectedNames(ACCOUNT, ['Alex Rivera']);
const NO_TRUST = { trustFirstName: false };
const TRUST = { trustFirstName: true };

const slot = (over: Partial<ParsedSlot>): ParsedSlot => ({
  timestamp: 1,
  date: '2026-10-29', // Thursday
  time: '18:30',
  title: '',
  flyers: [{ name: 'Alex Rivera', minutes: 30 }],
  ...over,
});

describe('matchSlot', () => {
  it('imports an unambiguous full-name match as an individual flight', () => {
    expect(matchSlot(slot({}), BOTH, NO_TRUST)).toEqual({
      type: FlightType.INDIVIDUAL,
      minutes: 30,
      reason: null,
      matches: 1,
      fullName: true,
    });
  });

  describe('a first name alone', () => {
    const firstOnly = slot({ flyers: [{ name: 'Alex', minutes: 30 }] });

    it('is proposed by default, because two people can share it', () => {
      expect(matchSlot(firstOnly, BOTH, NO_TRUST)?.reason).toBe('FIRST_NAME');
    });

    it('is imported when the user chose to trust it', () => {
      expect(matchSlot(firstOnly, BOTH, TRUST)?.reason).toBeNull();
    });

    it('is not even looked for when only the full name was chosen', () => {
      expect(matchSlot(firstOnly, FULL_ONLY, TRUST)).toBeNull();
    });
  });

  describe('a name typed in the profile', () => {
    const typed = selectedNames({ displayName: 'Alex', lastName: 'Torres' }, [
      'Alex Torres',
    ]);
    const flyers = [{ name: 'Alex Torres', minutes: 30 }];

    it('is never imported on its own, however much it is trusted', () => {
      expect(matchSlot(slot({ flyers }), typed, TRUST)?.reason).toBe(
        'UNVERIFIED',
      );
    });
  });

  describe('an alias', () => {
    const alias = selectedNames(
      { displayName: 'Alex Rivera', aliases: ['Lexi'] },
      ['Lexi'],
    );
    const flyers = [{ name: 'Lexi', minutes: 30 }];

    it('is never imported on its own, however much it is trusted', () => {
      expect(matchSlot(slot({ flyers }), alias, TRUST)?.reason).toBe(
        'UNVERIFIED',
      );
    });
  });

  describe('the same name twice in a slot', () => {
    const flyers = [
      { name: 'Alex Rivera', minutes: 10 },
      { name: 'Alex Rivera', minutes: 5 },
    ];

    it('is proposed and does not add up the minutes of two people', () => {
      expect(matchSlot(slot({ flyers }), BOTH, TRUST)).toMatchObject({
        reason: 'DUPLICATE_NAME',
        minutes: 10,
        matches: 2,
      });
    });
  });

  describe('the shared Thursday session', () => {
    it('is proposed from 20:30', () => {
      const match = matchSlot(slot({ time: '20:30' }), BOTH, NO_TRUST);
      expect(match).toMatchObject({
        type: FlightType.SHARED,
        reason: 'SHARED',
      });
    });

    it('keeps a Thursday slot before 20:30 individual', () => {
      expect(matchSlot(slot({ time: '20:00' }), BOTH, NO_TRUST)?.type).toBe(
        FlightType.INDIVIDUAL,
      );
    });

    it('treats the same time on another weekday as individual', () => {
      const friday = slot({ date: '2026-10-30', time: '21:00' });
      expect(matchSlot(friday, BOTH, NO_TRUST)?.type).toBe(
        FlightType.INDIVIDUAL,
      );
    });
  });

  it('matches the whole name, ignoring case and accents', () => {
    const flyers = [{ name: 'ALEX rivera', minutes: 3 }];
    expect(matchSlot(slot({ flyers }), BOTH, NO_TRUST)?.minutes).toBe(3);

    const other = [{ name: 'Alex Perez', minutes: 3 }];
    expect(matchSlot(slot({ flyers: other }), BOTH, NO_TRUST)).toBeNull();
  });

  it('returns null when the user is not in the slot', () => {
    const flyers = [{ name: 'Jordan', minutes: 30 }];
    expect(matchSlot(slot({ flyers }), BOTH, NO_TRUST)).toBeNull();
  });

  it('finds only the real flights in the fixture page', () => {
    const matches = parseDailyPage(DAILY_PAGE).map((s) =>
      matchSlot(s, BOTH, TRUST),
    );
    expect(matches.map((m) => m && [m.type, m.minutes, m.reason])).toEqual([
      [FlightType.INDIVIDUAL, 30, null],
      null, // "Alex Perez" is someone else
      [FlightType.SHARED, 5, 'SHARED'],
    ]);
  });
});

describe('pickReason', () => {
  it('shows the most informative reason first', () => {
    expect(pickReason(['SHARED', 'FIRST_NAME', 'UNVERIFIED'])).toBe(
      'UNVERIFIED',
    );
    expect(pickReason(['SHARED', 'OTHER_USER'])).toBe('OTHER_USER');
  });

  it('is null when there is nothing to confirm', () => {
    expect(pickReason([null, undefined])).toBeNull();
  });
});

describe('isSharedSlot', () => {
  it('pads single-digit hours', () => {
    expect(isSharedSlot({ date: '2026-10-29', time: '9:00' })).toBe(false);
  });
});
