import { z } from "zod";
import type { SummarySentence } from "@/types/summary";
import type { Validation } from "./call-with-validation";
import { extractJsonObject } from "./meeting-output";
import { findUnknownNumbers } from "./verify-numbers";

const outputSchema = z.object({
  sentences: z
    .array(
      z.object({
        text: z.string().min(1).max(300),
        evidence: z.array(z.string()).min(1).max(10),
      }),
    )
    .min(1),
});

export interface SummaryConstraints {
  maxSentences: number;
  /** 이 요약에서 가리킬 수 있는 근거 localId */
  evidenceIds: ReadonlySet<string>;
  /** 이 요약에 쓸 수 있는 숫자, 또는 숫자를 꺼낼 원문 */
  allowedNumbers: readonly (number | string)[];
}

/**
 * 요약 응답을 검증한다. 스키마 → 근거 ID → 숫자 순으로 확인하고,
 * 하나라도 어긋나면 전체를 거부한다 (CLAUDE.md 규칙 3, 4).
 */
export function validateSummaryOutput(
  text: string,
  { maxSentences, evidenceIds, allowedNumbers }: SummaryConstraints,
): Validation<SummarySentence[]> {
  const parsed = outputSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) return { ok: false, reason: "schema" };
  // 문장 수 제한은 화면 길이를 위한 것이라 거부하지 않고 앞 문장만 쓴다. 문장마다 따로 검증한다.
  const sentences = parsed.data.sentences.slice(0, maxSentences);

  const ids = sentences.flatMap((sentence) => sentence.evidence);
  if (ids.some((id) => !evidenceIds.has(id))) return { ok: false, reason: "unknown_evidence" };

  if (sentences.some((sentence) => findUnknownNumbers(sentence.text, allowedNumbers).length > 0)) {
    return { ok: false, reason: "unknown_number" };
  }

  return {
    ok: true,
    value: sentences.map((sentence) => ({
      text: sentence.text.trim(),
      evidence: [...new Set(sentence.evidence)],
    })),
  };
}
