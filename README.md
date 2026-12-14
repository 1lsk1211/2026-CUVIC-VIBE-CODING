# 팀플 기여도 리포터

> GitHub 활동과 회의록을 근거로 팀원별 기여를 **가시화**하는 웹 서비스

**바로 써 보기: https://cuvicvibecoding.vercel.app**

팀 프로젝트가 끝나면 기여도 평가는 대개 감, 인상, 목소리 크기로 정해집니다.
무임승차는 모두가 체감하지만 근거로 보여주기는 어렵습니다.

이 프로젝트는 팀원을 **판정**하지 않습니다.
커밋, PR, 리뷰, 이슈, 회의록을 모아 **팀이 같은 근거를 보고 대화할 수 있게** 정리합니다.

---

## 주요 기능

| 기능 | 설명 |
|---|---|
| GitHub 레포 분석 | 커밋·PR·리뷰·이슈를 팀원별로 집계 |
| 회의록 분석 | 회의록에서 사람별 발언과 담당 액션아이템 추출 |
| 기여도 리포트 | 축별 레이더 차트 + AI 요약 + 근거 링크 |
| 회고 질문 | 기록을 바탕으로 팀과 팀원이 함께 돌아볼 질문 생성 |
| 팀원 직접 추가 | 조사·데이터 적재처럼 GitHub 기록이 없는 팀원도 회의록으로 반영 |

## 설계 원칙

- **커밋 수·라인 수는 기여도가 아니다**: `package-lock.json`, `dist/`, 이미지 등 생성 파일은 집계에서 제외
- **단일 점수 대신 다차원 시각화**: 코드 / 리뷰 / 이슈·기획 / 회의 축으로 분리
- **비코드 기여 반영**: 리뷰, 이슈 정리, 회의 참여도 기여로 인정
- **작성자 매핑**: 한 사람이 여러 git 이메일을 쓰는 경우 하나로 통합
- **근거 우선**: 모든 요약에 해당 커밋·PR 링크 첨부
- **LLM은 계산하지 않고 해석만 한다**: 수치는 코드로 집계, LLM은 요약 서술만 담당

## 지원 범위

공개 레포만 분석합니다. private 레포는 리포트가 필요할 때 팀이 합의해 잠시 public으로 바꾼 뒤 분석할 수 있습니다.
바꾸면 커밋 이력 전체가 공개되므로, 과거 커밋에 비밀값이나 개인정보가 없는지 먼저 확인하세요.

## 동작 흐름

```
레포 URL 입력 (공개 레포만 지원)
  → GitHub 데이터 수집
      - 커밋 목록 / PR / 리뷰 / 이슈: GraphQL
      - 커밋별 파일 변경 내역: REST (생성 파일 필터링에 필요)
  → 생성 파일 필터링
  → 작성자 매핑
  → 축별 집계
  → 회의록 분석 결과 병합
  → AI 요약 생성
  → 리포트 출력 (차트 + 요약 + 근거 링크)
```

## 기술 스택

- **Frontend / API**: Next.js (App Router), TypeScript, Tailwind CSS
- **데이터 수집**: GitHub REST / GraphQL API (Octokit)
- **검증·테스트**: zod, Vitest
- **DB**: Supabase (커밋 상세 캐시)
- **AI**: LLM API (회의록 파싱, 기여 요약)
- **배포**: Vercel

## 시작하기

> 개발 진행 중입니다. 아래 내용은 구현에 맞춰 갱신됩니다.

```bash
git clone https://github.com/1lsk1211/2026-CUVIC-VIBE-CODING.git
cd 2026-CUVIC-VIBE-CODING
npm install
npm run dev
```

`.env.example`을 `.env.local`로 복사하고 값을 채웁니다. 모두 서버 전용이므로 이름에 `NEXT_PUBLIC_`을 붙이지 않습니다.

| 이름 | 설명 |
|---|---|
| `GITHUB_TOKEN` | GitHub Personal Access Token. 공개 레포 읽기 권한이면 충분 |
| `LLM_BASE_URL` | LLM API 주소 (Anthropic Messages 형식) |
| `LLM_API_KEY` | LLM API 키 |
| `LLM_MODEL` | LLM 모델 이름 |
| `SUPABASE_URL` | 프로젝트 API 주소. `https://<project-ref>.supabase.co` 형태 |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase 서버용 키 |

Supabase는 커밋 상세 캐시에만 쓰며, 설정하지 않아도 분석할 수 있습니다.
쓰려면 SQL Editor에서 [`supabase/migrations`](supabase/migrations)의 SQL을 먼저 실행합니다.

## 배포

1. [Vercel](https://vercel.com/new)에서 이 레포를 가져옵니다.
2. 위 환경 변수를 Vercel 프로젝트에 등록하고 배포합니다. 서버 위치는 `vercel.json`에서 서울(`icn1`)로 지정합니다.
3. 주소를 공유하기 전에 Vercel 방화벽에서 `/api/`로 시작하는 요청을 IP당 10분에 30번으로 제한합니다.
   로그인이 없어 주소를 아는 사람은 누구나 서버의 GitHub·LLM 사용량을 쓸 수 있기 때문입니다.

## 로드맵

- [x] 1단계: GitHub 데이터 수집, 생성 파일 필터링, 작성자 매핑
- [x] 2단계: 집계 로직 + 차트 리포트 UI
- [x] 3단계: 회의록 LLM 분석 및 결과 병합, 커밋 상세 캐시(Supabase)
- [x] 4단계: AI 요약(출력 수치 검증 포함), 회고 질문, 배포
- [ ] 데모 준비

## 개발 기록

이 프로젝트는 Claude Code를 활용한 바이브 코딩으로 개발합니다.

- 프롬프트 로그: [`docs/prompt-log.md`](docs/prompt-log.md)
- 트러블슈팅 기록: [`docs/troubleshooting.md`](docs/troubleshooting.md)
- AI 작업 규칙: [`CLAUDE.md`](CLAUDE.md)
