import { describe, expect, it } from "vitest";
import type { AuthorStats, EvidenceCatalog } from "@/types/github";
import type { MeetingItemKind } from "@/types/meeting";
import type { TeamRow } from "./apply-team-mapping";
import { toMeetingPerson } from "./build-meeting-request";
import { buildRetroFacts } from "./build-retro-facts";
import { scoreTeamRows } from "./score-axes";
import { addMeetingAxis, collectMeetingActivity, type MeetingAnalysis } from "./score-meetings";

const EMPTY = { commits: [], pullRequests: [], reviews: [], issues: [] };

function row(id: string, overrides: Partial<AuthorStats> = {}, aliases: string[] = []): TeamRow {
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
    evidence: EMPTY,
    ...overrides,
    sourceIds: [id],
    aliases,
    possibleSameAs: [],
  };
}

// 2026-03-01(일)부터 4주 동안. 셋째 주(03-15~03-21)에는 커밋이 없다.
const catalog: EvidenceCatalog = {
  commits: {
    a1: { title: "feat: 로그인 화면", date: "2026-03-01T10:00:00Z" },
    a2: { title: "fix: 로그인 오류", date: "2026-03-09T10:00:00Z" },
    a3: { title: "feat: 발표 자료 정리", date: "2026-03-23T10:00:00Z" },
    b1: { title: "feat: API 설계", date: "2026-03-26T10:00:00Z" },
    b2: { title: "test: API 테스트", date: "2026-03-27T10:00:00Z" },
    bot1: { title: "chore: deps", date: "2026-02-01T10:00:00Z" },
  },
  pullRequests: {
    1: { title: "로그인", date: "2026-03-02T00:00:00Z" },
    2: { title: "API", date: "2026-03-26T00:00:00Z" },
  },
  reviews: { r1: { pullNumber: 2, state: "APPROVED", date: "2026-03-27T00:00:00Z" } },
  issues: { 5: { title: "발표 일정", date: "2026-03-03T00:00:00Z" } },
};

const kim = row(
  "kim",
  {
    displayName: "김민수",
    commits: 3,
    changedLines: 90,
    pullRequests: 1,
    reviews: 1,
    evidence: { ...EMPTY, commits: ["a1", "a2", "a3"], pullRequests: [1], reviews: ["r1"] },
  },
  ["minsu"],
);
const lee = row("lee", {
  displayName: "이서연",
  commits: 2,
  changedLines: 40,
  pullRequests: 1,
  issues: 1,
  evidence: { ...EMPTY, commits: ["b1", "b2"], pullRequests: [2], issues: [5] },
});
const bot = row("bot", { kind: "bot", commits: 1, evidence: { ...EMPTY, commits: ["bot1"] } });

function build(rows: TeamRow[], scopes = []) {
  return buildRetroFacts(rows, scoreTeamRows(rows), catalog, scopes);
}

