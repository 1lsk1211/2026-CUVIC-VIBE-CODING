import type { EvidenceCatalog } from "@/types/github";
import type { MemberRetroInput, RetroFact, RetroRequest } from "@/types/retro";
import type { TruncatedScope } from "./analysis-scope";
import type { TeamRow } from "./apply-team-mapping";
import { isManualId } from "./build-meeting-request";
import { maskNames } from "./mask-names";
import {
  type ChartMember,
  collectMeetingActivity,
  getParsedMeetings,
  type MeetingActivity,
  type MeetingAnalysis,
  type MeetingItemRef,
} from "./score-meetings";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** 마감 직전 집중도를 볼 기간 */
export const FINAL_WINDOW_DAYS = 7;
const WORK_TITLE_LIMIT = 5;
const WORK_TITLE_LENGTH = 60;
/** /api/retro가 받는 팀원당 이름 수 */
const MAX_NAMES = 20;
const DECISION_LIMIT = 3;
/** 이름을 가릴 때 쓰는 말 */
const TEAM_MASK = "팀원";
const OTHER_MASK = "다른 팀원";
const SELF_MASK = "본인";
const OUTSIDER_MASK = "다른 사람";

const SCOPE_LABELS: Record<TruncatedScope["kind"], string> = {
  commits: "커밋",
  pullRequests: "PR",
  issues: "이슈",
};

/** ISO 날짜를 UTC 자정 기준 시각으로 바꾼다. */
function toDay(iso: string): number {
  return Date.parse(iso.slice(0, 10));
}

function formatDay(day: number): string {
  return new Date(day).toISOString().slice(0, 10);
}

function percent(part: number, total: number): number {
  return Math.round((part / total) * 100);
}

function commitDays(row: TeamRow, catalog: EvidenceCatalog): number[] {
  return row.evidence.commits.flatMap((sha) => {
    const date = catalog.commits[sha]?.date;
    return date ? [toDay(date)] : [];
  });
}

interface Timeline {
  first: number;
  last: number;
  /** 첫 커밋 주부터 마지막 커밋 주까지의 주 수 */
  weeks: number;
  /** 마지막 7일이 시작되는 날 */
  finalStart: number;
}

function toTimeline(days: readonly number[]): Timeline | null {
  if (days.length === 0) return null;
  const first = Math.min(...days);
  const last = Math.max(...days);
  return {
    first,
    last,
    weeks: Math.floor((last - first) / WEEK_MS) + 1,
    finalStart: last - (FINAL_WINDOW_DAYS - 1) * DAY_MS,
  };
}

function weekIndexes(days: readonly number[], timeline: Timeline): Set<number> {
  return new Set(days.map((day) => Math.floor((day - timeline.first) / WEEK_MS)));
}

function numbered(prefix: string, texts: readonly string[]): RetroFact[] {
  return texts.map((text, index) => ({ id: `${prefix}${index + 1}`, text }));
}

/** 회의 항목 요약을 짧게 줄여 나열한다. */
function quoteItems(
  entries: readonly Pick<MeetingItemRef, "item">[],
  limit: number,
  mask: (text: string) => string,
): string {
  return entries
    .slice(0, limit)
    .map(({ item }) => `"${mask(item.summary).slice(0, WORK_TITLE_LENGTH)}"`)
    .join(", ");
}

function teamMeetingFacts(meeting: MeetingAnalysis): string[] {
  const meetings = getParsedMeetings(meeting);
  const items = meetings.flatMap((parsed) => parsed.items);
  const count = (...kinds: string[]) => items.filter((item) => kinds.includes(item.kind)).length;
  const facts = [
    `분석한 회의록 ${meetings.length}개에서 추출한 항목: 결정 ${count("decision")}개, 할 일 ${count("action_item")}개, 제안·공유 ${count("proposal", "report")}개`,
  ];

  const decisions = [...meetings]
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .flatMap((parsed) => parsed.items)
    .filter((item) => item.kind === "decision")
    .map((item) => ({ item }));
  if (decisions.length > 0) {
    const names = Object.values(meeting.names).flat();
    const outsiders = meetings.flatMap((parsed) => parsed.unmatchedNames);
    const mask = (text: string) =>
      maskNames(maskNames(text, names, TEAM_MASK), outsiders, OUTSIDER_MASK);
    facts.push(`회의에서 정한 내용: ${quoteItems(decisions, DECISION_LIMIT, mask)}`);
  }
  return facts;
}

