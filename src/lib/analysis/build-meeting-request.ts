import { z } from "zod";
import type { MeetingMember, MeetingNoteInput, MeetingParseOutcome } from "@/types/meeting";
import type { TeamRow } from "./apply-team-mapping";

// /api/meetings/parse의 입력 한도와 같다.
export const MAX_NOTES = 10;
export const MAX_NOTE_LENGTH = 30_000;
const MAX_TITLE_LENGTH = 200;
const MAX_MEMBERS = 30;
const MAX_NAMES = 10;
const MAX_NAME_LENGTH = 100;

/** 작성자 id별로 사용자가 적은 "회의록에 적힌 이름". 쉼표로 여러 개를 적을 수 있다. */
export type MeetingNames = Record<string, string>;

/** 회의록과 연결할 사람. GitHub 기록에서 온 행과 직접 추가한 팀원을 함께 다룬다. */
export type MeetingPerson = Pick<
  TeamRow,
  "id" | "displayName" | "kind" | "sourceIds" | "aliases"
>;

/** GitHub 기록이 없어 사용자가 직접 추가한 팀원 */
export interface ManualMember {
  id: string;
  name: string;
}

export interface MeetingRequest {
  members: MeetingMember[];
  notes: MeetingNoteInput[];
}

export interface MeetingRequestBundle {
  request: MeetingRequest;
  /** 요청에 쓴 임시 id → 팀원 행 id. 브라우저에만 둔다. */
  rowIds: Record<string, string>;
  /** 앞의 회의록과 내용이 같아 뺀 회의록 제목 */
  duplicateTitles: string[];
}

const namesSchema = z.record(z.string(), z.string());

