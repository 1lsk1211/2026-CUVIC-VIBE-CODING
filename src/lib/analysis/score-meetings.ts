import type {
  MeetingItem,
  MeetingItemKind,
  MeetingParseOutcome,
  ParsedMeeting,
} from "@/types/meeting";
import { isManualId, type MeetingPerson } from "./build-meeting-request";
import { type AxisScore, type MemberScores, SCORE_AXES, scoreShares } from "./score-axes";

export const MEETING_AXIS_ID = "meeting";

/** 현재 입력과 일치하는 회의록 분석 결과 */
export interface MeetingAnalysis {
  people: readonly MeetingPerson[];
  results: readonly MeetingParseOutcome[];
  /** 팀원 행 id → 회의록에 적힐 수 있는 이름. 요약·질문 입력에서 이름을 가릴 때 쓴다. */
  names: Readonly<Record<string, readonly string[]>>;
}

export const MEETING_KIND_LABELS: Record<MeetingItemKind, string> = {
  action_item: "할 일",
  decision: "결정",
  proposal: "제안",
  report: "공유",
};

/** 회의록 결과를 보여 주는 순서. 정해진 것과 해야 할 것을 먼저 둔다. */
const MEETING_KIND_ORDER: readonly MeetingItemKind[] = [
  "decision",
  "action_item",
  "proposal",
  "report",
];

export interface MeetingItemGroup {
  kind: MeetingItemKind;
  items: MeetingItem[];
}

/** 회의 항목을 분류별로 묶는다. 분류 안에서는 회의록 순서를 유지하고, 항목이 없는 분류는 뺀다. */
export function groupMeetingItems(items: readonly MeetingItem[]): MeetingItemGroup[] {
  return MEETING_KIND_ORDER.map((kind) => ({
    kind,
    items: items.filter((item) => item.kind === kind),
  })).filter((group) => group.items.length > 0);
}

/** 분석에 성공한 회의록만 꺼낸다. */
export function getParsedMeetings({ results }: Pick<MeetingAnalysis, "results">): ParsedMeeting[] {
  return results.flatMap((result) => (result.status === "ok" ? [result.meeting] : []));
}

export interface MeetingRef {
  noteId: string;
  title: string;
  /** 회의록에 적힌 날짜. 없으면 null이다. */
  date: string | null;
}

export interface MeetingItemRef extends MeetingRef {
  item: MeetingItem;
}

/** 팀원 한 명의 회의 기록. 수치는 각 목록의 길이다. */
export interface MeetingActivity {
  attended: MeetingRef[];
  actionItems: MeetingItemRef[];
  shared: MeetingItemRef[];
}

export const MEETING_METRICS: readonly { key: keyof MeetingActivity; label: string }[] = [
  { key: "attended", label: "참석한 회의" },
  { key: "actionItems", label: "맡은 할 일" },
  { key: "shared", label: "제안·공유" },
];

/** 차트에 그릴 축. GitHub 기록이 없는 팀원의 GitHub 축은 raw가 비어 있다. */
export type ChartAxis = Pick<AxisScore, "axisId" | "label" | "score" | "share"> & {
  raw: readonly { label: string; value: number }[];
};

export interface ChartMember {
  id: string;
  displayName: string;
  axes: ChartAxis[];
}

/** 날짜가 최신인 회의부터. 날짜가 없으면 뒤로 보낸다. */
function byNewest(a: MeetingRef, b: MeetingRef): number {
  return (b.date ?? "").localeCompare(a.date ?? "");
}

/**
 * 팀원별 회의 기록을 모은다. 분석에 실패한 회의록은 뺀다.
 * 결정은 팀 전체의 것이라 개인 기록에 넣지 않고, 참석은 참석자로 적힌 경우만 센다.
 */
export function collectMeetingActivity({
  people,
  results,
}: Pick<MeetingAnalysis, "people" | "results">): Map<string, MeetingActivity> {
  const meetings = getParsedMeetings({ results });

  return new Map(
    people.map(({ id }) => {
      const activity: MeetingActivity = { attended: [], actionItems: [], shared: [] };
      for (const { noteId, title, date, attendeeIds, items } of meetings) {
        const ref = { noteId, title, date };
        if (attendeeIds.includes(id)) activity.attended.push(ref);
        for (const item of items) {
          if (!item.memberIds.includes(id)) continue;
          if (item.kind === "action_item") activity.actionItems.push({ ...ref, item });
          if (item.kind === "proposal" || item.kind === "report") {
            activity.shared.push({ ...ref, item });
          }
        }
      }
      activity.attended.sort(byNewest);
      activity.actionItems.sort(byNewest);
      activity.shared.sort(byNewest);
      return [id, activity];
    }),
  );
}

/**
 * GitHub 축 점수 뒤에 회의 축을 붙인다. GitHub 축의 인원수는 GitHub 기록이 있는 팀원,
 * 회의 축의 인원수는 직접 추가한 팀원까지 포함한 전체다. 그래서 팀원을 추가해도 기존 점수는 바뀌지 않는다.
 */
export function addMeetingAxis(
  scores: readonly MemberScores[],
  people: readonly MeetingPerson[],
  activity: ReadonlyMap<string, MeetingActivity>,
): ChartMember[] {
  const members: ChartMember[] = [
    ...scores,
    ...people
      .filter((person) => isManualId(person.id))
      .map(({ id, displayName }) => ({
        id,
        displayName,
        axes: SCORE_AXES.map((axis) => ({
          axisId: axis.id,
          label: axis.label,
          score: 0,
          share: 0,
          raw: [],
        })),
      })),
  ];

  const values = members.map((member) =>
    MEETING_METRICS.map(({ key }) => activity.get(member.id)?.[key].length ?? 0),
  );
  const shares = scoreShares(
    values,
    MEETING_METRICS.map(() => 1),
  );

  return members.map((member, index) => ({
    ...member,
    axes: [
      ...member.axes,
      {
        axisId: MEETING_AXIS_ID,
        label: "회의",
        ...shares[index],
        raw: MEETING_METRICS.map(({ label }, metric) => ({ label, value: values[index][metric] })),
      },
    ],
  }));
}
