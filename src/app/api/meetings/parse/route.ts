import { z } from "zod";
import { createLlmCall } from "@/lib/llm/client";
import { type LlmErrorKind, toLlmError } from "@/lib/llm/errors";
import { parseMeetingNotes } from "@/lib/llm/parse-meeting";
import type { AnalyzeErrorResponse } from "@/types/github";
import type { MeetingParseResponse } from "@/types/meeting";

const requestSchema = z.object({
  members: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        names: z.array(z.string().min(1).max(100)).min(1).max(10),
      }),
    )
    .min(1)
    .max(30),
  notes: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        title: z.string().max(200),
        text: z.string().min(1).max(30_000),
      }),
    )
    .min(1)
    .max(10),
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
    return errorResponse(400, {
      error: "팀원 목록과 회의록(최대 10개, 각 30,000자 이하)을 입력해 주세요.",
    });
  }

  try {
    const call = createLlmCall();
    const results = await parseMeetingNotes(call, body.data.members, body.data.notes);
    const response: MeetingParseResponse = { results };
    return Response.json(response);
  } catch (error) {
    const llmError = toLlmError(error);
    // 원본 오류 객체에는 요청 헤더가 들어 있을 수 있어 종류만 기록한다.
    console.error(`[meetings/parse] LLM 요청 실패: ${llmError.kind}`);
    return errorResponse(STATUS_BY_KIND[llmError.kind], {
      error: llmError.message,
      ...(llmError.retryAt && { retryAt: llmError.retryAt.toISOString() }),
    });
  }
}
