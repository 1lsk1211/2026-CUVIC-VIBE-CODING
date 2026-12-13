import { z } from "zod";
import type { SummaryBlock } from "@/types/summary";
import type { Validation } from "./call-with-validation";
import { extractJsonObject } from "./meeting-output";
import { findUnknownNumbers } from "./verify-numbers";

/** 블록 하나에 보여 줄 근거 수. 넘으면 앞에서부터 이만큼만 쓴다. */
const MAX_BLOCK_EVIDENCE = 10;

const outputSchema = z.object({
  blocks: z
    .array(
      z.object({
        topic: z.string().trim().min(1).max(30),
        text: z.string().trim().min(1).max(400),
        evidence: z.array(z.string()).min(1).max(100),
      }),
    )
    .min(1),
});

export interface SummaryConstraints {
  maxBlocks: number;
  /** 이 요약에서 가리킬 수 있는 근거 localId */
  evidenceIds: ReadonlySet<string>;
  /** 이 요약에 쓸 수 있는 숫자, 또는 숫자를 꺼낼 원문 */
  allowedNumbers: readonly (number | string)[];
}

const isMeetingId = (id: string) => id.startsWith("M");

/**
 * 블록 수를 제한한다. 회의 블록은 커밋 블록 뒤에 오는 일이 많아 앞에서부터 자르면 빠지므로,
 * 남는 블록에 회의 근거가 없으면 잘릴 블록 중 첫 회의 블록을 마지막 자리에 둔다.
 */
function limitBlocks<T extends { evidence: string[] }>(blocks: readonly T[], max: number): T[] {
  const kept = blocks.slice(0, max);
  const hasMeeting = (block: T) => block.evidence.some(isMeetingId);
  const dropped = blocks.slice(max).find(hasMeeting);
  return dropped && !kept.some(hasMeeting) ? [...kept.slice(0, -1), dropped] : kept;
}

/**
 * 요약 응답을 검증한다. 스키마 → 근거 ID → 숫자(주제 제목과 단락 모두) 순으로 확인하고,
 * 하나라도 어긋나면 전체를 거부한다 (CLAUDE.md 규칙 3, 4).
 */
export function validateSummaryOutput(
  text: string,
  { maxBlocks, evidenceIds, allowedNumbers }: SummaryConstraints,
): Validation<SummaryBlock[]> {
  const parsed = outputSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) return { ok: false, reason: "schema" };
  // 블록 수 제한은 화면 길이를 위한 것이라 거부하지 않고 줄여서 쓴다. 블록마다 따로 검증한다.
  const blocks = limitBlocks(parsed.data.blocks, maxBlocks);

  const ids = blocks.flatMap((block) => block.evidence);
  if (ids.some((id) => !evidenceIds.has(id))) return { ok: false, reason: "unknown_evidence" };

  const hasUnknownNumber = blocks.some(
    (block) => findUnknownNumbers(`${block.topic} ${block.text}`, allowedNumbers).length > 0,
  );
  if (hasUnknownNumber) return { ok: false, reason: "unknown_number" };

  return {
    ok: true,
    value: blocks.map((block) => ({
      topic: block.topic,
      text: block.text,
      evidence: [...new Set(block.evidence)].slice(0, MAX_BLOCK_EVIDENCE),
    })),
  };
}
