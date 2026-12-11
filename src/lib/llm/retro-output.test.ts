import { describe, expect, it } from "vitest";
import { type RetroConstraints, validateRetroOutput } from "./retro-output";

const constraints: RetroConstraints = {
  maxQuestions: 3,
  facts: [
    { id: "F1", text: '최근 작업 기록 제목: "feat: api 연동"' },
    { id: "F2", text: "커밋이 있던 주 3주 (팀 활동 기간 4주 중)" },
  ],
  forbiddenNames: ["이서연", "SeoyeonLee", "api", "j"],
};

function output(...questions: { text: string; factIds: string[] }[]) {
  return JSON.stringify({ questions });
}

describe("validateRetroOutput", () => {
  it("올바른 응답에서 질문을 꺼내고 중복 사실 ID를 합친다", () => {
    const result = validateRetroOutput(
      output({ text: "4주 중 3주 동안 꾸준히 작업하면서 어땠나요?", factIds: ["F2", "F2"] }),
      constraints,
    );
    expect(result).toEqual({
      ok: true,
      value: [{ text: "4주 중 3주 동안 꾸준히 작업하면서 어땠나요?", factIds: ["F2"] }],
    });
  });

  it("JSON이 아니거나 형식이 다르면 schema로 거부한다", () => {
    expect(validateRetroOutput("질문입니다", constraints)).toEqual({ ok: false, reason: "schema" });
    expect(validateRetroOutput(output({ text: "질문", factIds: [] }), constraints)).toEqual({
      ok: false,
      reason: "schema",
    });
  });

  it("질문 수가 많으면 앞 질문만 쓴다", () => {
    const many = Array.from({ length: 5 }, (_, index) => ({
      text: `질문 ${["가", "나", "다", "라", "마"][index]}`,
      factIds: ["F1"],
    }));
    const result = validateRetroOutput(output(...many), constraints);
    expect(result.ok && result.value).toHaveLength(3);
  });

  it("없는 사실 ID를 가리키면 거부한다", () => {
    expect(validateRetroOutput(output({ text: "어땠나요?", factIds: ["F9"] }), constraints)).toEqual(
      { ok: false, reason: "unknown_fact" },
    );
  });

  it("사실에 없는 숫자가 있으면 거부한다", () => {
    expect(
      validateRetroOutput(output({ text: "5주 동안 어땠나요?", factIds: ["F2"] }), constraints),
    ).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("금지된 이름이 있으면 대소문자와 관계없이 거부한다", () => {
    for (const text of ["이서연 님과 협업은 어땠나요?", "seoyeonlee와 나눈 리뷰는 어땠나요?"]) {
      expect(validateRetroOutput(output({ text, factIds: ["F1"] }), constraints)).toEqual({
        ok: false,
        reason: "forbidden_name",
      });
    }
  });

  it("두 글자 미만 이름과 사실 문장에 이미 있는 이름은 검사하지 않는다", () => {
    const result = validateRetroOutput(
      output({ text: "api 연동을 하며 json 처리에서 배운 점은 무엇인가요?", factIds: ["F1"] }),
      constraints,
    );
    expect(result.ok).toBe(true);
  });
});
