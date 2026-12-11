import { describe, expect, it } from "vitest";
import { type SummaryConstraints, validateSummaryOutput } from "./summary-output";

const constraints: SummaryConstraints = {
  maxBlocks: 2,
  evidenceIds: new Set(["C1", "P1"]),
  allowedNumbers: [12, 340, "fix: 로그인 오류 2건"],
};

interface Block {
  topic: string;
  text: string;
  evidence: string[];
}

function output(...blocks: Block[]) {
  return JSON.stringify({ blocks });
}

function block(overrides: Partial<Block> = {}): Block {
  return { topic: "로그인", text: "로그인 기능을 만들었다.", evidence: ["C1"], ...overrides };
}

describe("validateSummaryOutput", () => {
  it("입력 숫자와 근거 ID만 쓴 블록을 통과시키고, 공백과 중복 근거를 정리한다", () => {
    const result = validateSummaryOutput(
      output(
        block({ topic: " 로그인 화면 ", text: " 커밋 12개로 화면을 만들었다. ", evidence: ["C1", "C1"] }),
        block({ topic: "오류 수정", text: "로그인 오류 2건을 고쳤다.", evidence: ["P1"] }),
      ),
      constraints,
    );

    expect(result).toEqual({
      ok: true,
      value: [
        { topic: "로그인 화면", text: "커밋 12개로 화면을 만들었다.", evidence: ["C1"] },
        { topic: "오류 수정", text: "로그인 오류 2건을 고쳤다.", evidence: ["P1"] },
      ],
    });
  });

  it("단락에 입력에 없는 숫자가 있으면 거부한다", () => {
    const result = validateSummaryOutput(output(block({ text: "커밋 24개를 남겼다." })), constraints);
    expect(result).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("주제 제목의 숫자도 검사한다", () => {
    const result = validateSummaryOutput(output(block({ topic: "3차 개선" })), constraints);
    expect(result).toEqual({ ok: false, reason: "unknown_number" });
  });

  it("다른 사람의 근거 ID를 가리키면 거부한다", () => {
    const result = validateSummaryOutput(output(block({ evidence: ["C9"] })), constraints);
    expect(result).toEqual({ ok: false, reason: "unknown_evidence" });
  });

  it("근거 ID가 없거나 주제 제목이 비었으면 거부한다", () => {
    expect(validateSummaryOutput(output(block({ evidence: [] })), constraints)).toEqual({
      ok: false,
      reason: "schema",
    });
    expect(validateSummaryOutput(output(block({ topic: "  " })), constraints)).toEqual({
      ok: false,
      reason: "schema",
    });
  });

  it("이전 문장 형식 응답은 거부한다", () => {
    const old = JSON.stringify({ sentences: [{ text: "작업했다.", evidence: ["C1"] }] });
    expect(validateSummaryOutput(old, constraints)).toEqual({ ok: false, reason: "schema" });
  });

  it("블록 수가 제한을 넘으면 앞 블록만 쓰고, 잘려 나간 블록은 검증하지 않는다", () => {
    const result = validateSummaryOutput(
      output(
        block({ topic: "첫째" }),
        block({ topic: "둘째", evidence: ["P1"] }),
        block({ topic: "셋째", text: "커밋 99개를 남겼다." }),
      ),
      constraints,
    );
    expect(result.ok && result.value.map((item) => item.topic)).toEqual(["첫째", "둘째"]);
  });
});