/** 저장된 문자열을 읽는다. 형식이 맞지 않으면 빈 값을 반환한다. */
export function parseMeetingNames(raw: string | null): MeetingNames {
  if (!raw) return {};
  try {
    const parsed = namesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const MANUAL_ID_PREFIX = "manual:";

const manualMembersSchema = z.array(
  z.object({ id: z.string().startsWith(MANUAL_ID_PREFIX), name: z.string().trim().min(1) }),
);

/** 저장된 직접 추가 팀원을 읽는다. 형식이 맞지 않으면 빈 목록을 반환한다. */
export function parseManualMembers(raw: string | null): ManualMember[] {
  if (!raw) return [];
  try {
    const parsed = manualMembersSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function isManualId(id: string): boolean {
  return id.startsWith(MANUAL_ID_PREFIX);
}

export function toMeetingPerson({ id, name }: ManualMember): MeetingPerson {
  return { id, displayName: name, kind: "member", sourceIds: [id], aliases: [] };
}

/**
 * 직접 추가할 팀원을 만든다. 비었거나 이미 있는 이름이면 이유를 돌려준다.
 * @param token 추가할 때마다 다른 값. id에 쓴다.
 */
export function createManualMember(
  input: string,
  people: readonly MeetingPerson[],
  names: MeetingNames,
  token: string,
): { ok: true; member: ManualMember } | { ok: false; error: string } {
  const name = input.trim();
  if (name.length === 0) return { ok: false, error: "추가할 팀원 이름을 입력해 주세요." };
  if (name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: `이름은 ${MAX_NAME_LENGTH}자까지 입력할 수 있습니다.` };
  }
  const key = name.toLowerCase();
  const exists = people.some(
    (person) =>
      person.kind === "member" &&
      toNames(person, names).some((existing) => existing.toLowerCase() === key),
  );
  return exists
    ? { ok: false, error: `"${name}"은(는) 이미 팀원 목록에 있는 이름입니다.` }
    : { ok: true, member: { id: `${MANUAL_ID_PREFIX}${token}`, name } };
}

/** 행에 묶인 작성자들의 이름을 합쳐 입력칸에 보여 줄 값을 만든다. */
export function getRowNames(names: MeetingNames, row: MeetingPerson): string {
  return row.sourceIds
    .map((id) => names[id] ?? "")
    .filter((value) => value.trim().length > 0)
    .join(", ");
}

/** 행의 이름을 바꾼다. 묶인 작성자 중 행을 대표하는 id에만 저장한다. */
export function setRowNames(names: MeetingNames, row: MeetingPerson, value: string): MeetingNames {
  const next = Object.fromEntries(
    Object.entries(names).filter(([id]) => !row.sourceIds.includes(id)),
  );
  return value.length > 0 ? { ...next, [row.id]: value } : next;
}

function toNames(row: MeetingPerson, names: MeetingNames): string[] {
  const all = [...getRowNames(names, row).split(","), row.displayName, ...row.aliases]
    .map((name) => name.trim().slice(0, MAX_NAME_LENGTH))
    .filter((name) => name.length > 0);
  return [...new Set(all)].slice(0, MAX_NAMES);
}

/**
 * 회의록 분석 요청을 만든다. 팀원 행 id에는 이메일이 들어 있을 수 있어 임시 id로 바꿔 보낸다.
 * AI·BOT 행과 내용이 빈 회의록은 제외한다. 내용이 같은 회의록은 두 번 세지 않도록 하나만 보낸다.
 */
export function buildMeetingRequest(
  rows: readonly MeetingPerson[],
  names: MeetingNames,
  notes: readonly MeetingNoteInput[],
): MeetingRequestBundle {
  const members = rows
    .filter((row) => row.kind === "member")
    .map((row, index) => ({ id: `m${index + 1}`, rowId: row.id, names: toNames(row, names) }));

  const seen = new Set<string>();
  const uniqueNotes: MeetingNoteInput[] = [];
  const duplicateTitles: string[] = [];
  notes.forEach((note, index) => {
    const key = note.text.replace(/\s+/g, " ").trim();
    if (key.length === 0) return;
    const title = (note.title.trim() || `회의록 ${index + 1}`).slice(0, MAX_TITLE_LENGTH);
    if (seen.has(key)) {
      duplicateTitles.push(title);
      return;
    }
    seen.add(key);
    uniqueNotes.push({ id: note.id, title, text: note.text });
  });

  return {
    request: {
      members: members.map((member) => ({ id: member.id, names: member.names })),
      notes: uniqueNotes,
    },
    duplicateTitles,
    rowIds: Object.fromEntries(members.map((member) => [member.id, member.rowId])),
  };
}

/** 요청을 보낼 수 없는 이유. 보낼 수 있으면 null이다. */
export function findMeetingProblem({ members, notes }: MeetingRequest): string | null {
  if (members.length === 0) return "회의록과 연결할 팀원이 없습니다.";
  if (members.length > MAX_MEMBERS) {
    return `팀원이 ${MAX_MEMBERS}명을 넘으면 회의록을 분석할 수 없습니다.`;
  }
  if (notes.length === 0) return "회의록 내용을 입력해 주세요.";
  if (notes.length > MAX_NOTES) return `회의록은 한 번에 ${MAX_NOTES}개까지 분석할 수 있습니다.`;
  const tooLong = notes.find((note) => note.text.length > MAX_NOTE_LENGTH);
  return tooLong
    ? `"${tooLong.title}"이(가) ${MAX_NOTE_LENGTH.toLocaleString("ko-KR")}자를 넘습니다. 나눠서 입력해 주세요.`
    : null;
}

/** 여러 팀원에게 똑같이 적힌 이름. 누구인지 구분할 수 없어 화면에서 알린다. */
export function findSharedNames(members: readonly MeetingMember[]): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const member of members) {
    const own = new Map(member.names.map((name) => [name.toLowerCase(), name]));
    for (const [key, name] of own) {
      const entry = counts.get(key);
      counts.set(key, { name: entry?.name ?? name, count: (entry?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()].filter((entry) => entry.count > 1).map((entry) => entry.name);
}

/** 응답의 임시 id를 팀원 행 id로 되돌린다. */
export function restoreMemberIds(
  results: readonly MeetingParseOutcome[],
  rowIds: Readonly<Record<string, string>>,
): MeetingParseOutcome[] {
  const restore = (ids: readonly string[]) => ids.flatMap((id) => rowIds[id] ?? []);
  return results.map((result) =>
    result.status === "failed"
      ? result
      : {
          ...result,
          meeting: {
            ...result.meeting,
            attendeeIds: restore(result.meeting.attendeeIds),
            items: result.meeting.items.map((item) => ({
              ...item,
              memberIds: restore(item.memberIds),
            })),
          },
        },
  );
}

/** 텍스트 파일을 읽는다. UTF-8이 아니면 윈도우 메모장 등에서 쓰는 EUC-KR(CP949)로 읽는다. */
export function decodeNoteText(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}
