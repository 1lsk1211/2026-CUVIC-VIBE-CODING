"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { getTruncatedScopes, type TruncatedScope } from "@/lib/analysis/analysis-scope";
import {
  applyTeamMapping,
  parseTeamMapping,
  type TeamMapping,
} from "@/lib/analysis/apply-team-mapping";
import { isManualId } from "@/lib/analysis/build-meeting-request";
import { scoreTeamRows } from "@/lib/analysis/score-axes";
import {
  addMeetingAxis,
  type ChartMember,
  collectMeetingActivity,
  MEETING_AXIS_ID,
  type MeetingAnalysis,
} from "@/lib/analysis/score-meetings";
import { sumMemberMetrics } from "@/lib/analysis/team-totals";
import type { AnalyzeResponse, RepoRef } from "@/types/github";
import { ActivitySummary } from "./ActivitySummary";
import { AuthorStatsTable } from "./AuthorStatsTable";
import { EvidencePanel, type EvidenceRow } from "./EvidencePanel";
import { MeetingNotes } from "./MeetingNotes";
import { RetroQuestions } from "./RetroQuestions";
import {
  type CompareEntry,
  EVIDENCE_LABELS,
  type EvidenceSelection,
  formatNumber,
  MAX_COMPARE,
} from "./report-shared";
import { Card } from "./ui/Card";
import { StatTile } from "./ui/StatTile";

// 분석 결과가 나온 뒤에만 차트 라이브러리를 불러온다.
const RadarCards = dynamic(() => import("./RadarCards").then((module) => module.RadarCards), {
  ssr: false,
  loading: () => (
    <p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">
      차트를 불러오는 중입니다.
    </p>
  ),
});

function getStorageKey({ owner, name }: RepoRef): string {
  return `team-mapping:${owner}/${name}`.toLowerCase();
}

// 비공개 창 등에서는 저장소를 쓸 수 없으므로, 그때는 저장 없이 화면에서만 적용한다.
function loadMapping(repo: RepoRef): TeamMapping {
  try {
    return parseTeamMapping(localStorage.getItem(getStorageKey(repo)));
  } catch {
    return [];
  }
}

function saveMapping(repo: RepoRef, mapping: TeamMapping): void {
  try {
    localStorage.setItem(getStorageKey(repo), JSON.stringify(mapping));
  } catch {
    // 저장에 실패해도 현재 화면의 묶음은 유지한다.
  }
}

function describeTruncation(scopes: readonly TruncatedScope[]): string {
  const parts = scopes.map(
    ({ kind, collected, total }) =>
      `${EVIDENCE_LABELS[kind]} 전체 ${formatNumber(total)}개 중 최근 ${formatNumber(collected)}개`,
  );
  return `분석 범위 한도로 일부만 포함했습니다: ${parts.join(", ")}. 차트와 근거 모두 이 범위를 기준으로 합니다.`;
}

/** 회의 축의 출처와 축마다 다른 기준 인원을 설명한다. */
function describeMeetingAxis(
  { results }: MeetingAnalysis,
  githubCount: number,
  totalCount: number,
): string[] {
  const parsed = results.filter((result) => result.status === "ok").length;
  const source = `회의 축은 LLM이 회의록 ${formatNumber(results.length)}개 중 ${formatNumber(parsed)}개에서 추출한 항목 기준이며, 회의록을 자세히 쓸수록 건수가 많아질 수 있습니다.`;
  if (githubCount === totalCount) return [source];
  return [
    source,
    `회의 축은 직접 추가한 팀원을 포함한 ${formatNumber(totalCount)}명, 나머지 축은 GitHub 기록이 있는 ${formatNumber(githubCount)}명으로 나눈 몫을 기준으로 합니다.`,
  ];
}

