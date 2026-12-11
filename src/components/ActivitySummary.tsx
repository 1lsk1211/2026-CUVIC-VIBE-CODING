"use client";

import { useMemo, useState } from "react";
import type { TruncatedScope } from "@/lib/analysis/analysis-scope";
import type { TeamRow } from "@/lib/analysis/apply-team-mapping";
import { buildSummaryInput, type SummaryEvidenceRef } from "@/lib/analysis/build-summary-input";
import { linkSummaryEvidence } from "@/lib/analysis/link-summary-evidence";
import type { MemberScores } from "@/lib/analysis/score-axes";
import type { AnalyzeErrorResponse, EvidenceCatalog, RepoRef } from "@/types/github";
import type { SummaryOutcome, SummaryResponse, SummarySentence } from "@/types/summary";
import { describeApiError } from "./report-shared";

type SummaryState =
  | { status: "idle" }
  | { status: "loading"; mappingKey: string }
  | {
      status: "done";
      mappingKey: string;
      response: SummaryResponse;
      refs: Record<string, SummaryEvidenceRef>;
    }
  | { status: "error"; mappingKey: string; message: string };

interface ActivitySummaryProps {
  rows: readonly TeamRow[];
  scores: readonly MemberScores[];
  catalog: EvidenceCatalog;
  scopes: readonly TruncatedScope[];
  repo: RepoRef;
  /** 현재 팀원 묶음. 요약을 만든 뒤 바뀌면 요약을 다시 만들어야 한다. */
  mappingKey: string;
}

const FAILED_MESSAGE = "요약을 만들지 못했습니다. 아래 차트와 표의 수치를 참고해 주세요.";

function Sentences({
  sentences,
  refs,
  catalog,
  repo,
}: {
  sentences: readonly SummarySentence[];
  refs: Record<string, SummaryEvidenceRef>;
  catalog: EvidenceCatalog;
  repo: RepoRef;
}) {
  return (
    <ul className="flex flex-col gap-2 text-sm leading-6">
      {sentences.map((sentence, index) => (
        <li key={index}>
          {sentence.text}
          <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
            {linkSummaryEvidence(sentence.evidence, refs, catalog, repo).map((link) => (
              <a
                key={link.localId}
                href={link.url}
                target="_blank"
                rel="noreferrer"
                title={link.title}
                className="rounded border border-neutral-300 px-1.5 text-xs whitespace-nowrap text-blue-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-blue-400 dark:hover:bg-neutral-900"
              >
                {link.label}
                <span className="sr-only"> {link.title} (새 탭에서 열림)</span>
              </a>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

function OutcomeBody({
  outcome,
  refs,
  catalog,
  repo,
}: {
  outcome: SummaryOutcome | undefined;
  refs: Record<string, SummaryEvidenceRef>;
  catalog: EvidenceCatalog;
  repo: RepoRef;
}) {
  if (!outcome) {
    return (
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        수집 범위에서 확인된 기록이 없어 요약하지 않았습니다.
      </p>
    );
  }
  if (outcome.status === "failed") {
    return <p className="text-sm text-neutral-600 dark:text-neutral-400">{FAILED_MESSAGE}</p>;
  }
  return <Sentences sentences={outcome.sentences} refs={refs} catalog={catalog} repo={repo} />;
}

/** 버튼을 누르면 팀·팀원별 활동 요약을 만든다. 수치는 계산하지 않고 이미 집계된 값을 넘긴다. */
export function ActivitySummary({
  rows,
  scores,
  catalog,
  scopes,
  repo,
  mappingKey,
}: ActivitySummaryProps) {
  const [state, setState] = useState<SummaryState>({ status: "idle" });
  const bundle = useMemo(
    () => buildSummaryInput(rows, scores, catalog, scopes),
    [rows, scores, catalog, scopes],
  );

  const members = rows.filter((row) => row.kind === "member");
  const isStale = state.status !== "idle" && state.mappingKey !== mappingKey;
  const loading = state.status === "loading" && !isStale;

  async function generate() {
    const { request, refs } = bundle;
    const requestedKey = mappingKey;
    setState({ status: "loading", mappingKey: requestedKey });

    try {
      const response = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const body: unknown = await response.json();
      setState(
        response.ok
          ? { status: "done", mappingKey: requestedKey, response: body as SummaryResponse, refs }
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

  const hasEvidence = bundle.request.members.length > 0;
  const buttonLabel =
    state.status === "idle" ? "활동 요약 만들기" : isStale ? "요약 다시 만들기" : "요약 새로 만들기";

  return (
    <section aria-labelledby="activity-summary-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="activity-summary-heading" className="text-base font-semibold">
          활동 요약
        </h2>
        <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          LLM 생성
        </span>
      </div>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        LLM이 커밋·PR·이슈 제목을 바탕으로 작업 내용을 요약합니다. 수치는 아래에 표시된 집계값을
        참고하고, 근거 링크로 원문을 확인할 수 있습니다.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={generate}
          disabled={loading || !hasEvidence}
          className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {loading ? "요약 만드는 중…" : buttonLabel}
        </button>
        {!hasEvidence && (
          <span className="text-sm text-neutral-600 dark:text-neutral-400">
            요약할 팀원 활동이 없습니다.
          </span>
        )}
      </div>

      <div aria-live="polite">
        {loading && (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            요약을 만드는 중입니다. 팀원 수에 따라 시간이 걸릴 수 있습니다.
          </p>
        )}
        {isStale && (
          <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            팀원 묶음이 바뀌어 요약을 다시 만들어야 합니다.
          </p>
        )}
        {!isStale && state.status === "error" && (
          <p
            role="alert"
            className="rounded-lg bg-red-100 px-4 py-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {state.message}
          </p>
        )}
      </div>

      {!isStale && state.status === "done" && (
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <h3 className="mb-2 text-sm font-semibold">팀 전체</h3>
            <OutcomeBody
              outcome={state.response.team}
              refs={state.refs}
              catalog={catalog}
              repo={repo}
            />
          </div>
          <ul className="grid gap-4 md:grid-cols-2">
            {members.map((member) => (
              <li
                key={member.id}
                className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
              >
                <h3 className="mb-2 text-sm font-semibold">{member.displayName}</h3>
                <OutcomeBody
                  outcome={state.response.members.find((item) => item.targetId === member.id)}
                  refs={state.refs}
                  catalog={catalog}
                  repo={repo}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
