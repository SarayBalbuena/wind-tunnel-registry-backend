import {
  accountNames,
  accountParts,
  nameSourceOf,
  normalizeName,
  profileNames,
  scheduleNamesFor,
  selectedNames,
} from './windoor.identity';

describe('accountNames', () => {
  it('allows the full name and the first name', () => {
    expect(accountNames('Alex Rivera')).toEqual(['Alex Rivera', 'Alex']);
  });

  it('allows a single name once', () => {
    expect(accountNames('Alex')).toEqual(['Alex']);
  });

  it('keeps letters only, so an email-style name is not a person name', () => {
    expect(accountNames('arivera93')).toEqual(['arivera']);
    expect(accountNames('alex.rivera')).toEqual(['alex rivera', 'alex']);
  });

  it('allows nothing when the account name has no usable letters', () => {
    expect(accountNames('1234')).toEqual([]);
    expect(accountNames('')).toEqual([]);
  });

  it('keeps accents', () => {
    expect(accountNames('Zoë Álvarez')).toEqual(['Zoë Álvarez', 'Zoë']);
  });
});

describe('accountParts', () => {
  it('splits the first name from the surname(s)', () => {
    expect(accountParts('Alex Rivera Gómez')).toEqual({
      firstName: 'Alex',
      lastName: 'Rivera Gómez',
    });
  });

  it('has no surname when the account name is one word', () => {
    expect(accountParts('Alex')).toEqual({ firstName: 'Alex', lastName: '' });
  });

  it('has nothing when there are no letters', () => {
    expect(accountParts('1234')).toEqual({ firstName: '', lastName: '' });
  });
});

describe('profileNames', () => {
  it('builds the ways a schedule may write a name', () => {
    expect(profileNames('Maria José', 'López Ruiz')).toEqual([
      'Maria José López Ruiz',
      'Maria José López',
      'Maria López',
      'Maria José',
      'Maria',
    ]);
  });

  it('gives only the first name without a surname', () => {
    expect(profileNames('Alex')).toEqual(['Alex']);
  });

  it('gives nothing without a first name', () => {
    expect(profileNames('', 'Rivera')).toEqual([]);
  });
});

describe('scheduleNamesFor', () => {
  it('verifies every name that comes from the account name', () => {
    expect(scheduleNamesFor({ displayName: 'Alex Rivera' })).toEqual([
      { name: 'Alex Rivera', kind: 'FULL', origin: 'ACCOUNT', verified: true },
      { name: 'Alex', kind: 'FIRST', origin: 'ACCOUNT', verified: true },
    ]);
  });

  it('verifies the first surname alone when the account has two', () => {
    const names = scheduleNamesFor({ displayName: 'Alex Rivera Gómez' });

    expect(names.find((entry) => entry.name === 'Alex Rivera')).toMatchObject({
      verified: true,
    });
  });

  it('does not verify names that depend on a surname typed in the profile', () => {
    const names = scheduleNamesFor({
      displayName: 'Alex',
      lastName: 'Rivera',
    });

    expect(names).toEqual([
      { name: 'Alex', kind: 'FIRST', origin: 'ACCOUNT', verified: true },
      { name: 'Alex Rivera', kind: 'FULL', origin: 'PROFILE', verified: false },
    ]);
  });

  it('ignores profile names the account already provides', () => {
    const names = scheduleNamesFor({
      displayName: 'Alex Rivera',
      firstName: 'Sam',
      lastName: 'Torres',
    });

    expect(names.map((entry) => entry.name)).toEqual(['Alex Rivera', 'Alex']);
  });

  it('builds a profile first name only when the account has none', () => {
    const names = scheduleNamesFor({ displayName: '1234', firstName: 'Alex' });

    expect(names).toEqual([
      { name: 'Alex', kind: 'FIRST', origin: 'PROFILE', verified: false },
    ]);
  });
});

describe('aliases', () => {
  it('adds them after the account names, never verified', () => {
    expect(
      scheduleNamesFor({
        displayName: 'Alex Rivera',
        aliases: ['Lexi', 'Alex R.'],
      }),
    ).toEqual([
      { name: 'Alex Rivera', kind: 'FULL', origin: 'ACCOUNT', verified: true },
      { name: 'Alex', kind: 'FIRST', origin: 'ACCOUNT', verified: true },
      { name: 'Lexi', kind: 'FIRST', origin: 'ALIAS', verified: false },
      { name: 'Alex R.', kind: 'FULL', origin: 'ALIAS', verified: false },
    ]);
  });

  it('does not duplicate an alias that is already an account name', () => {
    const names = scheduleNamesFor({
      displayName: 'Alex Rivera',
      aliases: ['alex'],
    });

    expect(names.filter((entry) => entry.origin === 'ALIAS')).toEqual([]);
  });

  it('can be selected like any other name', () => {
    expect(
      selectedNames({ displayName: 'Alex Rivera', aliases: ['Lexi'] }, [
        'lexi',
      ]),
    ).toEqual([
      { name: 'Lexi', kind: 'FIRST', origin: 'ALIAS', verified: false },
    ]);
  });
});

describe('nameSourceOf', () => {
  it('reads the identity fields of a stored user', () => {
    expect(
      nameSourceOf({
        displayName: 'Alex',
        lastName: 'Rivera',
        windoorAliases: ['Lexi'],
      }),
    ).toEqual({
      displayName: 'Alex',
      firstName: undefined,
      lastName: 'Rivera',
      aliases: ['Lexi'],
    });
  });
});

describe('selectedNames', () => {
  const source = { displayName: 'Alex Rivera' };

  it('keeps saved names that are allowed, ignoring case and accents', () => {
    expect(
      selectedNames({ displayName: 'Zoë Álvarez' }, ['zoe', 'ZOE ALVAREZ']),
    ).toHaveLength(2);
  });

  it('drops names that belong to someone else', () => {
    expect(selectedNames(source, ['Alex', 'Sam Torres', 'Rivera'])).toEqual([
      { name: 'Alex', kind: 'FIRST', origin: 'ACCOUNT', verified: true },
    ]);
  });

  it('does not accept a name that merely contains the account name', () => {
    expect(selectedNames(source, ['Alex Perez'])).toEqual([]);
  });

  it('accepts nothing when there are no names', () => {
    expect(selectedNames(source)).toEqual([]);
  });
});

describe('normalizeName', () => {
  it('lowercases, strips accents and collapses spaces', () => {
    expect(normalizeName('  Zoë   ÁLVAREZ ')).toBe('zoe alvarez');
  });
});