export function ContributionReport({ result }: { result: AnalyzeResponse }) {
  const { activity } = result;
  // 이 컴포넌트는 분석 결과를 받은 뒤 브라우저에서만 렌더링된다.
  const [mapping, setMapping] = useState<TeamMapping>(() => loadMapping(result.repo));
  const [compare, setCompare] = useState<readonly CompareEntry[]>([]);
  const [selection, setSelection] = useState<EvidenceSelection | null>(null);
  const [meeting, setMeeting] = useState<MeetingAnalysis | null>(null);

  const rows = useMemo(() => applyTeamMapping(result.authors, mapping), [result.authors, mapping]);
  const scores = useMemo(() => scoreTeamRows(rows), [rows]);
  const totals = useMemo(() => sumMemberMetrics(rows), [rows]);
  const scopes = useMemo(() => getTruncatedScopes(result), [result]);

  const meetingActivity = useMemo(() => meeting && collectMeetingActivity(meeting), [meeting]);
  const chartMembers = useMemo<ChartMember[]>(
    () =>
      meeting && meetingActivity ? addMeetingAxis(scores, meeting.people, meetingActivity) : scores,
    [scores, meeting, meetingActivity],
  );
  // 요약과 질문을 만들 때 쓴 입력이 그대로인지 비교하는 값
  const inputKey = useMemo(() => JSON.stringify([mapping, meeting]), [mapping, meeting]);
  const manualMembers = chartMembers.filter((member) => isManualId(member.id));
  const chartNotes = meeting
    ? describeMeetingAxis(meeting, scores.length, chartMembers.length)
    : [];
  const evidenceRows: EvidenceRow[] = [...rows, ...manualMembers].map((row) => ({
    id: row.id,
    displayName: row.displayName,
    evidence: "evidence" in row ? row.evidence : null,
    meeting: meetingActivity?.get(row.id) ?? null,
  }));

  // 묶기로 사라진 행은 선택에서 자동으로 빠진다.
  const activeCompare = compare.filter((entry) =>
    chartMembers.some((member) => member.id === entry.id),
  );
  const selectedRows = selection
    ? evidenceRows.filter((row) => selection.rowIds.includes(row.id))
    : [];
  // 회의록 입력이 바뀌어 회의 축이 사라지면 그 근거도 닫는다.
  const isAxisGone = selection?.axisId === MEETING_AXIS_ID && !meeting;
  const activeSelection = selectedRows.length > 0 && !isAxisGone ? selection : null;

  function updateMapping(next: TeamMapping) {
    setMapping(next);
    saveMapping(result.repo, next);
  }

  function toggleCompare(id: string) {
    if (activeCompare.some((entry) => entry.id === id)) {
      setCompare(activeCompare.filter((entry) => entry.id !== id));
      return;
    }
    if (activeCompare.length >= MAX_COMPARE) return;

    const usedSlots = new Set(activeCompare.map((entry) => entry.slot));
    const slot = Array.from({ length: MAX_COMPARE }, (_, index) => index).find(
      (candidate) => !usedSlots.has(candidate),
    );
    if (slot !== undefined) setCompare([...activeCompare, { id, slot }]);
  }

  function select(next: EvidenceSelection) {
    const isSame =
      activeSelection?.axisId === next.axisId &&
      activeSelection.rowIds.join() === next.rowIds.join();
    setSelection(isSame ? null : next);
  }

  const selectMember = (id: string) => select({ rowIds: [id], axisId: null });
  const selectAxis = (rowIds: string[], axisId: string) => select({ rowIds, axisId });

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold">
            {result.repo.owner}/{result.repo.name}
          </h2>
          {result.defaultBranch && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-muted">
              {result.defaultBranch} 브랜치
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <dl aria-label="팀원 합계" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {totals.map((metric) => (
              <StatTile key={metric.key} label={metric.label} value={metric.value} />
            ))}
          </dl>
          <p className="text-xs text-muted">
            팀원 합계입니다. AI·BOT 계정은 차트 비교와 같이 합계에서 제외했습니다.
          </p>
        </div>

        {scopes.length > 0 && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            {describeTruncation(scopes)}
          </p>
        )}

        <div className="flex flex-col gap-1 rounded-xl bg-surface-muted px-4 py-3 text-xs leading-5 text-muted">
          <p>
            커밋 {formatNumber(result.analyzedCommits)}개 중 {formatNumber(result.countedCommits)}
            개를 집계했습니다. 제외: 머지 커밋 {formatNumber(result.mergeCommits)}개, 생성 파일만
            바꿨거나 변경 파일이 없는 커밋 {formatNumber(result.commitsWithoutCountableFiles)}개,
            생성 파일 변경 {formatNumber(result.excludedFileChanges)}건(
            {formatNumber(result.excludedLines)}라인)
          </p>
          <p>
            수집한 활동: PR {formatNumber(activity.collectedPullRequests)}개, 리뷰{" "}
            {formatNumber(activity.collectedReviews)}개, 이슈{" "}
            {formatNumber(activity.collectedIssues)}개
          </p>
          {result.unattributedActivities > 0 && (
            <p>
              작성자 계정 정보가 없는 활동 {formatNumber(result.unattributedActivities)}건은
              작성자별 수치에 포함되지 않았습니다.
            </p>
          )}
          <p>
            위 합계는 GitHub에 기록된 활동만 반영합니다. 회의록을 분석하면 차트와 표에서 회의 수치를
            함께 볼 수 있습니다.
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <Card as="div">
          <p className="text-sm text-muted">집계할 활동이 없습니다.</p>
        </Card>
      ) : (
        <>
          <MeetingNotes rows={rows} repo={result.repo} onAnalysisChange={setMeeting} />

          {chartMembers.length > 0 && (
            <ActivitySummary
              rows={rows}
              members={chartMembers}
              catalog={result.evidenceCatalog}
              scopes={scopes}
              meeting={meeting}
              repo={result.repo}
              mappingKey={inputKey}
            />
          )}

          {chartMembers.length > 0 && (
            <RetroQuestions
              rows={rows}
              members={chartMembers}
              catalog={result.evidenceCatalog}
              scopes={scopes}
              meeting={meeting}
              mappingKey={inputKey}
            />
          )}

          <Card title="팀원별 활동" titleId="member-activity-heading">
            {chartMembers.length === 0 ? (
              <p className="text-sm text-muted">차트로 비교할 팀원 활동이 없습니다.</p>
            ) : (
              <RadarCards
                members={chartMembers}
                notes={chartNotes}
                compare={activeCompare}
                selection={activeSelection}
                onToggleCompare={toggleCompare}
                onSelectMember={selectMember}
                onSelectAxis={selectAxis}
              />
            )}
          </Card>

          {activeSelection && (
            <EvidencePanel
              rows={selectedRows}
              axisId={activeSelection.axisId}
              members={chartMembers}
              scores={scores}
              catalog={result.evidenceCatalog}
              repo={result.repo}
              scopes={scopes}
              onClose={() => setSelection(null)}
            />
          )}

          <AuthorStatsTable
            rows={rows}
            manualMembers={manualMembers}
            meetingActivity={meetingActivity}
            mapping={mapping}
            onMappingChange={updateMapping}
            selectedRowId={
              activeSelection?.axisId === null && activeSelection.rowIds.length === 1
                ? activeSelection.rowIds[0]
                : null
            }
            onSelectRow={selectMember}
          />
        </>
      )}
    </section>
  );
}
