import { EntryCoverage } from '../../payments/coverage';
import { EntryDocument } from '../schemas/entry.schema';
import { EntryResponseDto } from '../dto/entry-response.dto';

export function mapEntryToResponse(
  entry: EntryDocument,
  coverage?: EntryCoverage,
): EntryResponseDto {
  return {
    id: entry._id.toString(),
    type: entry.type,
    date: entry.date,
    minutes: entry.minutes,
    note: entry.note,
    price: entry.price,
    ...(coverage && { coverage }),
  };
}
