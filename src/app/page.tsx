import Image from "next/image";
import { RepoForm } from "@/components/RepoForm";
import logo from "./icon.svg";

export default function Home() {
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 pt-10 pb-20">
          <div className="flex items-center gap-3">
            {/* 바로 옆에 서비스 이름이 있어 로고는 장식으로 둔다. */}
            <Image src={logo} alt="" width={44} height={44} priority />
            <h1 className="text-2xl font-bold sm:text-3xl">팀플 기여도 리포터</h1>
          </div>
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
