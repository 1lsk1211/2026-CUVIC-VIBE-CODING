import { z } from "zod";
import type { RetroFact, RetroQuestion } from "@/types/retro";
import type { Validation } from "./call-with-validation";
import { extractJsonObject } from "./meeting-output";
import { findUnknownNumbers } from "./verify-numbers";

/** 이보다 짧은 이름은 일반 단어와 겹치기 쉬워 검사하지 않는다. */
const MIN_NAME_LENGTH = 2;

const outputSchema = z.object({
  questions: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(300),
        factIds: z.array(z.string()).min(1).max(10),
      }),
    )
    .min(1),
});

export interface RetroConstraints {
  maxQuestions: number;
  /** 이 대상의 사실. ID 검사와 허용 숫자에 쓴다. */
  facts: readonly RetroFact[];
  /** 질문에 들어가면 안 되는 이름 */
  forbiddenNames: readonly string[];
}

function containsName(text: string, names: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return names.some(
    (name) => name.trim().length >= MIN_NAME_LENGTH && lower.includes(name.trim().toLowerCase()),
  );
}

/**
 * 회고 질문 응답을 검증한다. 스키마 → 사실 ID → 숫자 → 이름 순으로 확인하고,
 * 하나라도 어긋나면 전체를 거부한다 (CLAUDE.md 규칙 3).
 */
export function validateRetroOutput(
  text: string,
  { maxQuestions, facts, forbiddenNames }: RetroConstraints,
): Validation<RetroQuestion[]> {
  const parsed = outputSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) return { ok: false, reason: "schema" };
  // 질문 수 제한은 화면 길이를 위한 것이라 거부하지 않고 앞 질문만 쓴다.
  const questions = parsed.data.questions.slice(0, maxQuestions);

  const factIds = new Set(facts.map((fact) => fact.id));
  if (questions.some((question) => question.factIds.some((id) => !factIds.has(id)))) {
    return { ok: false, reason: "unknown_fact" };
  }

  const allowedNumbers = facts.map((fact) => fact.text);
  if (questions.some((question) => findUnknownNumbers(question.text, allowedNumbers).length > 0)) {
    return { ok: false, reason: "unknown_number" };
  }

  // 사실 문장에 이미 있는 이름은 작업 제목을 옮긴 것일 수 있어 검사하지 않는다 (예: 아이디가 "api").
  const factText = allowedNumbers.join("\n");
  const names = forbiddenNames.filter((name) => !containsName(factText, [name]));
  if (questions.some((question) => containsName(question.text, names))) {
    return { ok: false, reason: "forbidden_name" };
  }

  return {
    ok: true,
    value: questions.map((question) => ({
      text: question.text,
      factIds: [...new Set(question.factIds)],
    })),
  };
}
