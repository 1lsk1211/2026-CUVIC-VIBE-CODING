import { formatNumber } from "../report-shared";

/** 합계 지표 하나. 값은 이미 집계된 수치를 받기만 한다. */
export function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-sm">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(value)}</dd>
    </div>
  );
}
