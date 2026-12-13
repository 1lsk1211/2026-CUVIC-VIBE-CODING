import type { EvidenceKind } from "@/lib/analysis/score-axes";
import type { ChartAxis } from "@/lib/analysis/score-meetings";
import type { AnalyzeErrorResponse } from "@/types/github";

export const MAX_COMPARE = 3;

export const EVIDENCE_LABELS: Record<EvidenceKind, string> = {
  commits: "커밋",
  pullRequests: "PR",
  reviews: "리뷰",
  issues: "이슈",
};

/** 겹쳐 보기에 고른 팀원. 색 슬롯은 다른 팀원을 해제해도 바뀌지 않는다. */
export interface CompareEntry {
  id: string;
  slot: number;
}

/** 근거 패널에 펼친 대상. axisId가 null이면 전체 근거를 보여준다. */
export interface EvidenceSelection {
  rowIds: string[];
  axisId: string | null;
}

export function formatNumber(value: number): string {
  return value.toLocaleString("ko-KR");
}

export function seriesColor(slot: number): string {
  return `var(--chart-series-${slot + 1})`;
}

/** 수치를 평가하는 표현 없이 비중만 서술한다. */
export function describeShare({ raw, share }: ChartAxis): string {
  if (raw.length === 0) return "GitHub 기록 없음";
  if (raw.every((metric) => metric.value === 0)) return "수집 범위에서 확인된 기록 없음";
  return share === 0 ? "팀 내 비중 1% 미만" : `팀 내 비중 ${share}%`;
}

export function describeRaw({ raw }: ChartAxis): string {
  return raw.map((metric) => `${metric.label} ${formatNumber(metric.value)}`).join(" · ");
}

/**
 * API 오류 응답을 안내 문구로 바꾼다. 재시도 시각이 있으면 함께 알린다.
 * 배포 환경의 방화벽은 error에 문구 대신 객체를 넣어 보내므로, 문구가 아니면 상태 코드로 안내한다.
 */
export function describeApiError(status: number, body: unknown): string {
  const { error, retryAt } = (body ?? {}) as Partial<Record<keyof AnalyzeErrorResponse, unknown>>;
  if (typeof error !== "string") {
    // 방화벽의 요청 제한은 10분 단위로 풀린다(README의 배포 안내).
    return status === 429
      ? "요청이 많아 잠시 제한되었습니다. 10분 뒤 다시 시도해 주세요."
      : "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }
  if (typeof retryAt !== "string") return error;
  const time = new Date(retryAt).toLocaleTimeString("ko-KR");
  return `${error} ${time} 이후 다시 시도해 주세요.`;
}
