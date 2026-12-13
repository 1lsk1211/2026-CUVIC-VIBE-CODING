import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { FileChange } from "@/types/github";

/** sha를 URL에 담아 조회하므로 한 번에 보내는 개수를 제한한다. */
export const CACHE_BATCH_SIZE = 100;
const TIMEOUT_MS = 3_000;
const TABLE = "commit_files";

export interface CommitFiles {
  sha: string;
  files: FileChange[];
}

/** 캐시는 없어도 되는 기능이라 두 함수 모두 실패해도 예외를 던지지 않는다. */
export interface CommitFilesCache {
  /** 캐시에 있는 커밋만 담아 돌려준다. */
  read(shas: readonly string[]): Promise<Map<string, FileChange[]>>;
  write(entries: readonly CommitFiles[]): Promise<void>;
}

const rowSchema = z.object({
  sha: z.string(),
  files: z.array(
    z.object({
      path: z.string(),
      additions: z.number().int().nonnegative(),
      deletions: z.number().int().nonnegative(),
    }),
  ),
});

function toBatches<T>(items: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / CACHE_BATCH_SIZE) }, (_, index) =>
    items.slice(index * CACHE_BATCH_SIZE, (index + 1) * CACHE_BATCH_SIZE),
  );
}

/** 대시보드 주소처럼 경로가 붙은 값을 거른다. 엉뚱한 곳에 키를 보내지 않기 위해서다. */
function isProjectUrl(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null;
  return url !== null && /^https?:$/.test(url.protocol) && url.pathname === "/";
}

/**
 * 서버 전용. 커밋별 파일 변경 내역을 Supabase에 캐시한다.
 * 환경 변수가 없거나 주소 형식이 다르면 null을 돌려주고, 분석은 캐시 없이 진행한다.
 */
export function createCommitFilesCache({
  fetch: customFetch,
  timeoutMs = TIMEOUT_MS,
}: { fetch?: typeof fetch; timeoutMs?: number } = {}): CommitFilesCache | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  if (!isProjectUrl(url)) {
    console.warn("[cache] SUPABASE_URL이 프로젝트 API 주소가 아니어서 캐시를 쓰지 않습니다.");
    return null;
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(customFetch && { global: { fetch: customFetch } }),
  });

  // 오류 메시지에는 요청 정보가 들어 있을 수 있어 상태 코드만 기록한다.
  function logFailure(action: string, status: number | "예외") {
    console.warn(`[cache] 커밋 상세 ${action} 실패: ${status}`);
  }

  return {
    async read(shas) {
      const found = new Map<string, FileChange[]>();

      await Promise.all(
        toBatches(shas).map(async (batch) => {
          try {
            const { data, error, status } = await client
              .from(TABLE)
              .select("sha, files")
              .in("sha", batch)
              .abortSignal(AbortSignal.timeout(timeoutMs));
            if (error) return logFailure("조회", status);

            for (const row of data) {
              // 형식이 다른 행은 없는 것으로 보고 GitHub에서 다시 받아 덮어쓴다.
              const parsed = rowSchema.safeParse(row);
              if (parsed.success) found.set(parsed.data.sha, parsed.data.files);
            }
          } catch {
            logFailure("조회", "예외");
          }
        }),
      );

      if (shas.length > 0) {
        console.info(`[cache] 커밋 상세 ${shas.length}개 중 ${found.size}개를 캐시에서 사용`);
      }
      return found;
    },

    async write(entries) {
      await Promise.all(
        toBatches(entries).map(async (batch) => {
          try {
            const { error, status } = await client
              .from(TABLE)
              .upsert(batch, { onConflict: "sha" })
              .abortSignal(AbortSignal.timeout(timeoutMs));
            if (error) logFailure("저장", status);
          } catch {
            logFailure("저장", "예외");
          }
        }),
      );
    },
  };
}
