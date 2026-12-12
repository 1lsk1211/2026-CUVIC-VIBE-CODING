import { describe, expect, it } from "vitest";
import type { MemberSummaryInput, TeamSummaryInput } from "@/types/summary";
import {
  buildMemberSummaryPrompt,
  buildTeamSummaryPrompt,
  memberAllowedNumbers,
  teamAllowedNumbers,
} from "./summary-prompt";
import { findUnknownNumbers } from "./verify-numbers";

const member: MemberSummaryInput = {
  memberId: "kim",
  displayName: "김민수",
  metrics: [
    { label: "커밋", value: 12 },
    { label: "변경 라인", value: 340 },
  ],
  shares: [{ label: "코드", value: 45 }],
  evidence: [{ localId: "C1", title: "fix: 오류 3건 수정", date: "2026-03-05" }],
};

const team: TeamSummaryInput = {
  memberCount: 4,
  totals: [{ label: "커밋", value: 30 }],
  evidence: [{ localId: "C1", title: "fix: 오류 3건 수정", date: "2026-03-05" }],
};

const scopes = [{ label: "커밋", collected: 500, total: 812 }];

describe("buildMemberSummaryPrompt", () => {
  it("수치, 비중, 분석 범위, 근거 목록을 담는다", () => {
    const prompt = buildMemberSummaryPrompt(member, scopes);

    expect(prompt).toContain("- 커밋: 12\n- 변경 라인: 340");
    expect(prompt).toContain("- 코드: 45%");
    expect(prompt).toContain("커밋 전체 812개 중 최근 500개");
    expect(prompt).toContain("C1 | 2026-03-05 | fix: 오류 3건 수정");
  });

  it("비중이 1% 이상인 영역이 없으면 그렇게 적는다", () => {
    expect(buildMemberSummaryPrompt({ ...member, shares: [] }, [])).toContain(
      "1% 이상인 영역 없음",
    );
  });
});

describe("회의 근거", () => {
  it("회의 항목이 있을 때만 별도 목록으로 앞에 두고 회의 블록을 요청한다", () => {
    const evidence = [
      ...member.evidence,
      { localId: "M1", title: "회의 할 일: 설문 정리", date: null },
    ];
    for (const prompt of [
      buildMemberSummaryPrompt({ ...member, evidence }, []),
      buildTeamSummaryPrompt({ ...team, evidence }, []),
    ]) {
      expect(prompt).toContain("회의록 근거 목록 (근거 ID | 날짜 | 내용):\nM1 | 날짜 없음");
      expect(prompt.indexOf("M1 |")).toBeLessThan(prompt.indexOf("C1 |"));
      expect(prompt).toContain("첫 번째 블록은 회의록 근거");
    }
    expect(buildMemberSummaryPrompt(member, [])).not.toContain("회의록 근거");
  });
});

describe("buildTeamSummaryPrompt", () => {
  it("팀원 수와 합계를 담고, 범위가 잘리지 않았으면 전체라고 적는다", () => {
    const prompt = buildTeamSummaryPrompt(team, []);

    expect(prompt).toContain("팀원 수: 4");
    expect(prompt).toContain("- 커밋: 30");
    expect(prompt).toContain("수집한 기록 전체");
  });
});

describe("허용 숫자", () => {
  it("팀원 요약은 그 팀원의 수치·근거·범위 숫자만 허용한다", () => {
    const allowed = memberAllowedNumbers(member, scopes);

    expect(findUnknownNumbers("커밋 12개, 340라인, 45%, 오류 3건, 812개 중 500개", allowed)).toEqual(
      [],
    );
    // 팀 합계는 팀원 요약에 쓸 수 없다.
    expect(findUnknownNumbers("팀 커밋 30개", allowed)).toEqual([30]);
  });

  it("팀 요약은 개인 수치를 허용하지 않는다", () => {
    const allowed = teamAllowedNumbers(team, scopes);

    expect(findUnknownNumbers("팀원 4명이 커밋 30개", allowed)).toEqual([]);
    expect(findUnknownNumbers("커밋 12개", allowed)).toEqual([12]);
  });
});
