import type { TeamRow } from "./apply-team-mapping";
import type { ScoreMetricKey } from "./score-axes";

export interface TeamMetric {
  key: ScoreMetricKey;
  label: string;
  value: number;
}

/** 합계를 보여 줄 지표와 순서 */
export const TEAM_METRICS: readonly { key: ScoreMetricKey; label: string }[] = [
  { key: "commits", label: "커밋" },
  { key: "changedLines", label: "변경 라인" },
  { key: "pullRequests", label: "PR" },
  { key: "reviews", label: "리뷰" },
  { key: "issues", label: "이슈" },
];

/** 팀원 행의 지표를 더한다. AI·BOT 행은 차트 비교와 같이 합계에서도 뺀다. */
export function sumMemberMetrics(rows: readonly TeamRow[]): TeamMetric[] {
  const members = rows.filter((row) => row.kind === "member");
  return TEAM_METRICS.map(({ key, label }) => ({
    key,
    label,
    value: members.reduce((sum, row) => sum + row[key], 0),
  }));
}
