import type { EvidenceKind } from "@/lib/analysis/score-axes";

const KIND_CLASSES: Record<EvidenceKind, string> = {
  commits: "bg-ev-commit-bg text-ev-commit",
  pullRequests: "bg-ev-pr-bg text-ev-pr",
  reviews: "bg-ev-review-bg text-ev-review",
  issues: "bg-ev-issue-bg text-ev-issue",
};

const CHIP_CLASS =
  "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap hover:underline";

/** 근거 링크 칩. 색과 함께 "커밋", "PR" 같은 글자로도 종류를 구분한다. */
export function EvidenceChip({
  kind,
  href,
  label,
  title,
}: {
  kind: EvidenceKind;
  href: string;
  label: string;
  title: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      className={`${CHIP_CLASS} ${KIND_CLASSES[kind]}`}
    >
      {label}
      <span className="sr-only"> {title} (새 탭에서 열림)</span>
    </a>
  );
}

/** 회의 근거 칩. 열 URL이 없어 누르면 회의록 원문을 펼친다. */
export function MeetingChip({
  label,
  title,
  expanded,
  onToggle,
}: {
  label: string;
  title: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-expanded={expanded}
      onClick={onToggle}
      className={`${CHIP_CLASS} bg-ev-meeting-bg text-ev-meeting ${expanded ? "underline" : ""}`}
    >
      {label}
      <span className="sr-only"> {title} 회의록 원문 보기</span>
    </button>
  );
}
