import type { LlmCall, LlmRequest } from "./client";
import { LlmError, type LlmErrorKind, toLlmError } from "./errors";

/** 형식 오류일 때 다시 요청하는 횟수 (CLAUDE.md 규칙 3) */
export const MAX_FORMAT_RETRIES = 1;

/** 다른 요청도 똑같이 실패하므로 전체를 중단해야 하는 오류 */
const FATAL_KINDS: readonly LlmErrorKind[] = ["config", "auth", "rate_limited"];

export type Validation<T> = { ok: true; value: T } | { ok: false; reason: string };

export type ValidatedResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * LLM을 호출하고 응답을 검증한다. 검증에 실패하면 1회 다시 요청하고, 그래도 실패하면
 * 오류 메시지를 돌려준다. 설정·인증·한도 오류는 그대로 던진다.
 * @param label 로그에 남길 작업 이름. 응답 원문에는 입력 내용이 들어 있어 사유만 기록한다.
 */
export async function callWithValidation<T>(
  call: LlmCall,
  request: LlmRequest,
  validate: (text: string) => Validation<T>,
  label: string,
): Promise<ValidatedResult<T>> {
  try {
    for (let attempt = 0; attempt <= MAX_FORMAT_RETRIES; attempt++) {
      const result = validate(await call(request));
      if (result.ok) return result;
      console.warn(`[${label}] 응답 검증 실패 (${result.reason}), 시도 ${attempt + 1}`);
    }
    throw new LlmError("invalid_output");
  } catch (error) {
    const llmError = toLlmError(error);
    if (FATAL_KINDS.includes(llmError.kind)) throw llmError;
    return { ok: false, error: llmError.message };
  }
}
