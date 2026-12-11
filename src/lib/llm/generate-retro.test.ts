import { describe, expect, it, vi } from "vitest";
import type { RetroRequest } from "@/types/retro";
import type { LlmCall } from "./client";
import { LlmError } from "./errors";
import { generateRetroQuestions } from "./generate-retro";

const request: RetroRequest = {
  team: { facts: [{ id: "T1", text: "팀원이 만든 이슈 2개" }] },
  members: [
    {
      memberId: "kim",
      displayName: "김민수",
      names: ["김민수", "minsu"],
      facts: [{ id: "F1", text: '최근 작업 기록 제목: "로그인 화면"' }],
    },
    {
      memberId: "lee",
      displayName: "이서연",
      names: ["이서연"],
      facts: [{ id: "F1", text: '최근 작업 기록 제목: "디자인 시안"' }],
    },
  ],
};

function question(text: string, factIds: string[]) {
  return JSON.stringify({ questions: [{ text, factIds }] });
}

/** 프롬프트 내용으로 응답을 고른다. 동시 실행이라 호출 순서에 기대지 않는다. */
function routedCall(responses: Record<string, (string | Error)[]>) {
  return vi.fn<LlmCall>(async ({ user }) => {
    const key = user.includes("팀 활동") ? "team" : user.includes("로그인") ? "kim" : "lee";
    const next = responses[key].shift();
    if (next === undefined) throw new Error(`no response for ${key}`);
    if (next instanceof Error) throw next;
    return next;
  });
}

describe("generateRetroQuestions", () => {
  it("팀 질문과 팀원별 질문을 입력 순서대로 반환한다", async () => {
    const call = routedCall({
      team: [question("이슈 2개로 일을 나눈 방식은 어땠나요?", ["T1"])],
      kim: [question("로그인 화면을 만들며 배운 점은 무엇인가요?", ["F1"])],
      lee: [question("디자인 시안을 정할 때 어떤 고민을 하셨나요?", ["F1"])],
    });
    const result = await generateRetroQuestions(call, request);

    expect(result.team).toEqual({
      targetId: "team",
      status: "ok",
      questions: [{ text: "이슈 2개로 일을 나눈 방식은 어땠나요?", factIds: ["T1"] }],
    });
    expect(result.members.map((member) => [member.targetId, member.status])).toEqual([
      ["kim", "ok"],
      ["lee", "ok"],
    ]);
  });

  it("팀원 질문에 다른 팀원 이름이 있으면 다시 요청하고, 본인 이름은 허용한다", async () => {
    const call = routedCall({
      team: [question("일을 나눈 방식은 어땠나요?", ["T1"])],
      kim: [
        question("이서연 님과 협업은 어땠나요?", ["F1"]),
        question("김민수 님, 로그인 화면 작업은 어땠나요?", ["F1"]),
      ],
      lee: [question("디자인 시안 작업은 어땠나요?", ["F1"])],
    });
    const result = await generateRetroQuestions(call, request);

    expect(result.members[0]).toMatchObject({ targetId: "kim", status: "ok" });
    expect(call).toHaveBeenCalledTimes(4);
  });

  it("팀 질문에 팀원 이름이 계속 있으면 팀만 실패로 표시한다", async () => {
    const call = routedCall({
      team: [question("minsu의 역할은?", ["T1"]), question("김민수의 역할은?", ["T1"])],
      kim: [question("로그인 화면 작업은 어땠나요?", ["F1"])],
      lee: [question("디자인 시안 작업은 어땠나요?", ["F1"])],
    });
    const result = await generateRetroQuestions(call, request);

    expect(result.team.status).toBe("failed");
    expect(result.members.every((member) => member.status === "ok")).toBe(true);
  });

  it("인증 오류는 전체를 중단한다", async () => {
    const call = vi.fn<LlmCall>(async () => {
      throw new LlmError("auth");
    });
    await expect(generateRetroQuestions(call, request)).rejects.toMatchObject({ kind: "auth" });
  });
});
