import { describe, expect, it } from "vitest";
import { describeApiError } from "./report-shared";

describe("describeApiError", () => {
  it("서버가 보낸 문구를 그대로 쓴다", () => {
    expect(describeApiError(404, { error: "레포를 찾을 수 없습니다." })).toBe(
      "레포를 찾을 수 없습니다.",
    );
  });

  it("재시도 시각이 있으면 함께 알린다", () => {
    const message = describeApiError(429, {
      error: "한도에 도달했습니다.",
      retryAt: "2026-01-01T00:00:00Z",
    });

    expect(message).toMatch(/^한도에 도달했습니다\. .+ 이후 다시 시도해 주세요\.$/);
  });

  it("방화벽의 429 응답은 error가 객체여도 문구로 안내한다", () => {
    const body = { error: { code: "429", message: "Too Many Requests", id: "icn1::test" } };

    expect(describeApiError(429, body)).toBe(
      "요청이 많아 잠시 제한되었습니다. 10분 뒤 다시 시도해 주세요.",
    );
  });

  it.each([null, "text", {}, { error: { code: "500" } }])("형식을 모르는 응답: %j", (body) => {
    expect(describeApiError(500, body)).toBe(
      "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
  });
});
