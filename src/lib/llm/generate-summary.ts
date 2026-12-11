import { mapWithConcurrency } from "@/lib/github/fetch-commit-details";
import {
  type SummaryOutcome,
  type SummaryRequest,
  type SummaryResponse,
  TEAM_TARGET_ID,
} from "@/types/summary";
import { callWithValidation } from "./call-with-validation";
import type { LlmCall, LlmRequest } from "./client";
import {
  MEMBER_SUMMARY_MAX_SENTENCES,
  MEMBER_SUMMARY_SYSTEM_PROMPT,
  TEAM_SUMMARY_MAX_SENTENCES,
  TEAM_SUMMARY_SYSTEM_PROMPT,
  buildMemberSummaryPrompt,
  buildTeamSummaryPrompt,
  memberAllowedNumbers,
  teamAllowedNumbers,
} from "./summary-prompt";
import { type SummaryConstraints, validateSummaryOutput } from "./summary-output";

const MAX_OUTPUT_TOKENS = 4_000;
const SUMMARY_CONCURRENCY = 2;

interface SummaryTask {
  targetId: string;
  request: LlmRequest;
  constraints: SummaryConstraints;
}

async function runTask(call: LlmCall, task: SummaryTask): Promise<SummaryOutcome> {
  const result = await callWithValidation(
    call,
    task.request,
    (text) => validateSummaryOutput(text, task.constraints),
    "summary",
  );
  return result.ok
    ? { targetId: task.targetId, status: "ok", sentences: result.value }
    : { targetId: task.targetId, status: "failed", error: result.error };
}

/**
 * 팀 요약과 팀원별 요약을 만든다. 요약마다 따로 검증하고, 실패한 요약만 실패로 표시한다.
 * 설정·인증·한도 오류가 나면 전체를 중단한다.
 */
export async function generateSummaries(
  call: LlmCall,
  { team, members, scopes }: SummaryRequest,
): Promise<SummaryResponse> {
  const tasks: SummaryTask[] = [
    {
      targetId: TEAM_TARGET_ID,
      request: {
        system: TEAM_SUMMARY_SYSTEM_PROMPT,
        user: buildTeamSummaryPrompt(team, scopes),
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      constraints: {
        maxSentences: TEAM_SUMMARY_MAX_SENTENCES,
        evidenceIds: new Set(team.evidence.map((item) => item.localId)),
        allowedNumbers: teamAllowedNumbers(team, scopes),
      },
    },
    ...members.map((member) => ({
      targetId: member.memberId,
      request: {
        system: MEMBER_SUMMARY_SYSTEM_PROMPT,
        user: buildMemberSummaryPrompt(member, scopes),
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      constraints: {
        maxSentences: MEMBER_SUMMARY_MAX_SENTENCES,
        evidenceIds: new Set(member.evidence.map((item) => item.localId)),
        allowedNumbers: memberAllowedNumbers(member, scopes),
      },
    })),
  ];

  const [teamOutcome, ...memberOutcomes] = await mapWithConcurrency(
    tasks,
    SUMMARY_CONCURRENCY,
    (task) => runTask(call, task),
  );
  return { team: teamOutcome, members: memberOutcomes };
}
