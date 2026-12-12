import { describe, expect, it } from "vitest";
import type { MeetingNoteInput, MeetingParseOutcome } from "@/types/meeting";
import type { TeamRow } from "./apply-team-mapping";
import {
  MAX_NOTE_LENGTH,
  MAX_NOTES,
  buildMeetingRequest,
  createManualMember,
  decodeNoteText,
  findMeetingProblem,
  findSharedNames,
  getRowNames,
  parseManualMembers,
  parseMeetingNames,
  restoreMemberIds,
  setRowNames,
  toMeetingPerson,
} from "./build-meeting-request";

function row(id: string, overrides: Partial<TeamRow> = {}): TeamRow {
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
    sourceIds: [id],
    aliases: [],
    possibleSameAs: [],
    ...overrides,
  };
}

const kim = row("login:minsu", {
  displayName: "minsu",
  sourceIds: ["login:minsu", "email:kim@example.com"],
  aliases: ["Minsu Kim"],
});
const lee = row("email:lee@example.com", { displayName: "lee" });
const bot = row("login:bot", { kind: "bot" });

const note = (overrides: Partial<MeetingNoteInput> = {}): MeetingNoteInput => ({
  id: "n1",
  title: "1차 회의",
  text: "민수: 로그인 담당",
  ...overrides,
});

describe("buildMeetingRequest", () => {
  it("이메일이 든 행 id 대신 임시 id를 보내고, 적은 이름을 앞에 둔다", () => {
    const { request, rowIds } = buildMeetingRequest(
      [kim, lee, bot],
      { "login:minsu": "김민수, 민수, " },
      [note()],
    );

    expect(request.members).toEqual([
      { id: "m1", names: ["김민수", "민수", "minsu", "Minsu Kim"] },
      { id: "m2", names: ["lee"] },
    ]);
    expect(JSON.stringify(request)).not.toContain("@");
    expect(rowIds).toEqual({ m1: "login:minsu", m2: "email:lee@example.com" });
  });

  it("빈 회의록은 빼고, 제목이 없으면 화면 순서로 제목을 붙인다", () => {
    const { request } = buildMeetingRequest([kim], {}, [
      note({ id: "n1", text: "  \n" }),
      note({ id: "n2", title: " " }),
    ]);
    expect(request.notes).toEqual([{ id: "n2", title: "회의록 2", text: "민수: 로그인 담당" }]);
  });
});

describe("중복 회의록", () => {
  it("공백만 다른 같은 내용은 하나만 보내고 뺀 제목을 알린다", () => {
    const { request, duplicateTitles } = buildMeetingRequest([kim], {}, [
      note({ id: "n1", title: "원본" }),
      note({ id: "n2", title: "사본", text: " 민수:  로그인 담당\n" }),
    ]);
    expect(request.notes.map((item) => item.id)).toEqual(["n1"]);
    expect(duplicateTitles).toEqual(["사본"]);
  });
});

describe("회의록에 적힌 이름", () => {
  it("묶인 작성자들의 이름을 합쳐 보여 주고, 바꾸면 대표 id에만 저장한다", () => {
    const names = { "login:minsu": "민수", "email:kim@example.com": "김민수", other: "이서연" };
    expect(getRowNames(names, kim)).toBe("민수, 김민수");
    expect(setRowNames(names, kim, "김민수,")).toEqual({
      other: "이서연",
      "login:minsu": "김민수,",
    });
    expect(setRowNames(names, kim, "")).toEqual({ other: "이서연" });
  });

  it("저장된 값의 형식이 다르면 빈 값으로 읽는다", () => {
    expect(parseMeetingNames('{"a":"민수"}')).toEqual({ a: "민수" });
    for (const raw of [null, "{", "[1]", '{"a":1}']) expect(parseMeetingNames(raw)).toEqual({});
  });

  it("여러 팀원에게 겹친 이름만 대소문자 구분 없이 찾는다", () => {
    expect(
      findSharedNames([
        { id: "m1", names: ["민수", "Kim", "kim"] },
        { id: "m2", names: ["KIM", "서연"] },
      ]),
    ).toEqual(["kim"]);
  });
});

