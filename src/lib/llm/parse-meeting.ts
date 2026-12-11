import { mapWithConcurrency } from "@/lib/github/fetch-commit-details";
import type {
  MeetingMember,
  MeetingNoteInput,
  MeetingParseOutcome,
} from "@/types/meeting";
import { callWithValidation } from "./call-with-validation";
import type { LlmCall } from "./client";
import { MEETING_SYSTEM_PROMPT, buildMeetingUserPrompt, splitLines } from "./meeting-prompt";
import { validateMeetingOutput } from "./meeting-output";

const MAX_OUTPUT_TOKENS = 8_000;
const NOTE_CONCURRENCY = 2;

/** 회의록 하나를 정리한다. 응답이 검증을 통과하지 못하면 1회 다시 요청한다. */
export async function parseMeetingNote(
  call: LlmCall,
  members: readonly MeetingMember[],
  note: MeetingNoteInput,
): Promise<MeetingParseOutcome> {
  const lines = splitLines(note.text);
  if (lines.length === 0) {
    return { noteId: note.id, status: "failed", error: "회의록 내용이 비어 있습니다." };
  }

  const result = await callWithValidation(
    call,
    {
      system: MEETING_SYSTEM_PROMPT,
      user: buildMeetingUserPrompt(members, note, lines),
      maxTokens: MAX_OUTPUT_TOKENS,
    },
    (text) => {
      const validation = validateMeetingOutput(text, members, note, lines);
      return validation.ok ? { ok: true, value: validation.meeting } : validation;
    },
    "meeting",
  );

  return result.ok
    ? { noteId: note.id, status: "ok", meeting: result.value }
    : { noteId: note.id, status: "failed", error: result.error };
}

/** 여러 회의록을 동시 실행 수를 제한해 정리한다. 결과 순서는 입력 순서와 같다. */
export function parseMeetingNotes(
  call: LlmCall,
  members: readonly MeetingMember[],
  notes: readonly MeetingNoteInput[],
): Promise<MeetingParseOutcome[]> {
  return mapWithConcurrency(notes, NOTE_CONCURRENCY, (note) =>
    parseMeetingNote(call, members, note),
  );
}
