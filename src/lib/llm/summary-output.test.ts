import { describe, expect, it } from "vitest";
import { type SummaryConstraints, validateSummaryOutput } from "./summary-output";

const constraints: SummaryConstraints = {
  maxSentences: 2,
  evidenceIds: new Set(["C1", "P1"]),
  allowedNumbers: [12, 340, "fix: 로그인 오류 2건"],
};

function output(...sentences: { text: string; evidence: string[] }[]) {
  return JSON.stringify({ sentences });
}

describe("validateSummaryOutput", () => {
  it("입력 숫자와 근거 ID만 쓴 요약을 통과시킨다", () => {
    const result = validateSummaryOutput(
      output(
        { text: " 커밋 12개로 로그인 기능을 만들었다. ", evidence: ["C1", "C1"] },
        { text: "로그인 오류 2건을 고쳤다.", evidence: ["P1"] },
      ),
      constraints,
    );

    expect(result).toEqual({
      ok: true,
      value: [
        { text: "커밋 12개로 로그인 기능을 만들었다.", evidence: ["C1"] },
        { text: "로그인 오류 2건을 고쳤다.", evidence: ["P1"] },
      ],
    });
  });

  it("입력에 없는 숫자가 있으면 거부한다", () => {
    const result = validateSummaryOutput(
      output({ text: "커밋 24개를 남겼다.", evidence: ["C1"] }),
      constraints,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("다른 사람의 근거 ID를 가리키면 거부한다", () => {
    const result = validateSummaryOutput(
      output({ text: "로그인 기능을 만들었다.", evidence: ["C9"] }),
      constraints,
    );
    expect(result).toEqual({ ok: false, reason: "unknown_evidence" });
  });

  it("근거 ID가 없는 문장은 거부한다", () => {
    const result = validateSummaryOutput(
      output({ text: "로그인 기능을 만들었다.", evidence: [] }),
      constraints,
    );
    expect(result).toEqual({ ok: false, reason: "schema" });
  });

  it("문장 수가 제한을 넘으면 앞 문장만 쓴다", () => {
    const result = validateSummaryOutput(
      output(
        { text: "첫 작업을 했다.", evidence: ["C1"] },
        { text: "둘째 작업을 했다.", evidence: ["P1"] },
        { text: "셋째 작업을 했다.", evidence: ["C1"] },
      ),
      constraints,
    );
    expect(result.ok && result.value.map((sentence) => sentence.text)).toEqual([
      "첫 작업을 했다.",
      "둘째 작업을 했다.",
    ]);
  });

  it("잘려 나간 문장은 쓰지 않으므로 검증하지 않는다", () => {
    const result = validateSummaryOutput(
      output(
        { text: "첫 작업을 했다.", evidence: ["C1"] },
        { text: "둘째 작업을 했다.", evidence: ["P1"] },
        { text: "커밋 99개를 남겼다.", evidence: ["C1"] },
      ),
      constraints,
    );
    expect(result.ok).toBe(true);
  });
});
