import { APIConnectionError, APIError } from "@anthropic-ai/sdk";

export type LlmErrorKind =
  | "config"
  | "auth"
  | "rate_limited"
  | "unavailable"
  | "refused"
  | "invalid_output"
  | "unknown";

const MESSAGES: Record<LlmErrorKind, string> = {
  config: "서버에 LLM 설정(LLM_BASE_URL, LLM_API_KEY, LLM_MODEL)이 없습니다.",
  auth: "서버의 LLM API 키가 유효하지 않습니다.",
  rate_limited: "LLM API 요청 한도에 도달했습니다.",
  unavailable: "LLM 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  refused: "LLM이 이 회의록의 처리를 거절했습니다.",
  invalid_output: "LLM 응답이 형식에 맞지 않아 결과를 표시하지 않았습니다.",
  unknown: "LLM 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.",
};

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    readonly retryAt: Date | null = null,
  ) {
    super(MESSAGES[kind]);
    this.name = "LlmError";
  }
}

/** retry-after(초)가 있으면 재시도 시각을 계산한다. */
export function getLlmRetryAt(headers: Headers | undefined, now: Date): Date | null {
  const raw = headers?.get("retry-after");
  if (raw === null || raw === undefined) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? new Date(now.getTime() + seconds * 1000) : null;
}

/** SDK 오류를 사용자에게 안내할 수 있는 오류로 변환한다. 원본 오류는 노출하지 않는다. */
export function toLlmError(error: unknown, now: Date = new Date()): LlmError {
  if (error instanceof LlmError) return error;
  // APIConnectionError도 APIError를 상속하므로 먼저 확인한다.
  if (error instanceof APIConnectionError) return new LlmError("unavailable");
  if (!(error instanceof APIError)) return new LlmError("unknown");

  switch (error.status) {
    case 401:
    case 403:
      return new LlmError("auth");
    case 429:
      return new LlmError("rate_limited", getLlmRetryAt(error.headers, now));
    default:
      return error.status !== undefined && error.status >= 500
        ? new LlmError("unavailable")
        : new LlmError("unknown");
  }
}
