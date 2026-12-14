/** Lowercase, no accents, single spaces: how names are compared everywhere. */
export const normalizeName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const MIN_NAME_LENGTH = 2;

/**
 * The names an account may use on the tunnel schedule, derived from its own
 * name: the full name and the first name ("Saray Balbuena" -> "Saray Balbuena",
 * "Saray"). Letters only, so "sbalbuena93" gives "sbalbuena". Users cannot
 * edit their account name, so nobody can claim another person's name.
 */
export function allowedScheduleNames(displayName: string): string[] {
  const words = displayName.split(/[^\p{L}]+/u).filter(Boolean);
  const candidates = [words.join(' '), words[0] ?? ''];

  const seen = new Set<string>();
  return candidates.filter((name) => {
    const key = normalizeName(name);
    if (name.length < MIN_NAME_LENGTH || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Keeps only the names that match the account name. */
export function namesAllowedFor(
  displayName: string,
  names: string[] = [],
): string[] {
  const allowed = new Set(allowedScheduleNames(displayName).map(normalizeName));
  return names.filter((name) => allowed.has(normalizeName(name)));
}
