export interface ParsedFlyer {
  name: string;
  minutes: number;
}

export interface ParsedSlot {
  /** Unix seconds, from the page's `data-timestamp`. Stable per slot. */
  timestamp: number;
  /** YYYY-MM-DD in the tunnel's local time (Europe/Madrid). */
  date: string;
  /** HH:MM as displayed on the page. */
  time: string;
  title: string;
  flyers: ParsedFlyer[];
}

const TIME_ZONE = 'Europe/Madrid';

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
  '&#39;': "'",
  '&nbsp;': ' ',
};

const decode = (text: string) =>
  text
    .replace(/&(?:amp|lt|gt|quot|nbsp|#0?39);/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, ' ')
    .trim();

const toLocalDate = (timestamp: number): string =>
  // en-CA formats as YYYY-MM-DD
  new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(timestamp * 1000));

/**
 * Parses the backoffice "daily" page into its time slots. Each slot is a
 * `panel panel-default` block; each flyer is a bold name followed by
 * their minutes in parentheses, e.g. `<strong><span>Saray</span></strong> (30')`.
 * The group header ("1 PRO (30')") is not followed by `(` so it never matches.
 */
export function parseDailyPage(html: string): ParsedSlot[] {
  const blocks = html
    .split(/(?=<div class="row panel panel-default")/)
    .slice(1);

  const slots: ParsedSlot[] = [];

  for (const block of blocks) {
    const timestamp = /data-timestamp="(\d+)"/.exec(block)?.[1];
    const time = /<span class="pull-left"><strong>\s*(\d{1,2}:\d{2})/.exec(
      block,
    )?.[1];
    if (!timestamp || !time) continue;

    const title =
      /<span class="text-center">(?:<img[^>]*>)?([^<]*)<\/span>/.exec(
        block,
      )?.[1] ?? '';

    const flyers: ParsedFlyer[] = [];
    const flyerPattern =
      /<strong><span class="[^"]*">([^<]+)<\/span><\/strong>\s*\((\d+)'/g;
    for (const match of block.matchAll(flyerPattern)) {
      flyers.push({ name: decode(match[1]), minutes: Number(match[2]) });
    }

    slots.push({
      timestamp: Number(timestamp),
      date: toLocalDate(Number(timestamp)),
      time,
      title: decode(title),
      flyers,
    });
  }

  return slots;
}
