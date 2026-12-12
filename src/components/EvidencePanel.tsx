"use client";

import { useEffect, useRef, useState } from "react";
import type { TruncatedScope } from "@/lib/analysis/analysis-scope";
import { type ResolvedEvidence, resolveEvidence } from "@/lib/analysis/resolve-evidence";
import type { AxisScore, EvidenceKind, MemberScores } from "@/lib/analysis/score-axes";
import {
  type ChartMember,
  MEETING_AXIS_ID,
  MEETING_METRICS,
  type MeetingActivity,
  type MeetingItemRef,
  type MeetingRef,
} from "@/lib/analysis/score-meetings";
import type { AuthorEvidence, EvidenceCatalog, RepoRef, ReviewState } from "@/types/github";
import {
  describeRaw,
  describeShare,
  EVIDENCE_LABELS,
  formatNumber,
  MEETING_KIND_LABELS,
} from "./report-shared";

const PAGE_SIZE = 20;
const ALL_KINDS: EvidenceKind[] = ["commits", "pullRequests", "reviews", "issues"];

const REVIEW_STATE_LABELS: Record<ReviewState, string> = {
  APPROVED: "승인",
  CHANGES_REQUESTED: "변경 요청",
  COMMENTED: "코멘트",
  DISMISSED: "철회됨",
};

/** 근거를 보여 줄 대상. GitHub 기록이 없는 팀원은 evidence가 null이다. */
export interface EvidenceRow {
  id: string;
  displayName: string;
  evidence: AuthorEvidence | null;
  /** 회의록 분석 결과가 없으면 null이다. */
  meeting: MeetingActivity | null;
}

interface ListItem {
  key: string;
  url: string;
  title: string;
  date: string | null;
  meta: string;
}

function toListItems(resolved: ResolvedEvidence, kind: EvidenceKind): ListItem[] {
  switch (kind) {
    case "commits":
      return resolved.commits.map((item) => ({
        ...item,
        key: item.id,
        meta: item.id.slice(0, 7),
      }));
    case "pullRequests":
      return resolved.pullRequests.map((item) => ({
        ...item,
        key: String(item.id),
        meta: `#${item.id}`,
      }));
    case "issues":
      return resolved.issues.map((item) => ({
        ...item,
        key: String(item.id),
        meta: `#${item.id}`,
      }));
    case "reviews":
      return resolved.reviews.map((item) => ({
        ...item,
        key: item.id,
        meta: `PR #${item.pullNumber} · ${REVIEW_STATE_LABELS[item.state]}`,
      }));
  }
}

function describeScope(kind: EvidenceKind, scopes: readonly TruncatedScope[]): string | null {
  if (kind === "reviews") {
    return scopes.some((scope) => scope.kind === "pullRequests")
      ? "분석 범위 한도로 수집된 PR에 달린 리뷰만 포함합니다."
      : null;
  }
  const scope = scopes.find((item) => item.kind === kind);
  return scope
    ? `분석 범위 한도로 전체 ${formatNumber(scope.total)}개 중 최근 ${formatNumber(scope.collected)}개 범위만 포함합니다.`
    : null;
}

function EvidenceSection({
  heading,
  emptyLabel,
  scopeNote,
  items,
}: {
  heading: string;
  emptyLabel: string;
  scopeNote: string | null;
  items: readonly ListItem[];
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);

  return (
    <div>
      <h4 className="text-sm font-medium">
        {heading} ({formatNumber(items.length)}건)
      </h4>
      {scopeNote && <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{scopeNote}</p>}
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          수집 범위에서 확인된 {emptyLabel} 없음
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
          {items.slice(0, visible).map((item) => (
            <li key={item.key} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
              <time className="text-xs whitespace-nowrap text-neutral-500 tabular-nums">
                {item.date ? new Date(item.date).toLocaleDateString("ko-KR") : "날짜 없음"}
              </time>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 break-words text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
              >
                {item.title}
                <span className="sr-only"> (새 탭에서 열림)</span>
              </a>
              <span className="text-xs text-neutral-500">{item.meta}</span>
            </li>
          ))}
        </ul>
      )}
      {items.length > visible && (
        <button
          type="button"
          onClick={() => setVisible(visible + PAGE_SIZE)}
          className="mt-1 text-sm text-blue-700 underline underline-offset-2 dark:text-blue-400"
        >
          {PAGE_SIZE}개 더 보기 ({formatNumber(items.length - visible)}개 남음)
        </button>
      )}
    </div>
  );
}

