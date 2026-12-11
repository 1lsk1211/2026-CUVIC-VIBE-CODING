import Anthropic from "@anthropic-ai/sdk";
import { LlmError, toLlmError } from "./errors";

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens: number;
}

/** 프롬프트를 보내고 응답 텍스트를 받는다. 테스트에서는 가짜 구현으로 바꿔 끼운다. */
export type LlmCall = (request: LlmRequest) => Promise<string>;

/**
 * 서버 전용. NOVA API Gateway(Anthropic Messages 형식)를 호출한다.
 * 키는 env에서만 읽고 로그나 응답에 포함하지 않는다.
 */
export function createLlmCall(): LlmCall {
  const baseURL = process.env.LLM_BASE_URL;
  const authToken = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!baseURL || !authToken || !model) throw new LlmError("config");

  // 게이트웨이는 Authorization: Bearer 헤더로 인증한다.
  const client = new Anthropic({ baseURL, authToken, maxRetries: 1, timeout: 60_000 });

  return async ({ system, user, maxTokens }) => {
    try {
      const response = await client.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        // 회의록 정리는 단순 추출이라 낮은 effort로 충분하다.
        output_config: { effort: "low" },
      });

      if (response.stop_reason === "refusal") throw new LlmError("refused");
      // 출력이 잘리면 JSON이 깨지므로 형식 오류로 본다.
      if (response.stop_reason === "max_tokens") throw new LlmError("invalid_output");

      return response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
    } catch (error) {
      throw toLlmError(error);
    }
  };
}
