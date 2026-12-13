/** 이보다 짧은 이름은 일반 단어와 겹치기 쉬워 바꾸지 않는다. */
const MIN_NAME_LENGTH = 2;

/** 받침 없는 이름 뒤의 조사 → 받침 있는 말 뒤의 조사 */
const PARTICLES: Record<string, string> = { 가: "이", 는: "은", 를: "을", 와: "과", 로: "으로" };

/**
 * 문장 속 이름을 다른 말로 바꾼다. 개인을 드러내지 않아야 하는 입력에 쓴다.
 * @param replacement "팀원", "다른 사람"처럼 받침으로 끝나는 말. 뒤따르는 조사를 맞춰 준다.
 */
export function maskNames(text: string, names: readonly string[], replacement: string): string {
  // 긴 이름부터 바꿔야 "김민수"가 "김"+"팀원"으로 남지 않는다.
  const targets = [...new Set(names.map((name) => name.trim()))]
    .filter((name) => name.length >= MIN_NAME_LENGTH)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (targets.length === 0) return text;

  // 영문 아이디가 다른 단어의 일부일 때는 바꾸지 않는다.
  const pattern = new RegExp(
    `(?<![A-Za-z0-9])(?:${targets.join("|")})(?![A-Za-z0-9])(?:([가는를와로])(?![가-힣]))?`,
    "g",
  );
  return text.replace(
    pattern,
    (_, particle?: string) => replacement + (particle ? PARTICLES[particle] : ""),
  );
}
