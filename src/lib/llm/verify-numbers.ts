/**
 * LLM이 쓴 문장의 숫자가 입력에 있던 값인지 확인한다 (CLAUDE.md 규칙 3).
 *
 * 한계: "세 번", "두 명"처럼 한글로 쓴 수는 잡지 않는다. "한 번 더", "세부"처럼
 * 수가 아닌 말까지 걸려 오탐이 많기 때문이다. 대신 프롬프트에서 아라비아 숫자로 쓰게 한다.
 */

// 앞에 영문자·숫자·#·소수점이 붙어 있으면 버전(v2), 줄 번호(L5), PR 번호(#12) 같은 식별자로 보고 건너뛴다.
// 뒤에 붙은 단위(3개, 35%, 10MB)는 숫자로 읽되, 영문자 뒤에 숫자가 다시 나오면(3d4f) sha 조각으로 본다.
const NUMBER_PATTERN =
  /(?<![A-Za-z0-9#.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![A-Za-z]*\d|[.,]\d)/g;

/** 문장에서 숫자를 꺼낸다. 쉼표는 지우고, 35.0과 35는 같은 값으로 본다. */
export function extractNumbers(text: string): number[] {
  return [...text.matchAll(NUMBER_PATTERN)].map((match) => Number(match[0].replace(/,/g, "")));
}

/**
 * 입력에 없는 숫자를 찾는다. allowed에 문자열을 주면 그 안의 숫자를 허용 목록으로 쓴다.
 * 근삿값은 허용하지 않는다. 반올림이 필요하면 코드가 미리 반올림한 값을 입력에 넣는다.
 */
export function findUnknownNumbers(
  text: string,
  allowed: readonly (number | string)[],
): number[] {
  const allowedSet = new Set(
    allowed.flatMap((value) => (typeof value === "number" ? [value] : extractNumbers(value))),
  );
  return [...new Set(extractNumbers(text))].filter((value) => !allowedSet.has(value));
}
