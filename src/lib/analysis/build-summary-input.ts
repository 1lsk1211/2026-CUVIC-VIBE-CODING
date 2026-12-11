import type { EvidenceCatalog } from "@/types/github";
import type {
  MemberSummaryInput,
  SummaryEvidenceInput,
  SummaryMetric,
  SummaryRequest,
} from "@/types/summary";
import type { TruncatedScope } from "./analysis-scope";
import type { TeamRow } from "./apply-team-mapping";
import type { EvidenceKind, MemberScores, ScoreMetricKey } from "./score-axes";

/** localId가 가리키는 실제 근거. URL은 이 값으로 코드가 만든다. */
export interface SummaryEvidenceRef {
  kind: EvidenceKind;
  id: string | number;
}

export interface SummaryInputBundle {
  request: SummaryRequest;
  /** localId → 실제 근거. 서버로 보내지 않고 브라우저에 둔다. */
  refs: Record<string, SummaryEvidenceRef>;
}

/** 팀원 한 명당 LLM에 보여 줄 최근 근거 수 */
export const MEMBER_EVIDENCE_LIMITS: Record<EvidenceKind, number> = {
  commits: 30,
  pullRequests: 15,
  reviews: 15,
  issues: 15,
};

/** 팀 요약에 보여 줄 최근 근거 수. 리뷰 제목은 PR 제목과 겹쳐 넣지 않는다. */
export const TEAM_EVIDENCE_LIMITS: Record<EvidenceKind, number> = {
  commits: 40,
  pullRequests: 20,
  reviews: 0,
  issues: 20,
};

const KINDS: readonly EvidenceKind[] = ["commits", "pullRequests", "reviews", "issues"];
const PREFIX: Record<EvidenceKind, string> = {
  commits: "C",
  pullRequests: "P",
  reviews: "R",
  issues: "I",
};
const KIND_LABELS: Record<TruncatedScope["kind"], string> = {
  commits: "커밋",
  pullRequests: "PR",
  issues: "이슈",
};
const TITLE_MAX_LENGTH = 120;

interface Candidate {
  kind: EvidenceKind;
  id: string | number;
  title: string;
  date: string | null;
}

function toCandidates(row: TeamRow, kind: EvidenceKind, catalog: EvidenceCatalog): Candidate[] {
  switch (kind) {
    case "commits":
      return row.evidence.commits.map((id) => ({ kind, id, ...catalog.commits[id] }));
    case "pullRequests":
      return row.evidence.pullRequests.map((id) => ({ kind, id, ...catalog.pullRequests[id] }));
    case "issues":
      return row.evidence.issues.map((id) => ({ kind, id, ...catalog.issues[id] }));
    case "reviews":
      return row.evidence.reviews.map((id) => {
        const review = catalog.reviews[id];
        const pullTitle = catalog.pullRequests[review.pullNumber]?.title ?? "PR";
        return { kind, id, title: `리뷰: ${pullTitle}`, date: review.date };
      });
  }
}

/** 최신순으로 정렬하고 날짜가 없는 항목은 뒤로 보낸다. */
function newestFirst(items: Candidate[]): Candidate[] {
  return [...items].sort((a, b) => {
    if (a.date === b.date) return 0;
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return Date.parse(b.date) - Date.parse(a.date);
  });
}

function pickRecent(
  candidates: readonly Candidate[],
  limits: Record<EvidenceKind, number>,
): Candidate[] {
  return KINDS.flatMap((kind) =>
    newestFirst(candidates.filter((item) => item.kind === kind)).slice(0, limits[kind]),
  );
}

const METRICS: readonly { key: ScoreMetricKey; label: string }[] = [
  { key: "commits", label: "커밋" },
  { key: "changedLines", label: "변경 라인" },
  { key: "pullRequests", label: "PR" },
  { key: "reviews", label: "리뷰" },
  { key: "issues", label: "이슈" },
];

function sumMetrics(rows: readonly TeamRow[]): SummaryMetric[] {
  return METRICS.map(({ key, label }) => ({
    label,
    value: rows.reduce((sum, row) => sum + row[key], 0),
  }));
}

/**
 * 요약 요청을 만든다. 수치는 모두 이미 집계된 값을 옮기기만 한다 (CLAUDE.md 규칙 2).
 * AI·BOT 행과 근거가 하나도 없는 팀원은 요약 대상에서 뺀다.
 */
export function buildSummaryInput(
  rows: readonly TeamRow[],
  scores: readonly MemberScores[],
  catalog: EvidenceCatalog,
  scopes: readonly TruncatedScope[],
): SummaryInputBundle {
  const refs: Record<string, SummaryEvidenceRef> = {};
  const localIdByKey = new Map<string, string>();
  const counters: Record<EvidenceKind, number> = {
    commits: 0,
    pullRequests: 0,
    reviews: 0,
    issues: 0,
  };

  function toInput(item: Candidate): SummaryEvidenceInput {
    const key = `${item.kind}:${item.id}`;
    let localId = localIdByKey.get(key);
    if (!localId) {
      counters[item.kind] += 1;
      localId = `${PREFIX[item.kind]}${counters[item.kind]}`;
      localIdByKey.set(key, localId);
      refs[localId] = { kind: item.kind, id: item.id };
    }
    return {
      localId,
      title: item.title.split("\n")[0].trim().slice(0, TITLE_MAX_LENGTH),
      date: item.date?.slice(0, 10) ?? null,
    };
  }

  const memberRows = rows.filter((row) => row.kind === "member");
  const sharesById = new Map(scores.map((member) => [member.id, member.axes]));
  const allCandidates: Candidate[] = [];
  const members: MemberSummaryInput[] = [];

  for (const row of memberRows) {
    const candidates = KINDS.flatMap((kind) => toCandidates(row, kind, catalog));
    allCandidates.push(...candidates);
    if (candidates.length === 0) continue;

    members.push({
      memberId: row.id,
      displayName: row.displayName,
      metrics: sumMetrics([row]),
      // 0%는 "1% 미만"과 구분되지 않아 넣지 않는다.
      shares: (sharesById.get(row.id) ?? [])
        .filter((axis) => axis.share > 0)
        .map((axis) => ({ label: axis.label, value: axis.share })),
      evidence: pickRecent(candidates, MEMBER_EVIDENCE_LIMITS).map(toInput),
    });
  }

  return {
    request: {
      team: {
        memberCount: memberRows.length,
        totals: sumMetrics(memberRows),
        evidence: pickRecent(allCandidates, TEAM_EVIDENCE_LIMITS).map(toInput),
      },
      members,
      scopes: scopes.map((scope) => ({
        label: KIND_LABELS[scope.kind],
        collected: scope.collected,
        total: scope.total,
      })),
    },
    refs,
  };
}
