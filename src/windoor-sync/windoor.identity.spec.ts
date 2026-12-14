import {
  allowedScheduleNames,
  namesAllowedFor,
  normalizeName,
} from './windoor.identity';

describe('allowedScheduleNames', () => {
  it('allows the full name and the first name', () => {
    expect(allowedScheduleNames('Alex Rivera')).toEqual([
      'Alex Rivera',
      'Alex',
    ]);
  });

  it('allows a single name once', () => {
    expect(allowedScheduleNames('Alex')).toEqual(['Alex']);
  });

  it('keeps letters only, so an email-style name is not a person name', () => {
    expect(allowedScheduleNames('arivera93')).toEqual(['arivera']);
    expect(allowedScheduleNames('alex.rivera')).toEqual([
      'alex rivera',
      'alex',
    ]);
  });

  it('allows nothing when the account name has no usable letters', () => {
    expect(allowedScheduleNames('1234')).toEqual([]);
    expect(allowedScheduleNames('')).toEqual([]);
  });

  it('keeps accents', () => {
    expect(allowedScheduleNames('Zoë Álvarez')).toEqual(['Zoë Álvarez', 'Zoë']);
  });
});

describe('namesAllowedFor', () => {
  it('keeps names that match the account name, ignoring case and accents', () => {
    expect(namesAllowedFor('Zoë Álvarez', ['zoe', 'ZOE ALVAREZ'])).toEqual([
      'zoe',
      'ZOE ALVAREZ',
    ]);
  });

  it('drops names that belong to someone else', () => {
    expect(
      namesAllowedFor('Alex Rivera', ['Alex', 'Sam Torres', 'Rivera']),
    ).toEqual(['Alex']);
  });

  it('does not accept a name that merely contains the account name', () => {
    expect(namesAllowedFor('Alex Rivera', ['Alex Perez'])).toEqual([]);
  });

  it('accepts nothing when there are no names', () => {
    expect(namesAllowedFor('Alex Rivera')).toEqual([]);
  });
});

describe('normalizeName', () => {
  it('lowercases, strips accents and collapses spaces', () => {
    expect(normalizeName('  Zoë   ÁLVAREZ ')).toBe('zoe alvarez');
  });
});
