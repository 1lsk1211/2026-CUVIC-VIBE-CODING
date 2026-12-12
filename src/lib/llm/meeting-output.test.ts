import { describe, expect, it } from "vitest";
import { extractJsonObject, validateMeetingOutput } from "./meeting-output";

const members = [
  { id: "u1", names: ["김철수"] },
  { id: "u2", names: ["이영희"] },
];
const note = { id: "n1", title: "1차 회의", text: "" };
const lines = [
  { line: 1, text: "2026-03-02 회의" },
  { line: 2, text: "철수: 로그인 화면 담당" },
  { line: 4, text: "영희: API 설계 공유" },
];

function output(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    date: "2026-03-02",
    attendeeIds: ["u1", "u2"],
    unmatchedNames: [],
    items: [
      { kind: "action_item", summary: "로그인 화면을 맡기로 했다.", memberIds: ["u1"], lines: [2] },
    ],
    ...overrides,
  });
}

describe("extractJsonObject", () => {
  it("코드 블록으로 감싼 JSON도 꺼낸다", () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("JSON이 아니면 null이다", () => {
    expect(extractJsonObject("결과가 없습니다")).toBeNull();
    expect(extractJsonObject("{깨진 JSON}")).toBeNull();
  });
});

describe("validateMeetingOutput", () => {
  it("요약에 섞인 팀원 id만 지우고 다른 괄호는 남긴다", () => {
    const result = validateMeetingOutput(
      output({
        items: [
          {
            kind: "action_item",
            summary: "철수(u1)가 로그인 화면(초안)을 맡기로 했다.",
            memberIds: ["u1"],
            lines: [2],
          },
        ],
      }),
      members,
      note,
      lines,
    );
    expect(result.ok && result.meeting.items[0].summary).toBe(
      "철수가 로그인 화면(초안)을 맡기로 했다.",
    );
  });

  it("근거 줄 번호에 원문을 붙인다", () => {
    const result = validateMeetingOutput(
      output({
        items: [
          {
            kind: "report",
            summary: " API 설계를 공유했다. ",
            memberIds: ["u2", "u2"],
            lines: [4, 2, 4],
          },
        ],
      }),
      members,
      note,
      lines,
    );

    expect(result).toEqual({
      ok: true,
      meeting: {
        noteId: "n1",
        title: "1차 회의",
        date: "2026-03-02",
        attendeeIds: ["u1", "u2"],
        unmatchedNames: [],
        items: [
          {
            kind: "report",
            summary: "API 설계를 공유했다.",
            memberIds: ["u2"],
            evidence: [
              { line: 2, text: "철수: 로그인 화면 담당" },
              { line: 4, text: "영희: API 설계 공유" },
            ],
          },
        ],
      },
    });
  });

  it("목록에 없는 팀원 id를 가리키면 거부한다", () => {
    const result = validateMeetingOutput(
      output({ attendeeIds: ["u1", "ghost"] }),
      members,
      note,
      lines,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_member" });
  });

  it("원문에 없거나 빈 줄 번호를 가리키면 거부한다", () => {
    const result = validateMeetingOutput(
      output({
        items: [{ kind: "decision", summary: "정했다.", memberIds: [], lines: [3] }],
      }),
      members,
      note,
      lines,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_line" });
  });

  it("근거 줄이 없거나 형식이 다르면 거부한다", () => {
    const noLines = output({
      items: [{ kind: "decision", summary: "정했다.", memberIds: [], lines: [] }],
    });
    expect(validateMeetingOutput(noLines, members, note, lines)).toEqual({
      ok: false,
      reason: "schema",
    });
    expect(validateMeetingOutput(output({ date: "3월 2일" }), members, note, lines)).toEqual({
      ok: false,
      reason: "schema",
    });
  });

  it("요약에 근거 줄에 없는 숫자가 있으면 거부한다", () => {
    const result = validateMeetingOutput(
      output({
        items: [
          { kind: "report", summary: "API 설계 3건을 공유했다.", memberIds: ["u2"], lines: [4] },
        ],
      }),
      members,
      note,
      lines,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("다른 항목의 근거 줄에 있는 숫자는 허용하지 않는다", () => {
    const result = validateMeetingOutput(
      output({
        items: [
          { kind: "report", summary: "2026년에 공유했다.", memberIds: ["u2"], lines: [4] },
        ],
      }),
      members,
      note,
      lines,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("근거 줄에 있는 숫자는 요약에 써도 된다", () => {
    const result = validateMeetingOutput(
      output({
        items: [
          { kind: "decision", summary: "2026-03-02 회의를 열었다.", memberIds: [], lines: [1] },
        ],
      }),
      members,
      note,
      lines,
    );
    expect(result.ok).toBe(true);
  });

  it("날짜가 없으면 null로 둔다", () => {
    const result = validateMeetingOutput(output({ date: null }), members, note, lines);
    expect(result.ok && result.meeting.date).toBeNull();
  });
});
