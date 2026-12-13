import type { Octokit } from "octokit";
import type { CommitFiles, CommitFilesCache } from "@/lib/cache/commit-files-cache";
import type { CommitSummary, CommitWithFiles, FileChange, RepoRef } from "@/types/github";

export const DETAIL_CONCURRENCY = 5;

/** 입력 순서를 유지하며 동시 실행 수를 제한한다. 하나가 실패하면 새 작업을 시작하지 않는다. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let failed = false;

  async function worker(): Promise<void> {
    while (!failed && nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = await task(items[index]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchCommitFiles(
  octokit: Pick<Octokit, "request">,
  repo: RepoRef,
  sha: string,
): Promise<FileChange[]> {
  const files: FileChange[] = [];

  // 파일이 많은 커밋은 files가 나뉘어 오므로 Link 헤더를 따라간다.
  for (let page = 1; ; page += 1) {
    const response = await octokit.request("GET /repos/{owner}/{repo}/commits/{ref}", {
      owner: repo.owner,
      repo: repo.name,
      ref: sha,
      page,
    });

    for (const file of response.data.files ?? []) {
      files.push({
        path: file.filename,
        additions: file.additions,
        deletions: file.deletions,
      });
    }

    if (!response.headers.link?.includes('rel="next"')) return files;
  }
}

/**
 * 커밋별 파일 변경 내역을 붙인다. 머지 커밋은 집계하지 않으므로 요청하지 않는다.
 * 캐시가 있으면 먼저 조회하고, 없는 커밋만 GitHub에 요청한다.
 */
export async function fetchCommitDetails(
  octokit: Pick<Octokit, "request">,
  repo: RepoRef,
  commits: readonly CommitSummary[],
  cache: CommitFilesCache | null = null,
): Promise<CommitWithFiles[]> {
  const shas = commits.filter((commit) => commit.parentCount <= 1).map((commit) => commit.sha);
  const filesBySha = (await cache?.read(shas)) ?? new Map<string, FileChange[]>();
  const missing = shas.filter((sha) => !filesBySha.has(sha));
  const fetched: CommitFiles[] = [];

  try {
    await mapWithConcurrency(missing, DETAIL_CONCURRENCY, async (sha) => {
      const files = await fetchCommitFiles(octokit, repo, sha);
      filesBySha.set(sha, files);
      fetched.push({ sha, files });
    });
  } finally {
    // 요청 한도 등으로 중간에 실패해도 받은 만큼 저장해 다음 분석에서 이어서 받는다.
    await cache?.write(fetched);
  }

  return commits.map((commit) => ({ ...commit, files: filesBySha.get(commit.sha) ?? [] }));
}
