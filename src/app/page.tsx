import { RepoForm } from "@/components/RepoForm";

export default function Home() {
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 pt-10 pb-20">
          <h1 className="text-2xl font-bold sm:text-3xl">팀플 기여도 리포터</h1>
          <p className="text-muted">
            공개 GitHub 레포의 커밋·PR·리뷰·이슈를 근거로 팀원별 작업을 정리합니다.
          </p>
        </div>
      </header>
      {/* 입력 카드가 상단 띠에 살짝 걸치도록 위로 끌어올린다. */}
      <main className="mx-auto -mt-12 flex w-full max-w-5xl flex-col gap-6 px-4 pb-16">
        <RepoForm />
      </main>
    </>
  );
}
