import { describe, expect, it } from "vitest";
import { buildMeetingUserPrompt, splitLines } from "./meeting-prompt";

describe("splitLines", () => {
  it("빈 줄을 빼되 줄 번호는 원문 기준으로 유지한다", () => {
    expect(splitLines("첫 줄\r\n\n  셋째 줄  \n")).toEqual([
      { line: 1, text: "첫 줄" },
      { line: 3, text: "셋째 줄" },
    ]);
  });

  it("공백만 있는 회의록은 빈 배열이다", () => {
    expect(splitLines(" \n\t\n")).toEqual([]);
  });
});

describe("buildMeetingUserPrompt", () => {
  it("팀원 id와 이름, 줄 번호가 붙은 회의록을 담는다", () => {
    const note = { id: "n1", title: '1차 "킥오프"', text: "" };
    const prompt = buildMeetingUserPrompt(
      [{ id: "u1", names: ["김철수", "chulsoo"] }],
      note,
      [
        { line: 1, text: "참석: 김철수" },
        { line: 3, text: "철수: 로그인 화면 담당" },
      ],
    );

    expect(prompt).toContain("- id: u1 / 이름: 김철수, chulsoo");
    expect(prompt).toContain("L1: 참석: 김철수\nL3: 철수: 로그인 화면 담당");
    // 제목의 큰따옴표가 속성 값을 깨지 않게 바꾼다.
    expect(prompt).toContain(`title="1차 '킥오프'"`);
  });
});
