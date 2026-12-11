import { z } from "zod";
import { createLlmCall } from "@/lib/llm/client";
import { type LlmErrorKind, toLlmError } from "@/lib/llm/errors";
import { generateRetroQuestions } from "@/lib/llm/generate-retro";
import type { AnalyzeErrorResponse } from "@/types/github";
import type { RetroResponse } from "@/types/retro";

const factsSchema = (prefix: "T" | "F") =>
  z
    .array(
      z.object({
        id: z.string().regex(new RegExp(`^${prefix}\\d{1,2}$`)),
        text: z.string().min(1).max(500),
      }),
    )
    .min(1)
    .max(10);

const requestSchema = z.object({
  team: z.object({ facts: factsSchema("T") }),
  members: z
    .array(
      z.object({
        memberId: z.string().min(1).max(200),
        displayName: z.string().min(1).max(100),
        names: z.array(z.string().max(100)).max(20),
        facts: factsSchema("F"),
      }),
    )
    .min(1)
    .max(20),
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
    return errorResponse(400, { error: "회고 질문을 만들 활동 데이터 형식이 올바르지 않습니다." });
  }

  try {
    const call = createLlmCall();
    const response: RetroResponse = await generateRetroQuestions(call, body.data);
    return Response.json(response);
  } catch (error) {
    const llmError = toLlmError(error);
    // 원본 오류 객체에는 요청 헤더가 들어 있을 수 있어 종류만 기록한다.
    console.error(`[retro] LLM 요청 실패: ${llmError.kind}`);
    return errorResponse(STATUS_BY_KIND[llmError.kind], {
      error: llmError.message,
      ...(llmError.retryAt && { retryAt: llmError.retryAt.toISOString() }),
    });
  }
}