describe("직접 추가한 팀원", () => {
  it("GitHub 기록이 없는 팀원도 회의록 요청에 들어가고 id를 되돌릴 수 있다", () => {
    const created = createManualMember(" 박지훈 ", [kim], {}, "a1");
    expect(created).toEqual({ ok: true, member: { id: "manual:a1", name: "박지훈" } });
    if (!created.ok) return;

    const { request, rowIds } = buildMeetingRequest(
      [kim, toMeetingPerson(created.member)],
      { "manual:a1": "지훈" },
      [note()],
    );
    expect(request.members[1]).toEqual({ id: "m2", names: ["지훈", "박지훈"] });
    expect(rowIds.m2).toBe("manual:a1");
  });

  it("빈 이름과 이미 있는 이름(적어 둔 이름 포함)은 추가하지 않는다", () => {
    const names = { "login:minsu": "김민수" };
    for (const input of ["  ", "MINSU", "김민수"]) {
      expect(createManualMember(input, [kim], names, "a1").ok).toBe(false);
    }
  });

  it("저장된 값의 형식이 다르면 빈 목록으로 읽는다", () => {
    const saved = [{ id: "manual:a1", name: "박지훈" }];
    expect(parseManualMembers(JSON.stringify(saved))).toEqual(saved);
    for (const raw of [null, "{", '[{"id":"login:x","name":"박지훈"}]', '[{"id":"manual:a1"}]']) {
      expect(parseManualMembers(raw)).toEqual([]);
    }
  });
});

describe("findMeetingProblem", () => {
  const members = [{ id: "m1", names: ["민수"] }];

  it("보낼 수 있으면 null, 아니면 이유를 알린다", () => {
    expect(findMeetingProblem({ members, notes: [note()] })).toBeNull();
    expect(findMeetingProblem({ members: [], notes: [note()] })).toContain("팀원이 없습니다");
    expect(findMeetingProblem({ members, notes: [] })).toContain("입력해 주세요");
    expect(
      findMeetingProblem({ members, notes: Array.from({ length: MAX_NOTES + 1 }, () => note()) }),
    ).toContain("10개까지");
    expect(
      findMeetingProblem({ members, notes: [note({ text: "가".repeat(MAX_NOTE_LENGTH + 1) })] }),
    ).toContain("30,000자");
  });
});

describe("restoreMemberIds", () => {
  it("참석자와 항목의 임시 id를 행 id로 되돌리고 실패 결과는 그대로 둔다", () => {
    const failed: MeetingParseOutcome = { noteId: "n2", status: "failed", error: "실패" };
    const [ok, second] = restoreMemberIds(
      [
        {
          noteId: "n1",
          status: "ok",
          meeting: {
            noteId: "n1",
            title: "1차",
            date: null,
            attendeeIds: ["m1", "m2"],
            unmatchedNames: [],
            items: [{ kind: "proposal", summary: "제안", memberIds: ["m2"], evidence: [] }],
          },
        },
        failed,
      ],
      { m1: "login:minsu", m2: "email:lee@example.com" },
    );

    expect(ok).toMatchObject({
      meeting: {
        attendeeIds: ["login:minsu", "email:lee@example.com"],
        items: [{ memberIds: ["email:lee@example.com"] }],
      },
    });
    expect(second).toBe(failed);
  });
});

describe("decodeNoteText", () => {
  it("UTF-8(BOM 포함)과 EUC-KR 파일을 모두 읽는다", () => {
    expect(decodeNoteText(new TextEncoder().encode("﻿회의"))).toBe("회의");
    // EUC-KR로 저장한 "회의"
    expect(decodeNoteText(new Uint8Array([0xc8, 0xb8, 0xc0, 0xc7]))).toBe("회의");
  });
});
