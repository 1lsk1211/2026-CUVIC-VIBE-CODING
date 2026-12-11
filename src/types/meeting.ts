/** 회의록의 발언자를 연결할 팀원. id는 리포트의 팀원 행 id와 같다. */
export interface MeetingMember {
  id: string;
  /** 표시 이름, GitHub 로그인, 묶인 별칭 등 회의록에 적힐 수 있는 이름 */
  names: string[];
}

export interface MeetingNoteInput {
  /** 클라이언트가 정하는 회의록 식별자 */
  id: string;
  title: string;
  text: string;
}

export type MeetingItemKind = "action_item" | "decision" | "proposal" | "report";

/** 회의록 원문의 한 줄. 번호는 1부터 시작한다. */
export interface MeetingLine {
  line: number;
  text: string;
}

export interface MeetingItem {
  kind: MeetingItemKind;
  summary: string;
  /** 이 항목과 관련된 팀원 id. 담당자를 특정할 수 없으면 비어 있다. */
  memberIds: string[];
  /** 근거가 된 원문 줄. 줄 번호는 LLM이 고르고 원문은 코드가 붙인다. */
  evidence: MeetingLine[];
}

export interface ParsedMeeting {
  noteId: string;
  title: string;
  /** 회의록에 적힌 날짜 (YYYY-MM-DD). 적혀 있지 않으면 null이다. */
  date: string | null;
  attendeeIds: string[];
  /** 회의록에 나오지만 팀원 목록과 연결하지 못한 이름 */
  unmatchedNames: string[];
  items: MeetingItem[];
}

export type MeetingParseOutcome =
  | { noteId: string; status: "ok"; meeting: ParsedMeeting }
  | { noteId: string; status: "failed"; error: string };

export interface MeetingParseResponse {
  results: MeetingParseOutcome[];
}
