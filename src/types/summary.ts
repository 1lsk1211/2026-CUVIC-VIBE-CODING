/** LLM에 보여 줄 근거 항목. localId만 주고 sha·URL은 주지 않는다 (CLAUDE.md 규칙 4). */
export interface SummaryEvidenceInput {
  /** 요청 안에서 유일한 ID. 예: C1(커밋), P1(PR), R1(리뷰), I1(이슈), M1(회의 항목) */
  localId: string;
  title: string;
  /** YYYY-MM-DD. 날짜를 모르면 null이다. */
  date: string | null;
}

/** 코드가 집계한 수치 하나. 반올림까지 마친 값이다. */
export interface SummaryMetric {
  label: string;
  value: number;
}

/** 분석 한도로 일부만 포함된 항목 */
export interface SummaryScope {
  label: string;
  collected: number;
  total: number;
}

export interface MemberSummaryInput {
  memberId: string;
  displayName: string;
  metrics: SummaryMetric[];
  /** 축별 팀 내 비중(%) */
  shares: SummaryMetric[];
  evidence: SummaryEvidenceInput[];
}

export interface TeamSummaryInput {
  memberCount: number;
  /** 팀원 수치의 합계 */
  totals: SummaryMetric[];
  evidence: SummaryEvidenceInput[];
}

export interface SummaryRequest {
  team: TeamSummaryInput;
  members: MemberSummaryInput[];
  scopes: SummaryScope[];
}

/** 주제 하나로 묶은 작업 단락 */
export interface SummaryBlock {
  /** 짧은 주제 제목. 예: LLM 연동, 리포트 화면 */
  topic: string;
  /** 1~2문장 단락 */
  text: string;
  /** 근거 localId. URL은 클라이언트가 코드로 붙인다. */
  evidence: string[];
}

export type SummaryOutcome =
  | { targetId: string; status: "ok"; blocks: SummaryBlock[] }
  | { targetId: string; status: "failed"; error: string };

export interface SummaryResponse {
  team: SummaryOutcome;
  members: SummaryOutcome[];
}

/** 팀 요약의 targetId */
export const TEAM_TARGET_ID = "team";
