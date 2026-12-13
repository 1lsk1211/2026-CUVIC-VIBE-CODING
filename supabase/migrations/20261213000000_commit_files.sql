-- 커밋별 파일 변경 내역 캐시. 커밋은 바뀌지 않으므로 만료시키지 않는다.
create table public.commit_files (
  sha text primary key,
  files jsonb not null, -- [{ path, additions, deletions }]
  fetched_at timestamptz not null default now()
);

-- 정책을 만들지 않아 공개용 키로는 접근할 수 없다. 서버 키(service_role)만 쓴다.
alter table public.commit_files enable row level security;
revoke all on public.commit_files from anon, authenticated;
grant select, insert, update on public.commit_files to service_role;
