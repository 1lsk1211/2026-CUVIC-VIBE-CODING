import { describe, expect, it, vi } from "vitest";
import type { SummaryRequest } from "@/types/summary";
import type { LlmCall } from "./client";
import { LlmError } from "./errors";
import { generateSummaries } from "./generate-summary";

const request: SummaryRequest = {
  team: {
    memberCount: 2,
    totals: [{ label: "커밋", value: 5 }],
    evidence: [
      { localId: "C1", title: "로그인 화면", date: "2026-03-01" },
      { localId: "I1", title: "디자인 시안", date: "2026-03-02" },
    ],
  },
  members: [
    {
      memberId: "kim",
      displayName: "김민수",
      metrics: [{ label: "커밋", value: 5 }],
      shares: [{ label: "코드", value: 100 }],
      evidence: [{ localId: "C1", title: "로그인 화면", date: "2026-03-01" }],
    },
    {
      memberId: "lee",
      displayName: "이서연",
      metrics: [{ label: "이슈", value: 1 }],
      shares: [{ label: "이슈·기획", value: 100 }],
      evidence: [{ localId: "I1", title: "디자인 시안", date: "2026-03-02" }],
    },
  ],
  scopes: [],
};

function sentence(text: string, evidence: string[]) {
  return JSON.stringify({ blocks: [{ topic: "작업", text, evidence }] });
}

/** 시스템 프롬프트와 팀원 이름으로 응답을 고른다. 동시 실행이라 호출 순서에 기대지 않는다. */
function routedCall(responses: Record<string, (string | Error)[]>) {
  return vi.fn<LlmCall>(async ({ system, user }) => {
    const key = system.includes("팀 전체") ? "team" : user.includes("김민수") ? "kim" : "lee";
    const next = responses[key].shift();
    if (next === undefined) throw new Error(`no response for ${key}`);
    if (next instanceof Error) throw next;
    return next;
  });
}

describe("generateSummaries", () => {
  it("팀 요약과 팀원별 요약을 입력 순서대로 반환한다", async () => {
    const call = routedCall({
      team: [sentence("팀은 커밋 5개를 남겼다.", ["C1"])],
      kim: [sentence("로그인 화면을 만들었다.", ["C1"])],
      lee: [sentence("디자인 시안 이슈를 올렸다.", ["I1"])],
    });
    const result = await generateSummaries(call, request);

    expect(result.team).toMatchObject({ targetId: "team", status: "ok" });
    expect(result.members.map((member) => [member.targetId, member.status])).toEqual([
      ["kim", "ok"],
      ["lee", "ok"],
    ]);
  });

  it("다른 팀원의 근거나 수치를 쓰면 다시 요청하고, 그래도 틀리면 그 팀원만 실패로 표시한다", async () => {
    const call = routedCall({
      team: [sentence("팀은 커밋 5개를 남겼다.", ["C1"])],
      // 이서연의 근거 I1을 가리킴 → 재요청 후 성공
      kim: [sentence("시안을 만들었다.", ["I1"]), sentence("로그인 화면을 만들었다.", ["C1"])],
      // 김민수의 커밋 수 5를 씀 → 두 번 모두 거부
      lee: [
        sentence("커밋 5개를 남겼다.", ["I1"]),
        sentence("커밋 5개를 남겼다.", ["I1"]),
      ],
    });
    const result = await generateSummaries(call, request);

    expect(result.members[0].status).toBe("ok");
    expect(result.members[1]).toEqual({
      targetId: "lee",
      status: "failed",
      error: new LlmError("invalid_output").message,
    });
  });

  it("한도 오류는 전체를 중단한다", async () => {
    const call = routedCall({
      team: [new LlmError("rate_limited")],
      kim: [sentence("로그인 화면을 만들었다.", ["C1"])],
      lee: [sentence("디자인 시안 이슈를 올렸다.", ["I1"])],
    });

    await expect(generateSummaries(call, request)).rejects.toMatchObject({
      kind: "rate_limited",
    });
  });
});
