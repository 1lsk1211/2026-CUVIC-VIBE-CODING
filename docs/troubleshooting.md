# 트러블슈팅 기록

문제가 생기고 해결할 때마다 아래 형식으로 추가합니다.

<!--
## YYYY-MM-DD 제목
- **문제**:
- **원인**:
- **해결**:
-->

## 2026-11-04 Vitest 설치 시 ERESOLVE 오류
- **문제**: `npm install -D vitest`가 `@types/node` 피어 의존성 충돌로 실패했다.
- **원인**: create-next-app의 `@types/node ^20`이 Vitest 5의 요구 범위(`^22 || >=24`)에 맞지 않았다.
- **해결**: `--force` 없이 `@types/node`를 `^24`로 올렸다.

## 2026-11-04 Claude Code 훅 때문에 npm run lint 실패
- **문제**: `.claude/hooks/log-prompt.js`에서 `no-require-imports` 오류가 나서 lint가 실패했다.
- **원인**: 훅은 node로 직접 실행하는 CommonJS 스크립트인데 앱 코드와 같은 ESLint 규칙이 적용됐다.
- **해결**: 훅은 수정하지 않고 `eslint.config.mjs`의 `globalIgnores`에 `.claude/**`를 추가했다.

## 2026-11-04 프롬프트 로그에 IDE 태그가 기록됨
- **문제**: `docs/prompt-log.md`에 `<ide_opened_file>` 태그와 로컬 파일 경로가 함께 기록됐다.
- **원인**: VS Code 확장이 프롬프트에 붙인 IDE 컨텍스트를 훅이 그대로 저장했다.
- **해결**: 훅에서 `<ide_*>` 태그 블록을 제거한 뒤 기록하고, 기존 로그의 태그도 삭제했다.

## 2026-11-04 GraphQL 페이지네이션 루프의 TS7022 빌드 오류
- **문제**: `npm test`는 통과했지만 `npm run build`가 `repository implicitly has type 'any'` 오류로 실패했다.
- **원인**: 루프 안에서 응답을 바로 구조 분해하자, 응답으로 갱신되는 커서 변수와 타입 추론이 순환했다.
- **해결**: 응답을 `ActivityQueryResult` 타입의 변수에 먼저 담은 뒤 구조 분해했다..

## 2026-12-11 NOVA 게이트웨이 호출 경로 확인
- **문제**: NOVA API Gateway가 OpenAI·Anthropic 형식을 모두 지원한다고 안내되어 어떤 형식과 경로로 호출해야 하는지 불분명했다.
- **원인**: Base URL이 `.../v1/gateway/claude`로 Anthropic 전용이었고, 키 없이 호출해 보니 `/v1/messages`는 401(Bearer 토큰 필요), `/messages`는 404였다.
- **해결**: OpenAI 호환 방식 대신 `@anthropic-ai/sdk`에 `baseURL`과 `authToken`(Bearer)을 넘겨 호출한다.

## 2026-12-11 숫자 검증이 영문 단위가 붙은 숫자를 건너뜀
- **문제**: 실제 회의록 응답을 확인하다 `10MB`처럼 영문 단위가 붙은 숫자는 검증 대상에서 빠지는 것을 발견했다(`20MB`로 바꿔 써도 통과).
- **원인**: sha·버전 같은 식별자를 거르려고 숫자 뒤에 영문자가 오면 무조건 건너뛰도록 정규식을 짰다.
- **해결**: 숫자 뒤 영문자 다음에 숫자가 다시 나올 때(`3d4f`)만 식별자로 보고, 그 외(`10MB`, `16px`)는 단위로 읽어 검사한다.
