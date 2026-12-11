import { describe, expect, it } from "vitest";
import type { AuthorStats } from "@/types/github";
import type { TeamRow } from "./apply-team-mapping";
import { sumMemberMetrics } from "./team-totals";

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
    evidence: { commits: [], pullRequests: [], reviews: [], issues: [] },
    ...overrides,
    sourceIds: [id],
    aliases: [],
    possibleSameAs: [],
  };
}

describe("sumMemberMetrics", () => {
  it("팀원 행만 더하고 AI·BOT 행은 뺀다", () => {
    const rows = [
      row("a", { commits: 3, changedLines: 100, pullRequests: 1 }),
      row("b", { commits: 2, changedLines: 40, reviews: 4, issues: 1 }),
      row("bot", { kind: "bot", commits: 50, changedLines: 9000 }),
      row("ai", { kind: "ai", commits: 7 }),
    ];

    expect(sumMemberMetrics(rows)).toEqual([
      { key: "commits", label: "커밋", value: 5 },
      { key: "changedLines", label: "변경 라인", value: 140 },
      { key: "pullRequests", label: "PR", value: 1 },
      { key: "reviews", label: "리뷰", value: 4 },
      { key: "issues", label: "이슈", value: 1 },
    ]);
  });

  it("팀원이 없으면 모두 0이다", () => {
    expect(sumMemberMetrics([]).every((metric) => metric.value === 0)).toBe(true);
  });
});
