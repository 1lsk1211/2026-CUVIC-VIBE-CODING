import { describe, expect, it } from "vitest";
import type { AuthorStats, EvidenceCatalog } from "@/types/github";
import type { TeamRow } from "./apply-team-mapping";
import { buildSummaryInput, MEMBER_EVIDENCE_LIMITS } from "./build-summary-input";
import { scoreTeamRows } from "./score-axes";

const EMPTY_EVIDENCE = { commits: [], pullRequests: [], reviews: [], issues: [] };

function row(id: string, overrides: Partial<AuthorStats> = {}): TeamRow {
  return {
    id,
    displayName: id,
    isLinked: true,
    kind: "member",
    commits: 0,
    additions: 0,
    deletions: 0,
    changedLines: 0,
    pullRequests: 0,
    reviews: 0,
    issues: 0,
    evidence: EMPTY_EVIDENCE,
    ...overrides,
    sourceIds: [id],
    aliases: [],
    possibleSameAs: [],
  };
}

const catalog: EvidenceCatalog = {
  commits: {
    old: { title: "feat: 로그인 화면\n\n본문", date: "2026-03-01T09:00:00Z" },
    new: { title: "fix: 로그인 오류", date: "2026-03-05T09:00:00Z" },
    bot: { title: "chore: 의존성 갱신", date: "2026-03-06T09:00:00Z" },
  },
  pullRequests: { 7: { title: "로그인 기능", date: "2026-03-04T09:00:00Z" } },
  reviews: { r1: { pullNumber: 7, state: "APPROVED", date: null } },
  issues: { 3: { title: "디자인 시안", date: "2026-02-28T09:00:00Z" } },
};

const kim = row("kim", {
  displayName: "김민수",
  commits: 2,
  changedLines: 120,
  pullRequests: 1,
  evidence: { ...EMPTY_EVIDENCE, commits: ["old", "new"], pullRequests: [7] },
});
const lee = row("lee", {
  displayName: "이서연",
  reviews: 1,
  issues: 1,
  evidence: { ...EMPTY_EVIDENCE, reviews: ["r1"], issues: [3] },
});
const bot = row("dependabot", {
  kind: "bot",
  commits: 1,
  evidence: { ...EMPTY_EVIDENCE, commits: ["bot"] },
});
const idle = row("idle");

function build(rows: TeamRow[], scopes = []) {
  return buildSummaryInput(rows, scoreTeamRows(rows), catalog, scopes);
}

describe("buildSummaryInput", () => {
  it("팀원 수치와 비중을 그대로 옮기고, 최신 근거부터 localId를 붙인다", () => {
    const { request } = build([kim, lee]);
    const member = request.members[0];

    expect(member.memberId).toBe("kim");
    expect(member.metrics).toEqual([
      { label: "커밋", value: 2 },
      { label: "변경 라인", value: 120 },
      { label: "PR", value: 1 },
      { label: "리뷰", value: 0 },
      { label: "이슈", value: 0 },
    ]);
    expect(member.shares).toEqual([{ label: "코드", value: 100 }]);
    expect(member.evidence).toEqual([
      { localId: "C1", title: "fix: 로그인 오류", date: "2026-03-05" },
      { localId: "C2", title: "feat: 로그인 화면", date: "2026-03-01" },
      { localId: "P1", title: "로그인 기능", date: "2026-03-04" },
    ]);
  });

  it("리뷰는 PR 제목으로 표시하고, localId로 실제 근거를 찾을 수 있다", () => {
    const { request, refs } = build([kim, lee]);

    expect(request.members[1].evidence).toContainEqual({
      localId: "R1",
      title: "리뷰: 로그인 기능",
      date: null,
    });
    expect(refs.C1).toEqual({ kind: "commits", id: "new" });
    expect(refs.P1).toEqual({ kind: "pullRequests", id: 7 });
    expect(refs.R1).toEqual({ kind: "reviews", id: "r1" });
  });

  it("팀 합계는 팀원만 더하고, 팀 근거는 팀원 근거와 같은 localId를 쓴다", () => {
    const { request } = build([kim, lee, bot]);

    expect(request.team.memberCount).toBe(2);
    expect(request.team.totals).toContainEqual({ label: "커밋", value: 2 });
    expect(request.team.evidence.map((item) => item.localId)).toEqual(["C1", "C2", "P1", "I1"]);
  });

  it("AI·BOT과 근거가 없는 팀원은 요약 대상에서 뺀다", () => {
    const { request } = build([kim, bot, idle]);

    expect(request.members.map((member) => member.memberId)).toEqual(["kim"]);
    // 근거가 없는 팀원도 팀원 수에는 들어간다.
    expect(request.team.memberCount).toBe(2);
  });

  it("팀원당 근거 수를 제한한다", () => {
    const ids = Array.from({ length: MEMBER_EVIDENCE_LIMITS.commits + 5 }, (_, i) => `c${i}`);
    const many = row("many", { commits: ids.length, evidence: { ...EMPTY_EVIDENCE, commits: ids } });
    const bigCatalog = {
      ...catalog,
      commits: Object.fromEntries(ids.map((id) => [id, { title: id, date: "2026-03-01" }])),
    };
    const { request } = buildSummaryInput([many], scoreTeamRows([many]), bigCatalog, []);

    expect(request.members[0].evidence).toHaveLength(MEMBER_EVIDENCE_LIMITS.commits);
  });

  it("분석 한도로 잘린 범위를 함께 담는다", () => {
    const { request } = buildSummaryInput([kim], scoreTeamRows([kim]), catalog, [
      { kind: "commits", collected: 500, total: 812 },
    ]);
    expect(request.scopes).toEqual([{ label: "커밋", collected: 500, total: 812 }]);
  });
});
