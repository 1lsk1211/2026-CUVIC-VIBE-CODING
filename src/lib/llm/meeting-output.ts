import { z } from "zod";
import type {
  MeetingItem,
  MeetingLine,
  MeetingMember,
  MeetingNoteInput,
  ParsedMeeting,
} from "@/types/meeting";
import { findUnknownNumbers } from "./verify-numbers";

const outputSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  attendeeIds: z.array(z.string()),
  unmatchedNames: z.array(z.string().max(100)),
  items: z
    .array(
      z.object({
        kind: z.enum(["action_item", "decision", "proposal", "report"]),
        summary: z.string().min(1).max(500),
        memberIds: z.array(z.string()),
        lines: z.array(z.number().int()).min(1),
      }),
    )
    .max(200),
});

export type MeetingOutputResult =
  | { ok: true; meeting: ParsedMeeting }
  | { ok: false; reason: string };

/** 응답에서 JSON 객체 부분만 꺼낸다. 코드 블록으로 감싼 응답도 받아들인다. */
export function extractJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** "김민수(m1)"처럼 이름 뒤에 붙은 팀원 id를 지운다. 화면에는 의미 없는 값이다. */
function removeMemberIds(summary: string, memberIds: ReadonlySet<string>): string {
  return summary
    .replace(/\s*\(([^()]*)\)/g, (match, inner: string) =>
      memberIds.has(inner.replace(/^id:/, "").trim()) ? "" : match,
    )
    .trim();
}

/**
 * LLM 응답을 스키마로 검증하고, 팀원 id와 줄 번호가 입력에 실제로 있는지,
 * 요약의 숫자가 근거 줄에 있는지 확인한다. 하나라도 어긋나면 전체를 거부한다.
 * 근거 원문은 코드가 붙인다.
 */
export function validateMeetingOutput(
  text: string,
  members: readonly MeetingMember[],
  note: MeetingNoteInput,
  lines: readonly MeetingLine[],
): MeetingOutputResult {
  const parsed = outputSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) return { ok: false, reason: "schema" };
  const output = parsed.data;

  const memberIds = new Set(members.map((member) => member.id));
  const lineByNumber = new Map(lines.map((line) => [line.line, line]));

  const ids = [...output.attendeeIds, ...output.items.flatMap((item) => item.memberIds)];
  const unknownMember = ids.find((id) => !memberIds.has(id));
  if (unknownMember !== undefined) return { ok: false, reason: "unknown_member" };

  const unknownLine = output.items
    .flatMap((item) => item.lines)
    .find((line) => !lineByNumber.has(line));
  if (unknownLine !== undefined) return { ok: false, reason: "unknown_line" };

  // 요약의 숫자는 그 항목의 근거 줄에 있어야 한다. 계산하거나 지어낸 숫자를 막는다.
  const hasUnknownNumber = output.items.some(
    (item) =>
      findUnknownNumbers(
        item.summary,
        item.lines.map((line) => (lineByNumber.get(line) as MeetingLine).text),
      ).length > 0,
  );
  if (hasUnknownNumber) return { ok: false, reason: "unknown_number" };

  const items: MeetingItem[] = output.items.map((item) => ({
    kind: item.kind,
    summary: removeMemberIds(item.summary, memberIds),
    memberIds: [...new Set(item.memberIds)],
    evidence: [...new Set(item.lines)]
      .sort((a, b) => a - b)
      .map((line) => lineByNumber.get(line) as MeetingLine),
  }));

  return {
    ok: true,
    meeting: {
      noteId: note.id,
      title: note.title,
      date: output.date,
      attendeeIds: [...new Set(output.attendeeIds)],
      unmatchedNames: [...new Set(output.unmatchedNames.map((name) => name.trim()))].filter(
        (name) => name.length > 0,
      ),
      items,
    },
  };
}
