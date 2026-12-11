/** 코드가 계산한 활동 사실 한 줄. 숫자는 모두 text 안에 들어 있다 (CLAUDE.md 규칙 2). */
export interface RetroFact {
  /** 대상 안에서 유일한 ID. 팀은 T1, T2 …, 팀원은 F1, F2 … */
  id: string;
  text: string;
}

export interface MemberRetroInput {
  memberId: string;
  displayName: string;
  /** 이 팀원을 가리킬 수 있는 이름들. 다른 팀원 질문에 들어가면 거부하는 데 쓴다. */
  names: string[];
  facts: RetroFact[];
}

export interface RetroRequest {
  team: { facts: RetroFact[] };
  members: MemberRetroInput[];
}

export interface RetroQuestion {
  text: string;
  /** 질문의 바탕이 된 사실 ID. 화면에서 사실 문장을 코드로 붙인다. */
  factIds: string[];
}

export type RetroOutcome =
  | { targetId: string; status: "ok"; questions: RetroQuestion[] }
  | { targetId: string; status: "failed"; error: string };

export interface RetroResponse {
  team: RetroOutcome;
  members: RetroOutcome[];
}
