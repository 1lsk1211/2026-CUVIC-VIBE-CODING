"use client";

import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { TeamRow } from "@/lib/analysis/apply-team-mapping";
import {
  MAX_NOTES,
  MAX_NOTE_LENGTH,
  type ManualMember,
  type MeetingNames,
  type MeetingPerson,
  buildMeetingRequest,
  createManualMember,
  decodeNoteText,
  findMeetingProblem,
  findSharedNames,
  getRowNames,
  isManualId,
  parseManualMembers,
  parseMeetingNames,
  restoreMemberIds,
  setRowNames,
  toMeetingPerson,
} from "@/lib/analysis/build-meeting-request";
import {
  groupMeetingItems,
  type MeetingAnalysis,
  MEETING_KIND_LABELS,
} from "@/lib/analysis/score-meetings";
import type { RepoRef } from "@/types/github";
import type {
  MeetingItem,
  MeetingNoteInput,
  MeetingParseOutcome,
  MeetingParseResponse,
  ParsedMeeting,
} from "@/types/meeting";
import { describeApiError, formatNumber } from "./report-shared";
import { Card } from "./ui/Card";
import { Skeleton } from "./ui/Skeleton";

/** 글자 수를 확인하기 전에 지나치게 큰 파일을 걸러낸다. */
const MAX_FILE_BYTES = 1_000_000;

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 disabled:opacity-50";
const SUB_BUTTON_CLASS =
  "rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium hover:bg-surface-muted disabled:opacity-50";
const NOTICE_CLASS =
  "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200";

type MeetingState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "done";
      requestKey: string;
      results: MeetingParseOutcome[];
      /** 분석했을 때의 회의록 제목과 팀원 이름. 이후 입력이 바뀌어도 결과 표시는 그대로 둔다. */
      titles: Record<string, string>;
      memberNames: Record<string, string>;
    }
  | { status: "error"; message: string };

function getNamesKey({ owner, name }: RepoRef): string {
  return `meeting-names:${owner}/${name}`.toLowerCase();
}

// 이름만 이 브라우저에 저장한다. 회의록 본문과 분석 결과는 저장하지 않는다.
function loadNames(repo: RepoRef): MeetingNames {
  try {
    return parseMeetingNames(localStorage.getItem(getNamesKey(repo)));
  } catch {
    return {};
  }
}

function saveNames(repo: RepoRef, names: MeetingNames): void {
  try {
    localStorage.setItem(getNamesKey(repo), JSON.stringify(names));
  } catch {
    // 저장에 실패해도 현재 화면의 이름은 유지한다.
  }
}

function getManualKey({ owner, name }: RepoRef): string {
  return `meeting-members:${owner}/${name}`.toLowerCase();
}

function loadManualMembers(repo: RepoRef): ManualMember[] {
  try {
    return parseManualMembers(localStorage.getItem(getManualKey(repo)));
  } catch {
    return [];
  }
}

function saveManualMembers(repo: RepoRef, members: readonly ManualMember[]): void {
  try {
    localStorage.setItem(getManualKey(repo), JSON.stringify(members));
  } catch {
    // 저장에 실패해도 현재 화면의 목록은 유지한다.
  }
}

