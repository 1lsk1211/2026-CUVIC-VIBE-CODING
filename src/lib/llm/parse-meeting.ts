import type {
  MeetingMember,
  MeetingNoteInput,
  MeetingParseOutcome,
} from "@/types/meeting";
import type { LlmCall } from "./client";
import { LlmError, toLlmError } from "./errors";
import { MEETING_SYSTEM_PROMPT, buildMeetingUserPrompt, splitLines } from "./meeting-prompt";
import { validateMeetingOutput } from "./meeting-output";

const MAX_OUTPUT_TOKENS = 8_000;
/** 형식 오류일 때 다시 요청하는 횟수 */
const MAX_FORMAT_RETRIES = 1;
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

  const request = {
    system: MEETING_SYSTEM_PROMPT,
    user: buildMeetingUserPrompt(members, note, lines),
    maxTokens: MAX_OUTPUT_TOKENS,
  };

  try {
    for (let attempt = 0; attempt <= MAX_FORMAT_RETRIES; attempt++) {
      const text = await call(request);
      const result = validateMeetingOutput(text, members, note, lines);
      if (result.ok) return { noteId: note.id, status: "ok", meeting: result.meeting };
      // 응답 원문에는 회의록 내용이 들어 있어 사유만 기록한다.
      console.warn(`[meeting] 응답 검증 실패 (${result.reason}), 시도 ${attempt + 1}`);
    }
    throw new LlmError("invalid_output");
  } catch (error) {
    const llmError = toLlmError(error);
    // 설정·인증·한도 오류는 다른 회의록도 똑같이 실패하므로 전체를 중단한다.
    if (["config", "auth", "rate_limited"].includes(llmError.kind)) throw llmError;
    return { noteId: note.id, status: "failed", error: llmError.message };
  }
}

/** 여러 회의록을 동시 실행 수를 제한해 정리한다. 결과 순서는 입력 순서와 같다. */
export async function parseMeetingNotes(
  call: LlmCall,
  members: readonly MeetingMember[],
  notes: readonly MeetingNoteInput[],
): Promise<MeetingParseOutcome[]> {
  const results: MeetingParseOutcome[] = new Array(notes.length);
  let next = 0;

  async function worker() {
    while (next < notes.length) {
      const index = next++;
      results[index] = await parseMeetingNote(call, members, notes[index]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(NOTE_CONCURRENCY, notes.length) }, worker),
  );
  return results;
}
