/** Lowercase, no accents, single spaces: how names are compared everywhere. */
export const normalizeName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const MIN_NAME_LENGTH = 2;

/** FIRST = a single word (just a first name); FULL = name and surname. */
export type NameKind = 'FULL' | 'FIRST';

/** Where a name comes from: the account, a surname the user added, or an alias. */
export type NameOrigin = 'ACCOUNT' | 'PROFILE' | 'ALIAS';

export interface ScheduleName {
  name: string;
  kind: NameKind;
  origin: NameOrigin;
  /**
   * True when the name comes from the account name (Google or the email
   * handle), which users cannot edit. Names typed in the profile are not
   * verified: they can be anything, so a match on them is never trusted.
   */
  verified: boolean;
}

export interface NameSource {
  displayName: string;
  firstName?: string;
  lastName?: string;
  /** Nicknames the tunnel registers some people under. Never verified. */
  aliases?: string[];
}

const wordsOf = (text: string): string[] =>
  text.split(/[^\p{L}]+/u).filter(Boolean);

const unique = (names: string[]): string[] => {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = normalizeName(name);
    if (name.length < MIN_NAME_LENGTH || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * Names derived from the account name: the full name and the first name
 * ("Alex Rivera" -> "Alex Rivera", "Alex"). Letters only, so "arivera93"
 * gives "arivera".
 */
export function accountNames(displayName: string): string[] {
  const words = wordsOf(displayName);
  return unique([words.join(' '), words[0] ?? '']);
}

/**
 * Names derived from the profile (first name and surnames), the way the
 * schedule may write them: "Maria Jose Lopez Ruiz" can appear as "Maria Jose",
 * "Maria", "Maria Lopez" or the whole thing.
 */
export function profileNames(firstName = '', lastName = ''): string[] {
  const first = wordsOf(firstName);
  const last = wordsOf(lastName);
  if (first.length === 0) return [];

  const given = first.join(' ');
  return unique([
    last.length > 0 ? `${given} ${last.join(' ')}` : '',
    last.length > 0 ? `${given} ${last[0]}` : '',
    last.length > 0 ? `${first[0]} ${last[0]}` : '',
    given,
    first[0],
  ]);
}

/** First name and surname(s) the account name provides; either may be empty. */
export function accountParts(displayName: string): {
  firstName: string;
  lastName: string;
} {
  const words = wordsOf(displayName);
  return { firstName: words[0] ?? '', lastName: words.slice(1).join(' ') };
}

/**
 * Every name the account may look for, verified ones first. Verified names
 * come only from the account name. The profile can only fill in what the
 * account does not provide (typically the surname), and aliases are free
 * text: names that depend on either are not verified.
 */
export function scheduleNamesFor(source: NameSource): ScheduleName[] {
  const account = accountParts(source.displayName);
  const verified = unique([
    ...accountNames(source.displayName),
    ...profileNames(account.firstName, account.lastName),
  ]);
  const verifiedKeys = new Set(verified.map(normalizeName));

  const firstName = account.firstName || source.firstName;
  const lastName = account.lastName || source.lastName;

  const profile = profileNames(firstName, lastName);
  const profileKeys = new Set(profile.map(normalizeName));
  const aliases = (source.aliases ?? []).map((alias) =>
    alias.replace(/\s+/g, ' ').trim(),
  );

  return unique([...verified, ...profile, ...aliases]).map((name) => {
    const key = normalizeName(name);
    const origin: NameOrigin = verifiedKeys.has(key)
      ? 'ACCOUNT'
      : profileKeys.has(key)
        ? 'PROFILE'
        : 'ALIAS';
    return {
      name,
      kind: name.trim().split(/\s+/).length >= 2 ? 'FULL' : 'FIRST',
      origin,
      verified: origin === 'ACCOUNT',
    };
  });
}

/** The saved names that are still allowed for the account. */
export function selectedNames(
  source: NameSource,
  names: string[] = [],
): ScheduleName[] {
  const wanted = new Set(names.map(normalizeName));
  return scheduleNamesFor(source).filter((entry) =>
    wanted.has(normalizeName(entry.name)),
  );
}

/** The identity fields of a stored user, as a name source. */
export const nameSourceOf = (user: {
  displayName?: string;
  firstName?: string;
  lastName?: string;
  windoorAliases?: string[];
}): NameSource => ({
  displayName: user.displayName ?? '',
  firstName: user.firstName,
  lastName: user.lastName,
  aliases: user.windoorAliases,
});
