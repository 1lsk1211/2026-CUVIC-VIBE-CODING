import type { EvidenceCatalog } from "@/types/github";
import type {
  MemberSummaryInput,
  SummaryEvidenceInput,
  SummaryMetric,
  SummaryRequest,
} from "@/types/summary";
import type { TruncatedScope } from "./analysis-scope";
import type { TeamRow } from "./apply-team-mapping";
import { isManualId } from "./build-meeting-request";
import { maskNames } from "./mask-names";
import type { EvidenceKind } from "./score-axes";
import {
  type ChartMember,
  collectMeetingActivity,
  getParsedMeetings,
  MEETING_KIND_LABELS,
  MEETING_METRICS,
  type MeetingAnalysis,
  type MeetingItemRef,
} from "./score-meetings";
import { sumMemberMetrics } from "./team-totals";

/** localId가 가리키는 실제 근거. GitHub 근거는 URL을, 회의 근거는 원문 줄을 코드가 붙인다. */
export type SummaryEvidenceRef =
  | { kind: EvidenceKind; id: string | number }
  | { kind: "meetings"; entry: MeetingItemRef };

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

export const MEMBER_MEETING_LIMIT = 15;
export const TEAM_MEETING_LIMIT = 20;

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
const MEETING_TITLE_MAX_LENGTH = 200;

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
function newestFirst<T extends { date: string | null }>(items: readonly T[]): T[] {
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

/** 요약 입력에는 key 없이 라벨과 값만 넣는다. */
function toSummaryMetrics(rows: readonly TeamRow[]): SummaryMetric[] {
  return sumMemberMetrics(rows).map(({ label, value }) => ({ label, value }));
}

/**
 * 요약 요청을 만든다. 수치는 모두 이미 집계된 값을 옮기기만 한다 (CLAUDE.md 규칙 2).
 * AI·BOT 행과 근거가 하나도 없는 팀원은 요약 대상에서 뺀다.
 * 회의록 분석 결과가 있으면 회의 항목도 근거로 넣고, 직접 추가한 팀원도 요약 대상에 포함한다.
 * 결정은 팀 전체의 것이라 팀 요약에만 넣는다.
 */
export function buildSummaryInput(
  rows: readonly TeamRow[],
  scores: readonly ChartMember[],
  catalog: EvidenceCatalog,
  scopes: readonly TruncatedScope[],
  meeting: MeetingAnalysis | null = null,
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

  const meetingIds = new Map<MeetingItemRef["item"], string>();

  function toMeetingInput(
    entry: MeetingItemRef,
    hiddenNames: readonly string[],
    replacement: string,
  ): SummaryEvidenceInput {
    let localId = meetingIds.get(entry.item);
    if (!localId) {
      localId = `M${meetingIds.size + 1}`;
      meetingIds.set(entry.item, localId);
      refs[localId] = { kind: "meetings", entry };
    }
    const summary = maskNames(entry.item.summary, hiddenNames, replacement);
    return {
      localId,
      title: `회의 ${MEETING_KIND_LABELS[entry.item.kind]}: ${summary}`.slice(
        0,
        MEETING_TITLE_MAX_LENGTH,
      ),
      date: entry.date,
    };
  }

  const activity = meeting && collectMeetingActivity(meeting);
  const memberRows = rows.filter((row) => row.kind === "member");
  const sharesById = new Map(scores.map((member) => [member.id, member.axes]));
  const allCandidates: Candidate[] = [];
  const members: MemberSummaryInput[] = [];

  const manualMembers = (meeting?.people ?? []).filter((person) => isManualId(person.id));
  const people = [
    ...memberRows.map((row) => ({ id: row.id, displayName: row.displayName, row })),
    ...manualMembers.map(({ id, displayName }) => ({ id, displayName, row: null })),
  ];

  for (const { id, displayName, row } of people) {
    const candidates = row ? KINDS.flatMap((kind) => toCandidates(row, kind, catalog)) : [];
    allCandidates.push(...candidates);
    const record = activity?.get(id);
    const meetingItems = newestFirst([
      ...(record?.actionItems ?? []),
      ...(record?.shared ?? []),
    ]).slice(0, MEMBER_MEETING_LIMIT);
    if (candidates.length === 0 && meetingItems.length === 0) continue;

    members.push({
      memberId: id,
      displayName,
      metrics: [
        ...(row ? toSummaryMetrics([row]) : []),
        ...(record
          ? MEETING_METRICS.map(({ key, label }) => ({ label, value: record[key].length }))
          : []),
      ],
      // 0%는 "1% 미만"과 구분되지 않아 넣지 않는다.
      shares: (sharesById.get(id) ?? [])
        .filter((axis) => axis.share > 0)
        .map((axis) => ({ label: axis.label, value: axis.share })),
      evidence: [
        ...pickRecent(candidates, MEMBER_EVIDENCE_LIMITS).map(toInput),
        // GitHub 이름과 회의록 이름이 다르면 다른 사람처럼 읽히므로 본인 이름을 바꿔 보낸다.
        ...meetingItems.map((entry) => toMeetingInput(entry, meeting?.names[id] ?? [], "이 팀원")),
      ],
    });
  }

  // 팀 요약에는 이름을 쓰지 않으므로 회의 항목의 이름을 가려서 보낸다.
  const parsedMeetings = meeting ? getParsedMeetings(meeting) : [];
  const hiddenNames = [
    ...Object.values(meeting?.names ?? {}).flat(),
    ...parsedMeetings.flatMap((item) => item.unmatchedNames),
  ];
  const teamMeetingItems = newestFirst(
    parsedMeetings.flatMap(({ noteId, title, date, items }) =>
      items
        .filter((item) => item.kind === "decision" || item.memberIds.length > 0)
        .map((item) => ({ noteId, title, date, item })),
    ),
  ).slice(0, TEAM_MEETING_LIMIT);

  return {
    request: {
      team: {
        memberCount: people.length,
        totals: toSummaryMetrics(memberRows),
        evidence: [
          ...pickRecent(allCandidates, TEAM_EVIDENCE_LIMITS).map(toInput),
          ...teamMeetingItems.map((entry) => toMeetingInput(entry, hiddenNames, "팀원")),
        ],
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
