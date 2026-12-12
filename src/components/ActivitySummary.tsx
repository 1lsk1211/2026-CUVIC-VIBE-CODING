"use client";

import { useMemo, useState } from "react";
import type { TruncatedScope } from "@/lib/analysis/analysis-scope";
import type { TeamRow } from "@/lib/analysis/apply-team-mapping";
import { buildSummaryInput, type SummaryEvidenceRef } from "@/lib/analysis/build-summary-input";
import { linkSummaryEvidence } from "@/lib/analysis/link-summary-evidence";
import type { ChartMember, MeetingAnalysis } from "@/lib/analysis/score-meetings";
import type { AnalyzeErrorResponse, EvidenceCatalog, RepoRef } from "@/types/github";
import type { SummaryBlock, SummaryOutcome, SummaryResponse } from "@/types/summary";
import { describeApiError } from "./report-shared";
import { Avatar } from "./ui/Avatar";
import { Card } from "./ui/Card";
import { EvidenceChip, MeetingChip } from "./ui/EvidenceChip";
import { Skeleton } from "./ui/Skeleton";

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
  /** 차트에 나오는 팀원. 직접 추가한 팀원도 들어 있다. */
  members: readonly ChartMember[];
  catalog: EvidenceCatalog;
  scopes: readonly TruncatedScope[];
  repo: RepoRef;
  /** 회의록 분석 결과. 없으면 GitHub 활동만 요약한다. */
  meeting: MeetingAnalysis | null;
  /** 현재 팀원 묶음과 회의록 분석 결과. 요약을 만든 뒤 바뀌면 요약을 다시 만들어야 한다. */
  mappingKey: string;
}

const FAILED_MESSAGE = "요약을 만들지 못했습니다. 아래 차트와 표의 수치를 참고해 주세요.";

function BlockEvidence({
  links,
}: {
  links: ReturnType<typeof linkSummaryEvidence>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = links.find((link) => link.kind === "meetings" && link.localId === openId);

  return (
    <>
      <div className="mt-2 flex flex-wrap gap-1">
        {links.map((link) =>
          link.kind === "meetings" ? (
            <MeetingChip
              key={link.localId}
              label={link.label}
              title={link.entry.item.summary}
              expanded={openId === link.localId}
              onToggle={() => setOpenId(openId === link.localId ? null : link.localId)}
            />
          ) : (
            <EvidenceChip
              key={link.localId}
              kind={link.kind}
              href={link.url}
              label={link.label}
              title={link.title}
            />
          ),
        )}
      </div>
      {open?.kind === "meetings" && (
        <div className="mt-2 rounded-lg bg-surface-muted px-3 py-2 text-xs leading-5 text-muted">
          <p className="font-semibold">
            {open.entry.title} · {open.entry.date ?? "날짜 없음"}
          </p>
          <ul>
            {open.entry.item.evidence.map((line) => (
              <li key={line.line} className="break-words">
                <span className="mr-2 font-medium">원문 {line.line}번째 줄</span>
                {line.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function Blocks({
  blocks,
  refs,
  catalog,
  repo,
}: {
  blocks: readonly SummaryBlock[];
  refs: Record<string, SummaryEvidenceRef>;
  catalog: EvidenceCatalog;
  repo: RepoRef;
}) {
  return (
    <ul className="flex flex-col gap-3">
      {blocks.map((block, index) => (
        <li key={index} className="rounded-xl border border-line bg-surface p-3">
          <h4 className="text-sm font-semibold">{block.topic}</h4>
          <p className="mt-1 text-sm leading-6">{block.text}</p>
          <BlockEvidence links={linkSummaryEvidence(block.evidence, refs, catalog, repo)} />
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
      <p className="text-sm text-muted">요약할 작업 내용이 기록에서 확인되지 않아 요약하지 않았습니다.</p>
    );
  }
  if (outcome.status === "failed") {
    return <p className="text-sm text-muted">{FAILED_MESSAGE}</p>;
  }
  return <Blocks blocks={outcome.blocks} refs={refs} catalog={catalog} repo={repo} />;
}

/** 버튼을 누르면 팀·팀원별 활동 요약을 만든다. 수치는 계산하지 않고 이미 집계된 값을 넘긴다. */
export function ActivitySummary({
  rows,
  members,
  catalog,
  scopes,
  repo,
  meeting,
  mappingKey,
}: ActivitySummaryProps) {
  const [state, setState] = useState<SummaryState>({ status: "idle" });
  const bundle = useMemo(
    () => buildSummaryInput(rows, members, catalog, scopes, meeting),
    [rows, members, catalog, scopes, meeting],
  );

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
    <Card
      title="활동 요약"
      titleId="activity-summary-heading"
      badge={
        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-muted">
          LLM 생성
        </span>
      }
      actions={
        <button
          type="button"
          onClick={generate}
          disabled={loading || !hasEvidence}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50"
        >
          {loading ? "요약 만드는 중…" : buttonLabel}
        </button>
      }
      description={
        <>
          LLM이 커밋·PR·이슈 제목{meeting && "과 회의록 항목"}을 바탕으로 작업 내용을 요약합니다. 수치는 위의 합계와 아래
          차트·표의 집계값을 참고하고, 근거 링크로 원문을 확인할 수 있습니다.
          {!hasEvidence && <span className="block">요약할 팀원 활동이 없습니다.</span>}
        </>
      }
    >
      <div aria-live="polite">
        {loading && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              요약을 만드는 중입니다. 팀원 수에 따라 시간이 걸릴 수 있습니다.
            </p>
            <Skeleton className="h-24" />
            <div className="grid gap-3 md:grid-cols-2">
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          </div>
        )}
        {isStale && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            팀원 묶음이나 회의록 분석 결과가 바뀌어 요약을 다시 만들어야 합니다.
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
              <li key={member.id} className="rounded-xl bg-surface-muted p-4">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                  <Avatar name={member.displayName} />
                  <span className="min-w-0 truncate">{member.displayName}</span>
                </h3>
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
    </Card>
  );
}