function memberMeetingFacts(
  id: string,
  activity: MeetingActivity,
  meeting: MeetingAnalysis,
): string[] {
  const meetings = getParsedMeetings(meeting);
  const others = Object.entries(meeting.names).flatMap(([key, names]) => (key === id ? [] : names));
  const outsiders = meetings.flatMap((parsed) => parsed.unmatchedNames);
  const mask = (text: string) =>
    maskNames(
      maskNames(maskNames(text, meeting.names[id] ?? [], SELF_MASK), others, OTHER_MASK),
      outsiders,
      OUTSIDER_MASK,
    );

  const facts: string[] = [];
  if (activity.attended.length > 0) {
    facts.push(
      `참석자로 적힌 회의 ${activity.attended.length}개 (분석한 회의록 ${meetings.length}개 중)`,
    );
  }
  if (activity.actionItems.length > 0) {
    facts.push(
      `회의에서 맡기로 한 일 ${activity.actionItems.length}건: ${quoteItems(activity.actionItems, WORK_TITLE_LIMIT, mask)}`,
    );
  }
  if (activity.shared.length > 0) {
    facts.push(
      `회의에서 제안하거나 공유한 내용 ${activity.shared.length}건: ${quoteItems(activity.shared, WORK_TITLE_LIMIT, mask)}`,
    );
  }
  return facts;
}

function teamFacts(
  members: readonly TeamRow[],
  scores: readonly ChartMember[],
  catalog: EvidenceCatalog,
  scopes: readonly TruncatedScope[],
  timeline: Timeline | null,
  allDays: readonly number[],
): string[] {
  const facts: string[] = [];

  if (!timeline) {
    facts.push("수집 범위에서 팀원 커밋 기록 없음");
  } else {
    const range = `첫 커밋 ${formatDay(timeline.first)}, 마지막 커밋 ${formatDay(timeline.last)}`;
    if (timeline.weeks < 2) {
      facts.push(`${range} (1주 이내)`);
    } else {
      const empty = timeline.weeks - weekIndexes(allDays, timeline).size;
      facts.push(`${range}. 이 기간 ${timeline.weeks}주 중 커밋이 없던 주 ${empty}주`);
      const recent = allDays.filter((day) => day >= timeline.finalStart).length;
      facts.push(
        `마지막 커밋 날짜까지 ${FINAL_WINDOW_DAYS}일 동안의 커밋 ${recent}개 (전체 ${allDays.length}개 중 ${percent(recent, allDays.length)}%)`,
      );
    }
  }

  const pullNumbers = new Set(members.flatMap((row) => row.evidence.pullRequests));
  if (pullNumbers.size === 0) {
    facts.push("수집 범위에서 팀원이 연 PR 기록 없음");
  } else {
    const reviewed = new Set(
      members
        .flatMap((row) => row.evidence.reviews)
        .map((id) => catalog.reviews[id]?.pullNumber)
        .filter((number) => number !== undefined && pullNumbers.has(number)),
    );
    facts.push(
      `팀원이 연 PR ${pullNumbers.size}개 중 다른 팀원의 리뷰가 1건 이상 달린 PR ${reviewed.size}개`,
    );
  }

  facts.push(`팀원이 만든 이슈 ${members.reduce((sum, row) => sum + row.issues, 0)}개`);

  if (scores.length > 0) {
    const areas = scores[0].axes.map((axis, index) => {
      const count = scores.filter((member) =>
        member.axes[index].raw.some((metric) => metric.value > 0),
      ).length;
      return `${axis.label} ${count}명`;
    });
    facts.push(`영역별 기록이 있는 팀원 수 (팀원 ${scores.length}명 중): ${areas.join(", ")}`);
  }

  if (scopes.length > 0) {
    const parts = scopes.map(
      (scope) => `${SCOPE_LABELS[scope.kind]} 전체 ${scope.total}개 중 최근 ${scope.collected}개`,
    );
    facts.push(`분석 범위 한도로 일부만 포함: ${parts.join(", ")}`);
  }

  return facts;
}

