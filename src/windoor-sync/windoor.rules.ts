import { FlightType } from '../entries/schemas/entry.schema';
import { ParsedSlot } from './windoor.parser';

export interface SlotMatch {
  type: FlightType;
  minutes: number;
  /** Shared slots are only proposed: the user confirms the ones they flew. */
  requiresConfirmation: boolean;
}

const THURSDAY = 4;
const SHARED_FROM = '20:30';

const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Zero-padded HH:MM strings compare correctly as text. */
const padTime = (time: string) => time.padStart(5, '0');

export const isSharedSlot = (slot: Pick<ParsedSlot, 'date' | 'time'>) =>
  new Date(`${slot.date}T12:00:00Z`).getUTCDay() === THURSDAY &&
  padTime(slot.time) >= SHARED_FROM;

/**
 * Decides whether a slot is the user's flight and what kind. `aliases` are the
 * names the user appears under (e.g. "Saray", "Saray Balbuena"), matched whole,
 * ignoring case and accents. Returns null when the user is not in the slot.
 */
export function matchSlot(
  slot: ParsedSlot,
  aliases: string[],
): SlotMatch | null {
  const wanted = new Set(aliases.map(normalize));
  const minutes = slot.flyers
    .filter((flyer) => wanted.has(normalize(flyer.name)))
    .reduce((sum, flyer) => sum + flyer.minutes, 0);

  if (minutes <= 0) return null;

  const shared = isSharedSlot(slot);
  return {
    type: shared ? FlightType.SHARED : FlightType.INDIVIDUAL,
    minutes,
    requiresConfirmation: shared,
  };
}
