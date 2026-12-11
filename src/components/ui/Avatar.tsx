/** 이름 첫 글자를 담은 원. 순위처럼 보이지 않도록 모든 팀원에게 같은 색을 쓴다. */
export function Avatar({ name }: { name: string }) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-link"
    >
      {initial}
    </span>
  );
}