function recentWorkTitles(row: TeamRow, catalog: EvidenceCatalog): string[] {
  const items = [
    ...row.evidence.commits.map((sha) => catalog.commits[sha]),
    ...row.evidence.pullRequests.map((number) => catalog.pullRequests[number]),
    ...row.evidence.issues.map((number) => catalog.issues[number]),
  ].filter((item) => item !== undefined);

  return items
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .map((item) => item.title.split("\n")[0].trim().slice(0, WORK_TITLE_LENGTH))
    .filter((title, index, titles) => title.length > 0 && titles.indexOf(title) === index)
    .slice(0, WORK_TITLE_LIMIT);
}

/** 값이 모두 0인 영역을 알린다. GitHub와 연결되지 않은 영역(raw가 빈 축)은 넣지 않는다. */
function missingAreaFacts(score: ChartMember | undefined): string[] {
  // 비중이 아니라 원래 수치로 판단해야 "1% 미만"과 "기록 없음"이 섞이지 않는다.
  const missing = (score?.axes ?? [])
    .filter((axis) => axis.raw.length > 0 && axis.raw.every((metric) => metric.value === 0))
    .map((axis) => axis.label);
  return missing.length > 0 ? [`수집 범위에서 ${missing.join("·")} 기록이 확인되지 않음`] : [];
}

function githubFacts(
  row: TeamRow,
  catalog: EvidenceCatalog,
  timeline: Timeline | null,
): string[] {
  const facts: string[] = [];

  const titles = recentWorkTitles(row, catalog);
  facts.push(
    titles.length > 0
      ? `최근 작업 기록 제목: ${titles.map((title) => `"${title}"`).join(", ")}`
      : "수집 범위에서 확인된 작업 기록 없음",
  );

  const days = commitDays(row, catalog);
  const own = toTimeline(days);
  if (own && timeline) {
    const activeWeeks = weekIndexes(days, timeline).size;
    facts.push(
      `첫 커밋 ${formatDay(own.first)}, 마지막 커밋 ${formatDay(own.last)}, 커밋이 있던 주 ${activeWeeks}주 (팀 활동 기간 ${timeline.weeks}주 중)`,
    );
    if (timeline.weeks >= 2) {
      const recent = days.filter((day) => day >= timeline.finalStart).length;
      facts.push(
        `팀의 마지막 ${FINAL_WINDOW_DAYS}일 동안 본인 커밋 ${recent}개 (본인 전체 커밋 ${days.length}개 중 ${percent(recent, days.length)}%)`,
      );
    }
  }

  return facts;
}

/**
 * 회고 질문의 바탕이 될 활동 사실을 만든다. 숫자는 모두 여기서 계산하고,
 * LLM에는 사실 문장과 ID만 넘긴다 (CLAUDE.md 규칙 2). AI·BOT 행은 제외한다.
 * 회의록 분석 결과가 있으면 회의 사실을 더하고 직접 추가한 팀원도 포함한다.
 */
export function buildRetroFacts(
  rows: readonly TeamRow[],
  scores: readonly ChartMember[],
  catalog: EvidenceCatalog,
  scopes: readonly TruncatedScope[],
  meeting: MeetingAnalysis | null = null,
): RetroRequest {
  const members = rows.filter((row) => row.kind === "member");
  const allDays = members.flatMap((row) => commitDays(row, catalog));
  const timeline = toTimeline(allDays);

  const activity = meeting && collectMeetingActivity(meeting);
  const manualMembers = (meeting?.people ?? []).filter((person) => isManualId(person.id));
  const people = [
    ...members.map((row) => ({ ...row, row })),
    ...manualMembers.map((person) => ({ ...person, row: null })),
  ];

  const memberInputs: MemberRetroInput[] = people.map(({ id, displayName, aliases, row }) => {
    const record = activity?.get(id);
    return {
      memberId: id,
      displayName,
      names: [...new Set([displayName, ...aliases, ...(meeting?.names[id] ?? [])])].slice(
        0,
        MAX_NAMES,
      ),
      facts: numbered("F", [
        ...(row
          ? githubFacts(row, catalog, timeline)
          : ["직접 추가한 팀원이라 연결된 GitHub 기록 없음"]),
        ...(meeting && record ? memberMeetingFacts(id, record, meeting) : []),
        ...missingAreaFacts(scores.find((member) => member.id === id)),
      ]),
    };
  });

  return {
    team: {
      facts: numbered("T", [
        ...teamFacts(members, scores, catalog, scopes, timeline, allDays),
        ...(meeting ? teamMeetingFacts(meeting) : []),
      ]),
    },
    members: memberInputs,
  };
}
