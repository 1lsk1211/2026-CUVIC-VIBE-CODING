import type { EvidenceKind } from "@/lib/analysis/score-axes";

const KIND_CLASSES: Record<EvidenceKind, string> = {
  commits: "bg-ev-commit-bg text-ev-commit",
  pullRequests: "bg-ev-pr-bg text-ev-pr",
  reviews: "bg-ev-review-bg text-ev-review",
  issues: "bg-ev-issue-bg text-ev-issue",
};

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
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap hover:underline ${KIND_CLASSES[kind]}`}
    >
      {label}
      <span className="sr-only"> {title} (새 탭에서 열림)</span>
    </a>
  );
}
