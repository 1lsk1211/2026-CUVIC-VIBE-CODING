import { mapWithConcurrency } from "@/lib/github/fetch-commit-details";
import type { RetroOutcome, RetroRequest, RetroResponse } from "@/types/retro";
import { TEAM_TARGET_ID } from "@/types/summary";
import { callWithValidation } from "./call-with-validation";
import type { LlmCall, LlmRequest } from "./client";
import {
  MEMBER_RETRO_MAX_QUESTIONS,
  MEMBER_RETRO_SYSTEM_PROMPT,
  TEAM_RETRO_MAX_QUESTIONS,
  TEAM_RETRO_SYSTEM_PROMPT,
  buildMemberRetroPrompt,
  buildTeamRetroPrompt,
} from "./retro-prompt";
import { type RetroConstraints, validateRetroOutput } from "./retro-output";

const MAX_OUTPUT_TOKENS = 2_000;
const RETRO_CONCURRENCY = 2;

interface RetroTask {
  targetId: string;
  request: LlmRequest;
  constraints: RetroConstraints;
}

async function runTask(call: LlmCall, task: RetroTask): Promise<RetroOutcome> {
  const result = await callWithValidation(
    call,
    task.request,
    (text) => validateRetroOutput(text, task.constraints),
    "retro",
  );
  return result.ok
    ? { targetId: task.targetId, status: "ok", questions: result.value }
    : { targetId: task.targetId, status: "failed", error: result.error };
}

/**
 * 팀 회고 질문과 팀원별 회고 질문을 만든다. 대상마다 따로 검증하고, 실패한 대상만 실패로 표시한다.
 * 팀 질문에는 어떤 팀원 이름도, 팀원 질문에는 다른 팀원 이름도 들어가면 안 된다.
 * 설정·인증·한도 오류가 나면 전체를 중단한다.
 */
export async function generateRetroQuestions(
  call: LlmCall,
  { team, members }: RetroRequest,
): Promise<RetroResponse> {
  const allNames = members.flatMap((member) => member.names);

  const tasks: RetroTask[] = [
    {
      targetId: TEAM_TARGET_ID,
      request: {
        system: TEAM_RETRO_SYSTEM_PROMPT,
        user: buildTeamRetroPrompt(team.facts),
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      constraints: {
        maxQuestions: TEAM_RETRO_MAX_QUESTIONS,
        facts: team.facts,
        forbiddenNames: allNames,
      },
    },
    ...members.map((member) => ({
      targetId: member.memberId,
      request: {
        system: MEMBER_RETRO_SYSTEM_PROMPT,
        user: buildMemberRetroPrompt(member.facts),
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      constraints: {
        maxQuestions: MEMBER_RETRO_MAX_QUESTIONS,
        facts: member.facts,
        forbiddenNames: members
          .filter((other) => other.memberId !== member.memberId)
          .flatMap((other) => other.names),
      },
    })),
  ];

  const [teamOutcome, ...memberOutcomes] = await mapWithConcurrency(
    tasks,
    RETRO_CONCURRENCY,
    (task) => runTask(call, task),
  );
  return { team: teamOutcome, members: memberOutcomes };
}
