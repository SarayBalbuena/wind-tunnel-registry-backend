import { PendingSlotResponseDto } from '../dto/pending-slot-response.dto';
import { SyncedSlotDocument } from '../schemas/synced-slot.schema';

export function mapSlotToResponse(
  slot: SyncedSlotDocument,
): PendingSlotResponseDto {
  return {
    id: slot._id.toString(),
    date: slot.date,
    time: slot.time,
    minutes: slot.minutes,
    type: slot.type,
    note: slot.note,
    reason: slot.reason,
  };
}
