import type { AuthorEvidence, EvidenceCatalog, RepoRef } from "@/types/github";
import type { SummaryEvidenceRef } from "./build-summary-input";
import { resolveEvidence } from "./resolve-evidence";
import type { EvidenceKind } from "./score-axes";

export interface SummaryLink {
  localId: string;
  kind: EvidenceKind;
  url: string;
  /** 예: 커밋 a1b2c3d, PR #12, 리뷰 · PR #7, 이슈 #3 */
  label: string;
  title: string;
}

function singleEvidence(ref: SummaryEvidenceRef): AuthorEvidence {
  return {
    commits: ref.kind === "commits" ? [String(ref.id)] : [],
    pullRequests: ref.kind === "pullRequests" ? [Number(ref.id)] : [],
    reviews: ref.kind === "reviews" ? [String(ref.id)] : [],
    issues: ref.kind === "issues" ? [Number(ref.id)] : [],
  };
}

/**
 * 요약 문장의 근거 localId를 링크로 바꾼다. URL은 resolveEvidence로 만든다 (CLAUDE.md 규칙 4).
 * 대응표에 없는 localId는 건너뛴다.
 */
export function linkSummaryEvidence(
  localIds: readonly string[],
  refs: Readonly<Record<string, SummaryEvidenceRef>>,
  catalog: EvidenceCatalog,
  repo: RepoRef,
): SummaryLink[] {
  return localIds.flatMap((localId): SummaryLink[] => {
    const ref = refs[localId];
    if (!ref) return [];
    const resolved = resolveEvidence(singleEvidence(ref), catalog, repo);

    switch (ref.kind) {
      case "commits": {
        const [item] = resolved.commits;
        return [{ localId, kind: ref.kind, url: item.url, label: `커밋 ${item.id.slice(0, 7)}`, title: item.title }];
      }
      case "pullRequests": {
        const [item] = resolved.pullRequests;
        return [{ localId, kind: ref.kind, url: item.url, label: `PR #${item.id}`, title: item.title }];
      }
      case "reviews": {
        const [item] = resolved.reviews;
        return [
          { localId, kind: ref.kind, url: item.url, label: `리뷰 · PR #${item.pullNumber}`, title: item.title },
        ];
      }
      case "issues": {
        const [item] = resolved.issues;
        return [{ localId, kind: ref.kind, url: item.url, label: `이슈 #${item.id}`, title: item.title }];
      }
    }
  });
}
