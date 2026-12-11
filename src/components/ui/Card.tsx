import type { ReactNode } from "react";

/** 리포트의 섹션 카드. 제목을 주면 섹션의 접근성 이름으로 쓴다. */
export function Card({
  title,
  titleId,
  badge,
  actions,
  description,
  children,
  className = "",
  as: Tag = "section",
}: {
  title?: ReactNode;
  titleId?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: "section" | "div";
}) {
  return (
    <Tag
      aria-labelledby={title && titleId ? titleId : undefined}
      className={`rounded-2xl border border-line bg-surface p-5 shadow-sm ${className}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {title && (
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
            )}
            {badge}
          </div>
          {actions}
        </div>
      )}
      {description && <div className="mb-4 text-sm leading-6 text-muted">{description}</div>}
      {children}
    </Tag>
  );
}
