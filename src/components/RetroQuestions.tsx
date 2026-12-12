"use client";

import { useMemo, useState } from "react";
import type { TruncatedScope } from "@/lib/analysis/analysis-scope";
import type { TeamRow } from "@/lib/analysis/apply-team-mapping";
import { buildRetroFacts } from "@/lib/analysis/build-retro-facts";
import type { ChartMember, MeetingAnalysis } from "@/lib/analysis/score-meetings";
import type { AnalyzeErrorResponse, EvidenceCatalog } from "@/types/github";
import type { RetroFact, RetroOutcome, RetroRequest, RetroResponse } from "@/types/retro";
import { describeApiError } from "./report-shared";
import { Avatar } from "./ui/Avatar";
import { Card } from "./ui/Card";
import { Skeleton } from "./ui/Skeleton";

type RetroState =
  | { status: "idle" }
  | { status: "loading"; mappingKey: string }
  | { status: "done"; mappingKey: string; response: RetroResponse; request: RetroRequest }
  | { status: "error"; mappingKey: string; message: string };

interface RetroQuestionsProps {
  rows: readonly TeamRow[];
  /** 차트에 나오는 팀원. 직접 추가한 팀원도 들어 있다. */
  members: readonly ChartMember[];
  catalog: EvidenceCatalog;
  scopes: readonly TruncatedScope[];
  /** 회의록 분석 결과. 없으면 GitHub 활동만 바탕으로 한다. */
  meeting: MeetingAnalysis | null;
  /** 현재 팀원 묶음과 회의록 분석 결과. 질문을 만든 뒤 바뀌면 질문을 다시 만들어야 한다. */
  mappingKey: string;
}

const FAILED_MESSAGE = "질문을 만들지 못했습니다. 잠시 후 다시 만들어 주세요.";

function Questions({
  outcome,
  facts,
}: {
  outcome: RetroOutcome | undefined;
  facts: readonly RetroFact[];
}) {
  if (!outcome || outcome.status === "failed") {
    return <p className="text-sm text-muted">{FAILED_MESSAGE}</p>;
  }
  return (
    <ol className="flex flex-col gap-3">
      {outcome.questions.map((question, index) => {
        // 사실 문장은 LLM 응답이 아니라 요청 때 코드가 만든 원문에서 붙인다.
        const basis = question.factIds.flatMap((id) => {
          const fact = facts.find((item) => item.id === id);
          return fact ? [fact.text] : [];
        });
        return (
          <li key={index} className="rounded-xl border border-line bg-surface p-3">
            <p className="text-sm font-medium leading-6">
              <span className="mr-1 text-muted">Q{index + 1}.</span>
              {question.text}
            </p>
            {basis.length > 0 && (
              <div className="mt-2 rounded-lg bg-surface-muted px-3 py-2 text-xs leading-5 text-muted">
                <span className="font-semibold">바탕이 된 기록</span>
                <ul className="mt-0.5 list-disc pl-4">
                  {basis.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** 버튼을 누르면 팀·팀원별 회고 질문을 만든다. 질문의 바탕이 되는 사실은 코드가 계산한다. */
export function RetroQuestions({
  rows,
  members,
  catalog,
  scopes,
  meeting,
  mappingKey,
}: RetroQuestionsProps) {
  const [state, setState] = useState<RetroState>({ status: "idle" });
  const request = useMemo(
    () => buildRetroFacts(rows, members, catalog, scopes, meeting),
    [rows, members, catalog, scopes, meeting],
  );

  const isStale = state.status !== "idle" && state.mappingKey !== mappingKey;
  const loading = state.status === "loading" && !isStale;
  const hasMembers = request.members.length > 0;

  async function generate() {
    const requested = request;
    const requestedKey = mappingKey;
    setState({ status: "loading", mappingKey: requestedKey });

    try {
      const response = await fetch("/api/retro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requested),
      });
      const body: unknown = await response.json();
      setState(
        response.ok
          ? {
              status: "done",
              mappingKey: requestedKey,
              response: body as RetroResponse,
              request: requested,
            }
          : {
              status: "error",
              mappingKey: requestedKey,
              message: describeApiError(body as AnalyzeErrorResponse),
            },
      );
    } catch {
      setState({
        status: "error",
        mappingKey: requestedKey,
        message: "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  const buttonLabel =
    state.status === "idle" ? "회고 질문 만들기" : isStale ? "질문 다시 만들기" : "질문 새로 만들기";

  return (
    <Card
      title="회고 질문"
      titleId="retro-questions-heading"
      badge={
        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-muted">
          LLM 생성
        </span>
      }
      actions={
        <button
          type="button"
          onClick={generate}
          disabled={loading || !hasMembers}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50"
        >
          {loading ? "질문 만드는 중…" : buttonLabel}
        </button>
      }
      description={
        <>
          팀 회고 대화를 시작하기 위한 질문이며, 평가나 판정이 아닙니다.{" "}
          {meeting ? "GitHub 기록과 분석한 회의록" : "GitHub에 남은 기록"}만 바탕으로 하므로
          조사·발표 준비처럼 기록에 남지 않은 일은 반영되지 않습니다.
          {!hasMembers && <span className="block">질문을 만들 팀원 활동이 없습니다.</span>}
        </>
      }
    >
      <div aria-live="polite">
        {loading && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              질문을 만드는 중입니다. 팀원 수에 따라 시간이 걸릴 수 있습니다.
            </p>
            <Skeleton className="h-24" />
            <div className="grid gap-3 md:grid-cols-2">
              <Skeleton className="h-28" />
              <Skeleton className="h-28" />
            </div>
          </div>
        )}
        {isStale && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            팀원 묶음이나 회의록 분석 결과가 바뀌어 질문을 다시 만들어야 합니다.
          </p>
        )}
        {!isStale && state.status === "error" && (
          <p
            role="alert"
            className="rounded-xl bg-red-100 px-4 py-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {state.message}
          </p>
        )}
      </div>

      {!isStale && state.status === "done" && (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl bg-surface-muted p-4">
            <h3 className="mb-2 text-sm font-semibold">팀이 함께 돌아볼 질문</h3>
            <Questions outcome={state.response.team} facts={state.request.team.facts} />
          </div>
          <ul className="grid gap-4 md:grid-cols-2">
            {state.request.members.map((member) => (
              <li key={member.memberId} className="rounded-xl bg-surface-muted p-4">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                  <Avatar name={member.displayName} />
                  <span className="min-w-0 truncate">{member.displayName}</span>
                  <span className="shrink-0 text-xs font-normal text-muted">본인에게 묻는 질문</span>
                </h3>
                <Questions
                  outcome={state.response.members.find(
                    (item) => item.targetId === member.memberId,
                  )}
                  facts={member.facts}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