describe("buildRetroFacts", () => {
  it("팀 사실: 기간과 빈 주, 마지막 7일 집중도, 리뷰가 달린 PR, 이슈, 영역 분포", () => {
    const { team } = build([kim, lee, bot]);

    expect(team.facts).toEqual([
      { id: "T1", text: "첫 커밋 2026-03-01, 마지막 커밋 2026-03-27. 이 기간 4주 중 커밋이 없던 주 1주" },
      { id: "T2", text: "마지막 커밋 날짜까지 7일 동안의 커밋 3개 (전체 5개 중 60%)" },
      { id: "T3", text: "팀원이 연 PR 2개 중 다른 팀원의 리뷰가 1건 이상 달린 PR 1개" },
      { id: "T4", text: "팀원이 만든 이슈 1개" },
      {
        id: "T5",
        text: "영역별 기록이 있는 팀원 수 (팀원 2명 중): 코드 2명, 리뷰 1명, 이슈·기획 1명",
      },
    ]);
  });

  it("팀원 사실: 최근 작업 제목, 활동 주, 마지막 7일 비중, 기록이 없는 영역", () => {
    const { members } = build([kim, lee]);
    const [kimInput] = members;

    expect(kimInput.names).toEqual(["김민수", "minsu"]);
    expect(kimInput.facts.map((fact) => fact.text)).toEqual([
      '최근 작업 기록 제목: "feat: 발표 자료 정리", "fix: 로그인 오류", "로그인", "feat: 로그인 화면"',
      "첫 커밋 2026-03-01, 마지막 커밋 2026-03-23, 커밋이 있던 주 3주 (팀 활동 기간 4주 중)",
      "팀의 마지막 7일 동안 본인 커밋 1개 (본인 전체 커밋 3개 중 33%)",
      "수집 범위에서 이슈·기획 기록이 확인되지 않음",
    ]);
    expect(kimInput.facts.map((fact) => fact.id)).toEqual(["F1", "F2", "F3", "F4"]);
  });

  it("기록이 없는 팀원은 작업 기록 없음과 모든 영역 기록 없음만 남긴다", () => {
    const { members } = build([kim, row("idle")]);
    expect(members[1].facts.map((fact) => fact.text)).toEqual([
      "수집 범위에서 확인된 작업 기록 없음",
      "수집 범위에서 코드·리뷰·이슈·기획 기록이 확인되지 않음",
    ]);
  });

  it("활동 기간이 1주 이내면 빈 주와 집중도를 만들지 않는다", () => {
    const { team } = build([lee]);
    expect(team.facts[0].text).toBe("첫 커밋 2026-03-26, 마지막 커밋 2026-03-27 (1주 이내)");
    expect(team.facts.some((fact) => fact.text.includes("7일"))).toBe(false);
  });

  it("PR이 없으면 PR 기록 없음으로 쓰고, 잘린 분석 범위를 알린다", () => {
    const noPr = row("solo", { commits: 1, evidence: { ...EMPTY, commits: ["a1"] } });
    const { team } = buildRetroFacts([noPr], scoreTeamRows([noPr]), catalog, [
      { kind: "commits", collected: 500, total: 812 },
    ]);
    const texts = team.facts.map((fact) => fact.text);

    expect(texts).toContain("수집 범위에서 팀원이 연 PR 기록 없음");
    expect(texts).toContain("분석 범위 한도로 일부만 포함: 커밋 전체 812개 중 최근 500개");
  });
});

const item = (kind: MeetingItemKind, summary: string, ...memberIds: string[]) => ({
  kind,
  summary,
  memberIds,
  evidence: [{ line: 1, text: summary }],
});

const manual = toMeetingPerson({ id: "manual:p", name: "박지훈" });
const meeting: MeetingAnalysis = {
  people: [{ ...kim, aliases: [] }, manual],
  names: { kim: ["민수", "김민수"], "manual:p": ["박지훈"] },
  results: [
    {
      noteId: "n1",
      status: "ok",
      meeting: {
        noteId: "n1",
        title: "1차 회의",
        date: "2026-03-10",
        attendeeIds: ["kim", "manual:p"],
        unmatchedNames: ["최교수"],
        items: [
          item("report", "박지훈이 설문 데이터 120건을 적재했다.", "manual:p"),
          item("action_item", "김민수와 박지훈이 발표를 맡기로 했다.", "kim", "manual:p"),
          item("decision", "최교수가 정한 날짜에 김민수가 발표한다."),
          item("action_item", "최교수가 장소를 예약하기로 했다."),
        ],
      },
    },
    { noteId: "n2", status: "failed", error: "실패" },
  ],
};

describe("buildRetroFacts: 회의록", () => {
  const scores = addMeetingAxis(scoreTeamRows([kim]), meeting.people, collectMeetingActivity(meeting));
  const { team, members } = buildRetroFacts([kim], scores, catalog, [], meeting);
  const texts = (facts: { text: string }[]) => facts.map((fact) => fact.text);

  it("팀 사실에 회의 항목 수와 이름을 가린 결정을 더한다", () => {
    expect(texts(team.facts).slice(-3)).toEqual([
      "영역별 기록이 있는 팀원 수 (팀원 2명 중): 코드 1명, 리뷰 1명, 이슈·기획 0명, 회의 2명",
      "분석한 회의록 1개에서 추출한 항목: 결정 1개, 할 일 2개, 제안·공유 1개",
      '회의에서 정한 내용: "다른 사람이 정한 날짜에 팀원이 발표한다."',
    ]);
  });

  it("직접 추가한 팀원은 회의 사실로 질문을 만들고, 이름은 가린다", () => {
    expect(members[1]).toMatchObject({ memberId: "manual:p", names: ["박지훈"] });
    expect(texts(members[1].facts)).toEqual([
      "직접 추가한 팀원이라 연결된 GitHub 기록 없음",
      "참석자로 적힌 회의 1개 (분석한 회의록 1개 중)",
      '회의에서 맡기로 한 일 1건: "다른 팀원과 본인이 발표를 맡기로 했다."',
      '회의에서 제안하거나 공유한 내용 1건: "본인이 설문 데이터 120건을 적재했다."',
    ]);
    expect(members[0].names).toEqual(["김민수", "minsu", "민수"]);
  });
});
