import { type Mock, describe, expect, it, vi } from "vitest";
import type { LlmCall } from "./client";
import { LlmError } from "./errors";
import { parseMeetingNote, parseMeetingNotes } from "./parse-meeting";

const members = [{ id: "u1", names: ["김철수"] }];
const note = { id: "n1", title: "1차 회의", text: "철수: 로그인 화면 담당" };

const valid = JSON.stringify({
  date: null,
  attendeeIds: ["u1"],
  unmatchedNames: [],
  items: [{ kind: "action_item", summary: "로그인 화면을 맡았다.", memberIds: ["u1"], lines: [1] }],
});

function fakeCall(...responses: (string | Error)[]): Mock<LlmCall> {
  const fn = vi.fn<LlmCall>();
  for (const response of responses) {
    if (response instanceof Error) fn.mockRejectedValueOnce(response);
    else fn.mockResolvedValueOnce(response);
  }
  return fn;
}

describe("parseMeetingNote", () => {
  it("검증을 통과하면 정리 결과를 반환한다", async () => {
    const call = fakeCall(valid);
    const result = await parseMeetingNote(call, members, note);

    expect(result.status).toBe("ok");
    expect(call.mock.calls).toHaveLength(1);
  });

  it("형식이 맞지 않으면 1회 다시 요청한다", async () => {
    const call = fakeCall("JSON이 아닌 응답", valid);
    const result = await parseMeetingNote(call, members, note);

    expect(result.status).toBe("ok");
    expect(call.mock.calls).toHaveLength(2);
  });

  it("근거에 없는 숫자로 거부되면 다시 요청한다", async () => {
    const withNumber = JSON.stringify({
      ...JSON.parse(valid),
      items: [{ kind: "action_item", summary: "화면 3개를 맡았다.", memberIds: ["u1"], lines: [1] }],
    });
    const call = fakeCall(withNumber, valid);
    const result = await parseMeetingNote(call, members, note);

    expect(result.status).toBe("ok");
    expect(call.mock.calls).toHaveLength(2);
  });

  it("다시 요청해도 맞지 않으면 실패로 표시한다", async () => {
    const call = fakeCall("{}", "{}");
    const result = await parseMeetingNote(call, members, note);

    expect(result).toEqual({
      noteId: "n1",
      status: "failed",
      error: new LlmError("invalid_output").message,
    });
    expect(call.mock.calls).toHaveLength(2);
  });

  it("빈 회의록은 요청하지 않는다", async () => {
    const call = fakeCall();
    const result = await parseMeetingNote(call, members, { ...note, text: "\n \n" });

    expect(result.status).toBe("failed");
    expect(call.mock.calls).toHaveLength(0);
  });

  it("거절은 해당 회의록만 실패로 표시한다", async () => {
    const result = await parseMeetingNote(fakeCall(new LlmError("refused")), members, note);
    expect(result).toMatchObject({ status: "failed", error: new LlmError("refused").message });
  });

  it("인증·한도 오류는 전체를 중단하도록 던진다", async () => {
    await expect(
      parseMeetingNote(fakeCall(new LlmError("rate_limited")), members, note),
    ).rejects.toMatchObject({ kind: "rate_limited" });
  });
});

describe("parseMeetingNotes", () => {
  it("결과를 입력 순서대로 반환한다", async () => {
    const call = fakeCall(valid, "{}", "{}", valid);
    const notes = [note, { ...note, id: "n2" }, { ...note, id: "n3" }];
    const results = await parseMeetingNotes(call, members, notes);

    expect(results.map((result) => result.noteId)).toEqual(["n1", "n2", "n3"]);
  });
});