function MeetingSection({
  label,
  items,
}: {
  label: string;
  items: readonly (MeetingRef | MeetingItemRef)[];
}) {
  return (
    <div>
      <h4 className="text-sm font-medium">
        {label} ({formatNumber(items.length)}건)
      </h4>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-muted">분석한 회의록에서 확인된 기록 없음</p>
      ) : (
        <ul className="mt-1 divide-y divide-line text-sm">
          {items.map((entry, index) => (
            <li key={index} className="py-2">
              <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                <span>{entry.date ?? "날짜 없음"}</span>
                <span className="min-w-0 break-words">{entry.title}</span>
                {"item" in entry && <span>{MEETING_KIND_LABELS[entry.item.kind]}</span>}
              </p>
              {"item" in entry && (
                <>
                  <p className="mt-0.5 leading-6">{entry.item.summary}</p>
                  <ul className="mt-1 rounded-lg bg-surface-muted px-3 py-2 text-xs leading-5 text-muted">
                    {entry.item.evidence.map((line) => (
                      <li key={line.line} className="break-words">
                        <span className="mr-2 font-medium">원문 {line.line}번째 줄</span>
                        {line.text}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RowEvidence({
  row,
  member,
  axis,
  axisId,
  catalog,
  repo,
  scopes,
}: {
  row: EvidenceRow;
  member: ChartMember | undefined;
  /** 고른 GitHub 축. 전체 근거나 회의 축이면 null이다. */
  axis: AxisScore | null;
  axisId: string | null;
  catalog: EvidenceCatalog;
  repo: RepoRef;
  scopes: readonly TruncatedScope[];
}) {
  const chartAxis = member?.axes.find((item) => item.axisId === axisId);
  const showGitHub = axisId !== MEETING_AXIS_ID;
  const showMeeting = axisId === null || axisId === MEETING_AXIS_ID;
  const resolved = row.evidence && resolveEvidence(row.evidence, catalog, repo);
  const kinds = axis?.evidenceKinds ?? ALL_KINDS;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="font-medium">
          {row.displayName} · {chartAxis ? `${chartAxis.label} 근거` : "전체 근거"}
        </h3>
        {chartAxis && chartAxis.raw.length > 0 && (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {describeRaw(chartAxis)} · {describeShare(chartAxis)}
          </p>
        )}
      </div>
      {showGitHub && !resolved && (
        <p className="text-sm text-muted">
          직접 추가한 팀원이라 연결된 GitHub 기록이 없습니다.
        </p>
      )}
      {showGitHub && resolved && kinds.map((kind) => {
        // 변경 라인처럼 같은 목록을 근거로 쓰는 지표도 제목에 함께 밝힌다.
        const metricLabels = axis?.raw
          .filter((metric) => metric.evidence === kind)
          .map((metric) => metric.label);
        return (
          <EvidenceSection
            key={`${row.id}:${axis?.axisId ?? "all"}:${kind}`}
            heading={metricLabels?.join(" · ") ?? EVIDENCE_LABELS[kind]}
            emptyLabel={EVIDENCE_LABELS[kind]}
            scopeNote={describeScope(kind, scopes)}
            items={toListItems(resolved, kind)}
          />
        );
      })}
      {showMeeting &&
        row.meeting &&
        MEETING_METRICS.map(({ key, label }) => (
          <MeetingSection key={key} label={label} items={row.meeting?.[key] ?? []} />
        ))}
    </div>
  );
}

export function EvidencePanel({
  rows,
  axisId,
  members,
  scores,
  catalog,
  repo,
  scopes,
  onClose,
}: {
  rows: readonly EvidenceRow[];
  axisId: string | null;
  members: readonly ChartMember[];
  scores: readonly MemberScores[];
  catalog: EvidenceCatalog;
  repo: RepoRef;
  scopes: readonly TruncatedScope[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const selectionKey = `${rows.map((row) => row.id).join()}|${axisId}`;

  // 표에서 이름을 눌렀을 때도 패널이 보이도록 한다.
  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectionKey]);

  const axisOf = (row: EvidenceRow) =>
    scores
      .find((member) => member.id === row.id)
      ?.axes.find((axis) => axis.axisId === axisId) ?? null;

  return (
    <section
      ref={panelRef}
      aria-label="수치의 근거"
      className="rounded-2xl border border-line bg-surface p-5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">수치의 근거</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-blue-700 underline underline-offset-2 dark:text-blue-400"
        >
          닫기
        </button>
      </div>
      <div className="mt-3 flex flex-col gap-6">
        {rows.map((row) => (
          <RowEvidence
            key={row.id}
            row={row}
            member={members.find((member) => member.id === row.id)}
            axis={axisOf(row)}
            axisId={axisId}
            catalog={catalog}
            repo={repo}
            scopes={scopes}
          />
        ))}
      </div>
    </section>
  );
}
