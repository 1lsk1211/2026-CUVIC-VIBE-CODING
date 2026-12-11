import { describe, expect, it } from "vitest";
import type { EvidenceCatalog } from "@/types/github";
import { linkSummaryEvidence } from "./link-summary-evidence";

const repo = { owner: "o", name: "r" };

const catalog: EvidenceCatalog = {
  commits: { abcdef1234: { title: "로그인 화면", date: "2026-03-01T00:00:00Z" } },
  pullRequests: { 7: { title: "로그인 기능", date: "2026-03-02T00:00:00Z" } },
  reviews: { "555": { pullNumber: 7, state: "APPROVED", date: null } },
  issues: { 3: { title: "디자인 시안", date: "2026-03-03T00:00:00Z" } },
};

const refs = {
  C1: { kind: "commits" as const, id: "abcdef1234" },
  P1: { kind: "pullRequests" as const, id: 7 },
  R1: { kind: "reviews" as const, id: "555" },
  I1: { kind: "issues" as const, id: 3 },
};

describe("linkSummaryEvidence", () => {
  it("localId를 근거 패널과 같은 표기의 링크로 바꾸고 순서를 유지한다", () => {
    expect(linkSummaryEvidence(["I1", "C1", "R1", "P1"], refs, catalog, repo)).toEqual([
      {
        localId: "I1",
        kind: "issues",
        url: "https://github.com/o/r/issues/3",
        label: "이슈 #3",
        title: "디자인 시안",
      },
      {
        localId: "C1",
        kind: "commits",
        url: "https://github.com/o/r/commit/abcdef1234",
        label: "커밋 abcdef1",
        title: "로그인 화면",
      },
      {
        localId: "R1",
        kind: "reviews",
        url: "https://github.com/o/r/pull/7#pullrequestreview-555",
        label: "리뷰 · PR #7",
        title: "로그인 기능",
      },
      {
        localId: "P1",
        kind: "pullRequests",
        url: "https://github.com/o/r/pull/7",
        label: "PR #7",
        title: "로그인 기능",
      },
    ]);
  });

  it("대응표에 없는 localId는 건너뛴다", () => {
    expect(linkSummaryEvidence(["C9", "P1"], refs, catalog, repo).map((link) => link.localId)).toEqual(
      ["P1"],
    );
  });
});
