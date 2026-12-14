import {
  allowedScheduleNames,
  namesAllowedFor,
  normalizeName,
} from './windoor.identity';

describe('allowedScheduleNames', () => {
  it('allows the full name and the first name', () => {
    expect(allowedScheduleNames('Saray Balbuena')).toEqual([
      'Saray Balbuena',
      'Saray',
    ]);
  });

  it('allows a single name once', () => {
    expect(allowedScheduleNames('Saray')).toEqual(['Saray']);
  });

  it('keeps letters only, so an email-style name is not a person name', () => {
    expect(allowedScheduleNames('sbalbuena93')).toEqual(['sbalbuena']);
    expect(allowedScheduleNames('saray.balbuena')).toEqual([
      'saray balbuena',
      'saray',
    ]);
  });

  it('allows nothing when the account name has no usable letters', () => {
    expect(allowedScheduleNames('1234')).toEqual([]);
    expect(allowedScheduleNames('')).toEqual([]);
  });

  it('keeps accents', () => {
    expect(allowedScheduleNames('Raül Tarragó')).toEqual([
      'Raül Tarragó',
      'Raül',
    ]);
  });
});

describe('namesAllowedFor', () => {
  it('keeps names that match the account name, ignoring case and accents', () => {
    expect(namesAllowedFor('Raül Tarragó', ['raul', 'RAUL TARRAGO'])).toEqual([
      'raul',
      'RAUL TARRAGO',
    ]);
  });

  it('drops names that belong to someone else', () => {
    expect(
      namesAllowedFor('Saray Balbuena', ['Saray', 'Pol Albert', 'Balbuena']),
    ).toEqual(['Saray']);
  });

  it('does not accept a name that merely contains the account name', () => {
    expect(namesAllowedFor('Saray Balbuena', ['Saray Perez'])).toEqual([]);
  });

  it('accepts nothing when there are no names', () => {
    expect(namesAllowedFor('Saray Balbuena')).toEqual([]);
  });
});

describe('normalizeName', () => {
  it('lowercases, strips accents and collapses spaces', () => {
    expect(normalizeName('  Raül   TARRAGÓ ')).toBe('raul tarrago');
  });
});
