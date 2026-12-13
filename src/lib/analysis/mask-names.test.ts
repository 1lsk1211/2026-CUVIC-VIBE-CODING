import { describe, expect, it } from "vitest";
import { maskNames } from "./mask-names";

describe("maskNames", () => {
  it("이름을 바꾸고 뒤따르는 조사를 맞춘다", () => {
    const names = ["김민수", "민수", "이서연"];
    expect(maskNames("김민수가 민수와 이서연의 초안을 봤다.", names, "팀원")).toBe(
      "팀원이 팀원과 팀원의 초안을 봤다.",
    );
    expect(maskNames("이서연이 발표자로 김민수를 추천했다.", names, "팀원")).toBe(
      "팀원이 발표자로 팀원을 추천했다.",
    );
  });

  it("조사처럼 보이는 글자로 시작하는 단어는 그대로 둔다", () => {
    expect(maskNames("민수 가이드 작성", ["민수"], "팀원")).toBe("팀원 가이드 작성");
  });

  it("다른 단어의 일부인 영문 아이디, 한 글자 이름, 대소문자가 다른 단어는 바꾸지 않는다", () => {
    expect(maskNames("api 담당, apis 정리, API 설계, j", ["api", "j"], "팀원")).toBe(
      "팀원 담당, apis 정리, API 설계, j",
    );
  });

  it("정규식 특수문자가 든 이름도 처리하고, 이름이 없으면 그대로 둔다", () => {
    expect(maskNames("a.b+c는 참석", ["a.b+c"], "팀원")).toBe("팀원은 참석");
    expect(maskNames("그대로", [], "팀원")).toBe("그대로");
  });
});
