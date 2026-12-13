import { z } from "zod";
import { createLlmCall } from "@/lib/llm/client";
import { type LlmErrorKind, toLlmError } from "@/lib/llm/errors";
import { generateSummaries } from "@/lib/llm/generate-summary";
import type { AnalyzeErrorResponse } from "@/types/github";
import type { SummaryResponse } from "@/types/summary";

const metricSchema = z.object({
  label: z.string().min(1).max(30),
  value: z.number().finite().nonnegative(),
});

const evidenceSchema = z
  .array(
    z.object({
      localId: z.string().regex(/^[CPRIM]\d{1,5}$/),
      title: z.string().max(200),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable(),
    }),
  )
  .min(1)
  .max(100);

const requestSchema = z.object({
  team: z.object({
    memberCount: z.number().int().positive().max(50),
    totals: z.array(metricSchema).max(10),
    evidence: evidenceSchema,
  }),
  members: z
    .array(
      z.object({
        memberId: z.string().min(1).max(200),
        displayName: z.string().min(1).max(100),
        metrics: z.array(metricSchema).max(10),
        shares: z.array(metricSchema).max(10),
        evidence: evidenceSchema,
      }),
    )
    .min(1)
    .max(20),
  scopes: z
    .array(
      z.object({
        label: z.string().min(1).max(30),
        collected: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
      }),
    )
    .max(5),
});

const STATUS_BY_KIND: Record<LlmErrorKind, number> = {
  config: 500,
  auth: 500,
  rate_limited: 429,
  unavailable: 502,
  refused: 422,
  invalid_output: 502,
  unknown: 502,
};

function errorResponse(status: number, body: AnalyzeErrorResponse) {
  return Response.json(body, { status });
}

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return errorResponse(400, { error: "요약할 활동 데이터 형식이 올바르지 않습니다." });
  }

  try {
    const call = createLlmCall();
    const response: SummaryResponse = await generateSummaries(call, body.data);
    return Response.json(response);
  } catch (error) {
    const llmError = toLlmError(error);
    // 원본 오류 객체에는 요청 헤더가 들어 있을 수 있어 종류만 기록한다.
    console.error(`[summary] LLM 요청 실패: ${llmError.kind}`);
    return errorResponse(STATUS_BY_KIND[llmError.kind], {
      error: llmError.message,
      ...(llmError.retryAt && { retryAt: llmError.retryAt.toISOString() }),
    });
  }
}
