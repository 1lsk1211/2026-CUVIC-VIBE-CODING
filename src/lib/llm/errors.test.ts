import { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { LlmError, toLlmError } from "./errors";

const now = new Date("2026-01-01T00:00:00Z");

function apiError(status: number, headers: Record<string, string> = {}) {
  return APIError.generate(status, undefined, "error", new Headers(headers));
}

describe("toLlmError", () => {
  it("429는 retry-after로 재시도 시각을 계산한다", () => {
    const error = toLlmError(apiError(429, { "retry-after": "30" }), now);
    expect(error.kind).toBe("rate_limited");
    expect(error.retryAt).toEqual(new Date("2026-01-01T00:00:30Z"));
  });

  it("401·403은 인증 오류다", () => {
    expect(toLlmError(apiError(401), now).kind).toBe("auth");
    expect(toLlmError(apiError(403), now).kind).toBe("auth");
  });

  it("5xx와 연결 실패는 서비스 연결 오류다", () => {
    expect(toLlmError(apiError(503), now).kind).toBe("unavailable");
    expect(toLlmError(new APIConnectionError({}), now).kind).toBe("unavailable");
  });

  it("이미 변환된 오류는 그대로 둔다", () => {
    const original = new LlmError("refused");
    expect(toLlmError(original, now)).toBe(original);
  });

  it("알 수 없는 값은 unknown이다", () => {
    expect(toLlmError("oops", now).kind).toBe("unknown");
  });
});
