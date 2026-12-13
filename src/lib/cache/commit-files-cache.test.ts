import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_BATCH_SIZE, createCommitFilesCache } from "./commit-files-cache";

const file = { path: "src/a.ts", additions: 1, deletions: 2 };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createCommitFilesCache", () => {
  it("환경 변수가 없으면 캐시를 만들지 않는다", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(createCommitFilesCache()).toBeNull();
  });

  it.each(["https://supabase.com/dashboard/org/abc", "example.supabase.co"])(
    "프로젝트 API 주소가 아니면 캐시를 만들지 않는다: %s",
    (url) => {
      vi.stubEnv("SUPABASE_URL", url);
      expect(createCommitFilesCache()).toBeNull();
    },
  );

  it("저장된 커밋을 돌려주고 형식이 다른 행은 뺀다", async () => {
    const fetch = vi.fn(async () =>
      json([
        { sha: "a", files: [file] },
        { sha: "b", files: [{ path: "x" }] },
      ]),
    );

    const found = await createCommitFilesCache({ fetch })!.read(["a", "b", "c"]);

    expect([...found]).toEqual([["a", [file]]]);
  });

  it("조회와 저장을 정해진 개수로 나눠 보낸다", async () => {
    const fetch = vi.fn(async () => json([]));
    const cache = createCommitFilesCache({ fetch })!;
    const shas = Array.from({ length: CACHE_BATCH_SIZE + 1 }, (_, index) => `sha${index}`);

    await cache.read(shas);
    expect(fetch).toHaveBeenCalledTimes(2);

    await cache.write(shas.map((sha) => ({ sha, files: [file] })));
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("빈 입력이면 요청하지 않는다", async () => {
    const fetch = vi.fn(async () => json([]));
    const cache = createCommitFilesCache({ fetch })!;

    await cache.read([]);
    await cache.write([]);

    expect(fetch).not.toHaveBeenCalled();
  });

  it("오류 응답이면 빈 결과로 처리하고 오류 내용을 기록하지 않는다", async () => {
    const fetch = vi.fn(async () => json({ message: "secret detail" }, 401));
    const cache = createCommitFilesCache({ fetch })!;

    expect((await cache.read(["a"])).size).toBe(0);
    await expect(cache.write([{ sha: "a", files: [file] }])).resolves.toBeUndefined();
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("secret detail");
  });

  it("응답이 늦으면 기다리지 않는다", async () => {
    const fetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const cache = createCommitFilesCache({ fetch, timeoutMs: 20 })!;
    const startedAt = Date.now();

    expect((await cache.read(["a"])).size).toBe(0);
    await cache.write([{ sha: "a", files: [file] }]);

    expect(Date.now() - startedAt).toBeLessThan(900);
  });
});