function newToken(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function newNote(title = "", text = ""): MeetingNoteInput {
  return { id: `n-${newToken()}`, title, text };
}

function ItemRow({
  item,
  memberNames,
}: {
  item: MeetingItem;
  memberNames: Record<string, string>;
}) {
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs text-muted">
        {item.memberIds.length > 0
          ? item.memberIds.map((id) => memberNames[id] ?? "알 수 없음").join(", ")
          : "연결된 팀원 없음"}
      </p>
      <p className="mt-1 text-sm leading-6">{item.summary}</p>
      <details className="mt-1 text-xs text-muted">
        <summary className="cursor-pointer">회의록 원문 {item.evidence.length}줄</summary>
        <ul className="mt-1 rounded-lg bg-surface-muted px-3 py-2 leading-5">
          {item.evidence.map((line) => (
            <li key={line.line} className="break-words">
              <span className="mr-2 font-medium">{line.line}번째 줄</span>
              {line.text}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function MeetingResult({
  meeting,
  memberNames,
  onAddMember,
}: {
  meeting: ParsedMeeting;
  memberNames: Record<string, string>;
  onAddMember: (name: string) => void;
}) {
  const attendees = meeting.attendeeIds.map((id) => memberNames[id] ?? "알 수 없음").join(", ");
  return (
    <>
      <p className="mb-3 text-xs leading-5 text-muted">
        날짜: {meeting.date ?? "회의록에서 확인되지 않음"} · 참석:{" "}
        {attendees || "회의록에서 확인되지 않음"}
      </p>
      {meeting.unmatchedNames.length > 0 && (
        <div className={`mb-3 ${NOTICE_CLASS}`}>
          <p>
            팀원과 연결하지 못한 이름이 있습니다. 목록에 있는 팀원이라면 위의 이름 칸에 적고, GitHub
            기록이 없는 팀원이라면 아래에서 추가한 뒤 다시 분석해 주세요.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {meeting.unmatchedNames.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => onAddMember(name)}
                  className="rounded-lg border border-current px-2.5 py-1 text-xs font-medium"
                >
                  {name} 팀원으로 추가
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {meeting.items.length === 0 ? (
        <p className="text-sm text-muted">회의록에서 정리할 항목을 찾지 못했습니다.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {groupMeetingItems(meeting.items).map(({ kind, items }) => (
            <section key={kind}>
              <h4 className="mb-2 flex items-center gap-2 text-xs">
                <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-link">
                  {MEETING_KIND_LABELS[kind]}
                </span>
                <span className="font-normal text-muted">{formatNumber(items.length)}개</span>
              </h4>
              <ul className="grid gap-3 md:grid-cols-2">
                {items.map((item, index) => (
                  <ItemRow key={index} item={item} memberNames={memberNames} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/** 회의록을 입력받아 LLM으로 항목을 뽑고, 항목마다 원문 줄을 근거로 보여 준다. */
export function MeetingNotes({
  rows,
  repo,
  onAnalysisChange,
}: {
  rows: readonly TeamRow[];
  repo: RepoRef;
  /** 현재 입력과 일치하는 분석 결과를 알린다. 입력이 바뀌어 맞지 않으면 null이다. */
  onAnalysisChange: (analysis: MeetingAnalysis | null) => void;
}) {
  const [names, setNames] = useState<MeetingNames>(() => loadNames(repo));
  const [manualMembers, setManualMembers] = useState<ManualMember[]>(() =>
    loadManualMembers(repo),
  );
  const [newMemberName, setNewMemberName] = useState("");
  const [memberMessage, setMemberMessage] = useState<string | null>(null);
  const [notes, setNotes] = useState<MeetingNoteInput[]>(() => [newNote()]);
  const [fileMessage, setFileMessage] = useState<string | null>(null);
  const [state, setState] = useState<MeetingState>({ status: "idle" });
  const fileInput = useRef<HTMLInputElement>(null);

  const members = useMemo<MeetingPerson[]>(
    () => [...rows.filter((row) => row.kind === "member"), ...manualMembers.map(toMeetingPerson)],
    [rows, manualMembers],
  );
  const bundle = useMemo(
    () => buildMeetingRequest(members, names, notes),
    [members, names, notes],
  );
  const problem = findMeetingProblem(bundle.request);
  const sharedNames = findSharedNames(bundle.request.members);
  const loading = state.status === "loading";
  // 팀원 묶음도 결과에 영향을 주므로 행 id까지 함께 비교한다.
  const requestKey = JSON.stringify(bundle);
  const isStale = state.status === "done" && state.requestKey !== requestKey;
  const currentResults = state.status === "done" && !isStale ? state.results : null;

  useEffect(() => {
    const hasMeeting = currentResults?.some((result) => result.status === "ok");
    if (!currentResults || !hasMeeting) {
      onAnalysisChange(null);
      return;
    }
    const namesByRow = Object.fromEntries(
      bundle.request.members.map((member) => [bundle.rowIds[member.id], member.names]),
    );
    onAnalysisChange({ people: members, results: currentResults, names: namesByRow });
  }, [currentResults, members, bundle, onAnalysisChange]);

  function updateNames(row: MeetingPerson, value: string) {
    const next = setRowNames(names, row, value);
    setNames(next);
    saveNames(repo, next);
  }

  function updateManualMembers(next: ManualMember[]) {
    setManualMembers(next);
    saveManualMembers(repo, next);
  }

  function addMember(name: string): boolean {
    const created = createManualMember(name, members, names, newToken());
    if (!created.ok) {
      setMemberMessage(created.error);
      return false;
    }
    updateManualMembers([...manualMembers, created.member]);
    setMemberMessage(`${created.member.name} 님을 추가했습니다.`);
    return true;
  }

  function submitMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addMember(newMemberName)) setNewMemberName("");
  }

  function removeMember(person: MeetingPerson) {
    updateManualMembers(manualMembers.filter((member) => member.id !== person.id));
    updateNames(person, "");
    setMemberMessage(null);
  }

  function updateNote(id: string, patch: Partial<MeetingNoteInput>) {
    setNotes(notes.map((note) => (note.id === id ? { ...note, ...patch } : note)));
  }

  function removeNote(id: string) {
    const rest = notes.filter((note) => note.id !== id);
    setNotes(rest.length > 0 ? rest : [newNote()]);
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    // 같은 파일을 다시 고를 수 있게 비운다.
    event.target.value = "";
    if (files.length === 0) return;

    const loaded: MeetingNoteInput[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error("too large");
        const text = decodeNoteText(await file.arrayBuffer());
        loaded.push(newNote(file.name.replace(/\.(txt|md)$/i, ""), text));
      } catch {
        skipped.push(file.name);
      }
    }

    // 파일을 읽는 동안 바뀐 입력을 덮어쓰지 않도록 최신 값에 덧붙인다. 빈 칸은 파일로 채운다.
    setNotes((current) => {
      const next = [...current.filter((note) => note.title.trim() || note.text.trim()), ...loaded];
      return next.length > 0 ? next : current;
    });
    setFileMessage(
      skipped.length > 0 ? `읽지 못했거나 너무 큰 파일은 뺐습니다: ${skipped.join(", ")}` : null,
    );
  }

  async function analyze() {
    const { request, rowIds } = bundle;
    const titles = Object.fromEntries(request.notes.map((note) => [note.id, note.title]));
    const memberNames = Object.fromEntries(members.map((row) => [row.id, row.displayName]));
    setState({ status: "loading" });

    try {
      const response = await fetch("/api/meetings/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const body: unknown = await response.json();
      setState(
        response.ok
          ? {
              status: "done",
              requestKey,
              results: restoreMemberIds((body as MeetingParseResponse).results, rowIds),
              titles,
              memberNames,
            }
          : { status: "error", message: describeApiError(response.status, body) },
      );
    } catch {
      setState({
        status: "error",
        message: "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  return (
    <Card
      title="회의록"
      titleId="meeting-notes-heading"
      badge={
        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-muted">
          LLM 추출
        </span>
      }
      actions={
        <button
          type="button"
          onClick={analyze}
          disabled={loading || problem !== null}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50"
        >
          {loading ? "분석하는 중…" : state.status === "done" ? "다시 분석하기" : "회의록 분석하기"}
        </button>
      }
      description={
        <>
          회의록에서 할 일·결정·제안·공유 내용을 뽑아 원문과 함께 보여 줍니다. 분석하면 아래
          차트와 표에 회의 수치가 추가되고, 활동 요약과 회고 질문에도 회의 내용이 들어갑니다.
          <span className="block">
            분석을 누르면 회의록과 아래 이름이 이 서비스의 서버를 거쳐 외부 LLM(NOVA AI)으로
            전송됩니다. 이 서비스는 회의록을 저장하지 않으므로 새로고침하면 다시 입력해야 합니다.
          </span>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <fieldset disabled={loading} className="rounded-xl bg-surface-muted p-4">
          <legend className="sr-only">팀원과 회의록에 적힌 이름</legend>
          <p className="text-sm font-semibold">팀원과 회의록에 적힌 이름</p>
          <p className="mb-3 mt-1 text-xs leading-5 text-muted">
            회의록에 다른 이름으로 적혀 있으면 칸에 적어 주세요. 쉼표로 여러 개를 적을 수 있습니다.
            데이터 적재나 조사처럼 GitHub에 기록이 남지 않는 일을 한 팀원은 아래에서 직접 추가할 수
            있습니다. 이름과 추가한 팀원은 이 브라우저에만 저장됩니다.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {members.map((row) => (
              <div key={row.id} className="flex min-w-0 flex-col gap-1 text-xs">
                <div className="flex min-h-5 items-center gap-2">
                  <span className="truncate font-medium">{row.displayName}</span>
                  {isManualId(row.id) && (
                    <>
                      <span className="shrink-0 text-muted">직접 추가</span>
                      <button
                        type="button"
                        aria-label={`${row.displayName} 팀원 목록에서 빼기`}
                        onClick={() => removeMember(row)}
                        className="ml-auto shrink-0 text-link underline"
                      >
                        빼기
                      </button>
                    </>
                  )}
                </div>
                <input
                  type="text"
                  aria-label={`${row.displayName}의 회의록에 적힌 이름`}
                  value={getRowNames(names, row)}
                  onChange={(event) => updateNames(row, event.target.value)}
                  placeholder="예: 홍길동, 길동"
                  className={INPUT_CLASS}
                />
              </div>
            ))}
          </div>
          <form
            onSubmit={submitMember}
            className="mt-4 flex items-center gap-2 border-t border-line pt-4"
          >
            <input
              type="text"
              aria-label="추가할 팀원 이름"
              value={newMemberName}
              maxLength={100}
              onChange={(event) => setNewMemberName(event.target.value)}
              placeholder="GitHub 기록이 없는 팀원 이름"
              className={INPUT_CLASS}
            />
            <button type="submit" className={`shrink-0 ${SUB_BUTTON_CLASS}`}>
              팀원 추가
            </button>
          </form>
          <p role="status" className="mt-2 text-xs text-muted empty:hidden">
            {memberMessage}
          </p>
          {sharedNames.length > 0 && (
            <p className={`mt-3 ${NOTICE_CLASS}`}>
              여러 팀원에게 같은 이름이 있어 구분하기 어렵습니다: {sharedNames.join(", ")}. 같은
              사람이면 아래 표에서 묶어 주세요.
            </p>
          )}
        </fieldset>

        <fieldset disabled={loading} className="flex flex-col gap-3">
          <legend className="sr-only">회의록 입력</legend>
          {notes.map((note, index) => (
            <div key={note.id} className="flex flex-col gap-2 rounded-xl bg-surface-muted p-4">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label={`회의록 ${index + 1} 제목`}
                  value={note.title}
                  maxLength={200}
                  onChange={(event) => updateNote(note.id, { title: event.target.value })}
                  placeholder={`회의록 ${index + 1}`}
                  className={INPUT_CLASS}
                />
                <button
                  type="button"
                  aria-label={`회의록 ${index + 1} 삭제`}
                  onClick={() => removeNote(note.id)}
                  className={`shrink-0 ${SUB_BUTTON_CLASS}`}
                >
                  삭제
                </button>
              </div>
              <textarea
                aria-label={`회의록 ${index + 1} 내용`}
                value={note.text}
                rows={6}
                onChange={(event) => updateNote(note.id, { text: event.target.value })}
                placeholder="회의록 내용을 붙여넣어 주세요."
                className={`${INPUT_CLASS} resize-y leading-6`}
              />
              <p className="text-right text-xs text-muted">
                {formatNumber(note.text.length)} / {formatNumber(MAX_NOTE_LENGTH)}자
              </p>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={notes.length >= MAX_NOTES}
              onClick={() => setNotes([...notes, newNote()])}
              className={SUB_BUTTON_CLASS}
            >
              회의록 추가
            </button>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className={SUB_BUTTON_CLASS}
            >
              파일 불러오기 (.txt, .md)
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              multiple
              hidden
              onChange={addFiles}
            />
          </div>
          {fileMessage && <p className="text-sm text-muted">{fileMessage}</p>}
          {bundle.duplicateTitles.length > 0 && (
            <p className="text-sm text-muted">
              내용이 같은 회의록은 한 번만 분석합니다: {bundle.duplicateTitles.join(", ")}
            </p>
          )}
          {problem && <p className="text-sm text-muted">{problem}</p>}
        </fieldset>

        <div aria-live="polite" className="empty:hidden">
          {loading && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted">
                회의록을 분석하는 중입니다. 길이와 개수에 따라 시간이 걸릴 수 있습니다.
              </p>
              <Skeleton className="h-32" />
            </div>
          )}
          {isStale && (
            <p className={NOTICE_CLASS}>
              회의록이나 이름, 팀원 묶음이 바뀌었습니다. 아래는 바뀌기 전의 분석 결과이고,
              다시 분석할 때까지 차트·표·요약·질문에서 회의 내용을 뺍니다.
            </p>
          )}
          {state.status === "error" && (
            <p
              role="alert"
              className="rounded-xl bg-red-100 px-4 py-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-200"
            >
              {state.message}
            </p>
          )}
        </div>

        {state.status === "done" && (
          <ul className="flex flex-col gap-4">
            {state.results.map((result) => (
              <li key={result.noteId} className="rounded-xl bg-surface-muted p-4">
                <h3 className="mb-1 break-words text-sm font-semibold">
                  {state.titles[result.noteId]}
                </h3>
                {result.status === "failed" ? (
                  <p className="text-sm text-muted">{result.error}</p>
                ) : (
                  <MeetingResult
                    meeting={result.meeting}
                    memberNames={state.memberNames}
                    onAddMember={addMember}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
