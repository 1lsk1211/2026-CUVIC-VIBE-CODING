/** 불러오는 동안 보여 줄 자리 표시. 스크린 리더에는 숨기고 상태 문구는 따로 알린다. */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`animate-pulse rounded-lg bg-surface-muted ${className}`} />
  );
}
