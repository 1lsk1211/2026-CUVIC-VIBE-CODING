import { describe, expect, it } from "vitest";
import { extractNumbers, findUnknownNumbers } from "./verify-numbers";

describe("extractNumbers", () => {
  it("쉼표, 소수, 퍼센트, 한글 단위가 붙은 숫자를 읽는다", () => {
    expect(extractNumbers("커밋 1,234개, 비중 35%, 평균 12.5줄, 3주차에 5건")).toEqual([
      1234, 35, 12.5, 3, 5,
    ]);
  });

  it("35.0과 35는 같은 값이다", () => {
    expect(extractNumbers("35.0")).toEqual([35]);
  });

  it("영문자나 #과 붙은 식별자는 건너뛴다", () => {
    expect(extractNumbers("a1b2c3 커밋, 3d4f9a 커밋, v2 버전, L5 줄, PR #12")).toEqual([]);
  });

  it("뒤에 붙은 영문 단위는 숫자로 읽는다", () => {
    expect(extractNumbers("파일 크기 10MB, 여백 16px, 1.5GB")).toEqual([10, 16, 1.5]);
  });

  it("문장 끝 마침표와 쉼표는 숫자에 포함하지 않는다", () => {
    expect(extractNumbers("2개, 그리고 3개.")).toEqual([2, 3]);
  });

  it("날짜는 구성 숫자로 나눠 읽는다", () => {
    expect(extractNumbers("2026-03-16")).toEqual([2026, 3, 16]);
  });

  it("숫자가 없으면 빈 배열이다", () => {
    expect(extractNumbers("Recharts로 정했다.")).toEqual([]);
  });
});

describe("findUnknownNumbers", () => {
  it("근거 원문에 있는 숫자만 쓴 문장은 통과한다", () => {
    expect(findUnknownNumbers("시안 2개를 준비했다.", ["서연: 시안 2개 준비해 옴"])).toEqual([]);
  });

  it("입력 숫자로 계산한 값은 거부한다", () => {
    expect(
      findUnknownNumbers("화면 8개를 맡았다.", ["민수: 화면 3개", "민수: 화면 5개 추가"]),
    ).toEqual([8]);
  });

  it("숫자 허용 목록과 문자열 허용 목록을 함께 받는다", () => {
    expect(findUnknownNumbers("커밋 1,200개, PR 7개, 리뷰 9개", [1200, "PR 7건"])).toEqual([9]);
  });

  it("영문 단위가 붙은 숫자도 검사한다", () => {
    expect(findUnknownNumbers("크기 제한 20MB를 제안했다.", ["파일 크기 제한 10MB 제안"])).toEqual([
      20,
    ]);
  });

  it("같은 숫자는 한 번만 보고한다", () => {
    expect(findUnknownNumbers("4개와 4개", [])).toEqual([4]);
  });
});
