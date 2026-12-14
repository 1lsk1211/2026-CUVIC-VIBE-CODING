import { describe, expect, it } from "vitest";
import type { MeetingItemKind, MeetingParseOutcome } from "@/types/meeting";
import { type MeetingPerson, toMeetingPerson } from "./build-meeting-request";
import { SCORE_AXES, type MemberScores } from "./score-axes";
import { addMeetingAxis, collectMeetingActivity, groupMeetingItems } from "./score-meetings";

const person = (id: string): MeetingPerson => ({
  id,
  displayName: id,
  kind: "member",
  sourceIds: [id],
  aliases: [],
});
const manual = toMeetingPerson({ id: "manual:c", name: "c" });
const people = [person("a"), person("b"), manual];

const item = (kind: MeetingItemKind, ...memberIds: string[]) => ({
  kind,
  summary: kind,
  memberIds,
  evidence: [{ line: 1, text: "원문" }],
});

function meeting(
  noteId: string,
  date: string | null,
  attendeeIds: string[],
  items: ReturnType<typeof item>[] = [],
): MeetingParseOutcome {
  return {
    noteId,
    status: "ok",
    meeting: { noteId, title: noteId, date, attendeeIds, unmatchedNames: [], items },
  };
}

// 참석 3/2/3, 할 일 1/2/3, 제안·공유 2/0/2
const results: MeetingParseOutcome[] = [
  meeting("n1", "2026-12-01", ["a", "b", "manual:c"], [
    item("action_item", "a", "b"),
    item("action_item", "manual:c"),
    item("proposal", "a"),
  ]),
  meeting("n2", null, ["a", "manual:c"], [
    item("action_item", "b"),
    item("report", "a", "manual:c"),
    item("decision", "a", "b"),
  ]),
  meeting("n3", "2026-12-08", ["a", "b", "manual:c"], [
    item("action_item", "manual:c"),
    item("action_item", "manual:c"),
    item("proposal", "manual:c"),
  ]),
  { noteId: "n4", status: "failed", error: "실패" },
];

function githubScores(id: string, score: number): MemberScores {
  return {
    id,
    displayName: id,
    axes: SCORE_AXES.map((axis) => ({
      axisId: axis.id,
      label: axis.label,
      score,
      share: score,
      raw: [{ key: "commits", label: "커밋", value: score, evidence: "commits" }],
      evidenceKinds: ["commits"],
    })),
  };
}

describe("collectMeetingActivity", () => {
  it("참석, 할 일, 제안·공유를 세고 결정과 실패한 회의록은 세지 않는다", () => {
    const activity = collectMeetingActivity({ people, results });
    const counts = people.map(({ id }) => {
      const { attended, actionItems, shared } = activity.get(id)!;
      return [attended.length, actionItems.length, shared.length];
    });
    expect(counts).toEqual([
      [3, 1, 2],
      [2, 2, 0],
      [3, 3, 2],
    ]);
  });

  it("할 일을 맡았어도 참석자로 적히지 않으면 참석으로 세지 않는다", () => {
    const activity = collectMeetingActivity({
      people,
      results: [meeting("n1", null, [], [item("action_item", "b")])],
    });
    expect(activity.get("b")).toMatchObject({ attended: [], actionItems: [{ noteId: "n1" }] });
  });

  it("최신 회의부터 정렬하고 날짜가 없는 회의는 뒤로 보낸다", () => {
    const { attended } = collectMeetingActivity({ people, results }).get("a")!;
    expect(attended.map((ref) => ref.noteId)).toEqual(["n3", "n1", "n2"]);
  });
});

describe("groupMeetingItems", () => {
  it("결정, 할 일, 제안, 공유 순서로 묶고 분류 안에서는 원래 순서를 지킨다", () => {
    const groups = groupMeetingItems([
      item("report", "a"),
      item("action_item", "b"),
      item("proposal", "a"),
      item("decision"),
      item("action_item", "a"),
    ]);

    expect(groups.map((group) => group.kind)).toEqual([
      "decision",
      "action_item",
      "proposal",
      "report",
    ]);
    expect(groups[1].items.map((entry) => entry.memberIds)).toEqual([["b"], ["a"]]);
  });

  it("항목이 없는 분류는 뺀다", () => {
    expect(groupMeetingItems([item("report", "a")]).map((group) => group.kind)).toEqual(["report"]);
    expect(groupMeetingItems([])).toEqual([]);
  });
});

describe("addMeetingAxis", () => {
  const scores = [githubScores("a", 60), githubScores("b", 40)];
  const members = addMeetingAxis(scores, people, collectMeetingActivity({ people, results }));

  it("회의 축은 직접 추가한 팀원까지 포함한 인원수로 계산한다", () => {
    const axes = members.map((member) => member.axes.at(-1)!);
    expect(axes.map((axis) => axis.axisId)).toEqual(["meeting", "meeting", "meeting"]);
    expect(axes.map((axis) => axis.share)).toEqual([35, 19, 46]);
    expect(axes.map((axis) => axis.score)).toEqual([52, 29, 69]);
    expect(axes[0].raw).toEqual([
      { label: "참석한 회의", value: 3 },
      { label: "맡은 할 일", value: 1 },
      { label: "제안·공유", value: 2 },
    ]);
  });

  it("팀원을 직접 추가해도 GitHub 축 점수는 그대로다", () => {
    expect(members[0].axes.slice(0, -1)).toEqual(scores[0].axes);
    expect(members[1].axes.slice(0, -1)).toEqual(scores[1].axes);
  });

  it("직접 추가한 팀원의 GitHub 축은 원래 수치 없이 비워 둔다", () => {
    expect(members[2]).toMatchObject({ id: "manual:c", displayName: "c" });
    expect(members[2].axes.slice(0, -1).map((axis) => [axis.score, axis.raw])).toEqual(
      SCORE_AXES.map(() => [0, []]),
    );
  });
});
