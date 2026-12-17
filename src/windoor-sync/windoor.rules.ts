import { FlightType } from '../entries/schemas/entry.schema';
import { normalizeName, ScheduleName } from './windoor.identity';
import { ParsedSlot } from './windoor.parser';

/** Why a match is only proposed instead of imported. */
export type ConfirmReason =
  'UNVERIFIED' | 'OTHER_USER' | 'DUPLICATE_NAME' | 'FIRST_NAME' | 'SHARED';

/** Most informative first: this is the one shown to the user. */
const REASON_PRIORITY: ConfirmReason[] = [
  'UNVERIFIED',
  'OTHER_USER',
  'DUPLICATE_NAME',
  'FIRST_NAME',
  'SHARED',
];

export const pickReason = (
  reasons: (ConfirmReason | null | undefined)[],
): ConfirmReason | null =>
  REASON_PRIORITY.find((reason) => reasons.includes(reason)) ?? null;

export interface SlotMatch {
  type: FlightType;
  minutes: number;
  /** Set when the user must confirm the match; null when it is imported. */
  reason: ConfirmReason | null;
  /** How many people in the slot carry one of the user's names. */
  matches: number;
  /** Every match is on a name and surname, never on a first name alone. */
  fullName: boolean;
}

export interface MatchOptions {
  /** Import first-name-only matches of verified names without asking. */
  trustFirstName: boolean;
}

const THURSDAY = 4;
const SHARED_FROM = '20:30';

/** Zero-padded HH:MM strings compare correctly as text. */
const padTime = (time: string) => time.padStart(5, '0');

export const isSharedSlot = (slot: Pick<ParsedSlot, 'date' | 'time'>) =>
  new Date(`${slot.date}T12:00:00Z`).getUTCDay() === THURSDAY &&
  padTime(slot.time) >= SHARED_FROM;

/**
 * Decides whether a slot is the user's flight and how sure we are. Names are
 * matched whole, ignoring case and accents. Only an unambiguous match on a
 * verified name is imported; everything else is proposed, with the reason:
 * - the name is not verified (typed in the profile),
 * - the name appears more than once in the slot,
 * - it is a first name alone and the user did not choose to trust it,
 * - it is the shared Thursday session.
 * Returns null when the user is not in the slot.
 */
export function matchSlot(
  slot: ParsedSlot,
  names: ScheduleName[],
  options: MatchOptions,
): SlotMatch | null {
  const byName = new Map(
    names.map((entry) => [normalizeName(entry.name), entry]),
  );
  const rows = slot.flyers.flatMap((flyer) => {
    const entry = byName.get(normalizeName(flyer.name));
    return entry ? [{ entry, minutes: flyer.minutes }] : [];
  });

  if (rows.length === 0) return null;

  const shared = isSharedSlot(slot);
  const reason = pickReason([
    rows.some((row) => !row.entry.verified) ? 'UNVERIFIED' : null,
    rows.length > 1 ? 'DUPLICATE_NAME' : null,
    rows.some((row) => row.entry.kind === 'FIRST') && !options.trustFirstName
      ? 'FIRST_NAME'
      : null,
    shared ? 'SHARED' : null,
  ]);

  return {
    type: shared ? FlightType.SHARED : FlightType.INDIVIDUAL,
    // With several people under the same name we cannot tell whose minutes
    // are whose: the first row is proposed and the user can fix it
    minutes: rows[0].minutes,
    reason,
    matches: rows.length,
    fullName: rows.every((row) => row.entry.kind === 'FULL'),
  };
}
