import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Eye, Pencil, PowerOff, Sparkles, Square, X } from "lucide-react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { takeAssistantSnapshot, useAssistantSnapshotOffered, useT, type AssistantPageContext, type AssistantPanelProps } from "@openkaldera/app-sdk";
import { ApiError } from "@openkaldera/sdk";
import type { VolcanoRef } from "@openkaldera/registry/volcanoes";
import { Alert, Badge, Button, Checkbox, CopyButton, EmptyState, ErrorState, IconButton, Loading } from "@openkaldera/ui";
import { useConversation, useRate, useStatus, type StoredTurn } from "../api";
import { chipParts, toPageContext } from "../context";
import { ask, cancel, isRunning, problemKind, useLiveTurn, type LiveTool, type LiveTurn, type Segment } from "../live";
import { assistantMessages } from "../messages";
import { pngImage, type TurnImage } from "../stream";
import { Briefing } from "./Briefing";
import { answerText, followUps } from "./followUps";
import { MentionList, mentionAt, useMentions, type Mention } from "./Mentions";
import { Feedback, Problem, Segments, Sources, ToolsLine } from "./Answer";

/** The paragraphs finished so far: all but the last while the text still streams. */
export function finishedParagraphs(text: string, streaming: boolean): string[] {
  const parts = text.split(/\n{2,}/).map((p) => p.replace(/\[c\d+\]/g, "").trim()).filter(Boolean);
  return streaming ? parts.slice(0, -1) : parts;
}

const liveText = (segs: Segment[]) => segs.map((s) => (s.kind === "text" ? s.text : s.block.kind === "text" ? s.block.text : "")).join("\n\n");

/** Announces the answer per finished paragraph, never per token, and says when it ends. */
function useAnnouncer(live: LiveTurn | null) {
  const t = useT(assistantMessages);
  const [message, setMessage] = useState("");
  const seen = useRef({ question: "", n: 0, ended: false });
  useEffect(() => {
    if (!live) return;
    const running = isRunning(live);
    const done = finishedParagraphs(liveText(live.segments), running);
    // An answer that had already ended when the panel opened is not read out again.
    if (seen.current.question !== live.question) seen.current = { question: live.question, n: running ? 0 : done.length, ended: !running };
    const out = done.slice(seen.current.n);
    seen.current.n = Math.max(seen.current.n, done.length);
    if (!running && !seen.current.ended) {
      seen.current.ended = true;
      out.push(live.status === "cancelled" ? t("announceStopped") : live.status === "failed" ? t("announceFailed") : t("announceDone"));
    }
    if (out.length > 0) setMessage(out.join(" "));
  }, [live, t]);
  return message;
}

type ShownTurn = {
  key: string;
  id: string | null;
  question: string;
  segments: Segment[];
  tools: LiveTool[];
  citations: StoredTurn["citations"];
  status: LiveTurn["status"] | StoredTurn["status"];
  problem?: LiveTurn["problem"];
  stop?: string;
  feedback?: "up" | "down" | null;
  live: boolean;
};

function fromStored(x: StoredTurn): ShownTurn {
  return {
    key: x.id,
    id: x.id,
    question: x.question,
    segments: x.blocks.map((block) => ({ kind: "block", block })),
    tools: x.tools.map((tool, i) => ({ call: tool.call ?? String(i), tool: tool.tool ?? "", label: tool.tool ?? "", ok: tool.ok, ms: tool.ms, done: true })),
    citations: x.citations,
    status: x.status,
    stop: x.stop,
    feedback: x.feedback,
    live: false,
  };
}

function fromLive(x: LiveTurn): ShownTurn {
  return { key: `live:${x.id ?? x.question}`, id: x.id, question: x.question, segments: x.segments, tools: x.tools, citations: [], status: x.status, problem: x.problem, stop: x.stop, live: true };
}

/** The stored turns with the one being answered: the live copy wins until the stored one has finished. */
export function mergeTurns(stored: StoredTurn[], live: LiveTurn | null): ShownTurn[] {
  const out = stored.filter((x) => !(live && x.id === live.id && (isRunning(live) || x.status === "running"))).map(fromStored);
  if (live && !(live.id && stored.some((x) => x.id === live.id && x.status !== "running" && !isRunning(live)))) out.push(fromLive(live));
  return out;
}

const STOP_NOTES: Record<string, "stopRefusal" | "stopLength" | "stopTools" | "stopTime"> = {
  refusal: "stopRefusal",
  max_tokens: "stopLength",
  cap_tokens: "stopLength",
  cap_tool_calls: "stopTools",
  cap_time: "stopTime",
};

function TurnView({ turn, conversation, compact, onReuse }: { turn: ShownTurn; conversation: string | null; compact: boolean; onReuse: (question: string) => void }) {
  const t = useT(assistantMessages);
  const rate = useRate(conversation ?? "");
  const running = turn.status === "sending" || turn.status === "streaming" || turn.status === "running";
  return (
    <article aria-label={t("turnLabel", { question: turn.question.slice(0, 80) })} aria-busy={running} className={clsx("flex flex-col", compact ? "gap-1.5" : "gap-2")}>
      <div className="group flex max-w-[90%] items-center gap-1 self-end">
        <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          <IconButton icon={Pencil} label={t("reuse")} onClick={() => onReuse(turn.question)} />
        </span>
        <div className="min-w-0 rounded-2xl bg-accent-soft px-3 py-1.5 text-sm text-fg">
          <span className="sr-only">{t("you")}: </span>
          <span className="whitespace-pre-wrap break-words">{turn.question}</span>
        </div>
      </div>
      <ToolsLine tools={turn.tools} running={running} />
      {turn.status === "sending" && turn.tools.length === 0 && <p className="text-xs text-fg-muted">{t("thinking")}</p>}
      <Segments segments={turn.segments} citations={turn.citations} conversation={conversation} />
      {turn.problem && <Problem problem={turn.problem} />}
      {turn.status === "cancelled" && <p className="text-xs text-fg-muted">{t("stopped")}</p>}
      {turn.stop && STOP_NOTES[turn.stop] && <p className="text-xs text-warn">{t(STOP_NOTES[turn.stop]!)}</p>}
      {turn.status === "failed" && !turn.problem && <p className="text-xs text-bad">{t("problemFailed")}</p>}
      <Sources citations={turn.citations} />
      {!turn.live && turn.id && conversation && turn.status === "finished" && (
        <div className="flex flex-wrap items-center gap-1">
          <CopyButton text={answerText(turn.segments, turn.citations, t("sources"), window.location.origin)} label={t("copyAnswer")} variant="ghost" />
          <Feedback value={turn.feedback} busy={rate.isPending} onRate={(rating, reason) => rate.mutate({ turn: turn.id!, rating, reason })} />
        </div>
      )}
    </article>
  );
}

const CHIP = "rounded-2xl border border-line px-3 py-1.5 text-start text-fg-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent";

/** The person's switch for the page's context: what is shared, and × to leave it out. */
function ContextChip({ page, ctx, shared, onShared }: { page: AssistantPanelProps["page"]; ctx: AssistantPageContext | null; shared: boolean; onShared: (v: boolean) => void }) {
  const t = useT(assistantMessages);
  if (!page) return null;
  const parts = chipParts(page.appName, ctx, { event: (v) => t("chipEvent", { event: v }), channels: (n) => t("chipChannels", { count: n }), stations: (n) => t("chipStations", { count: n }), window: t("chipWindow") });
  // On its own page only the volcano is worth naming.
  if (page.app === "assistant" && parts.length > 1) parts.shift();
  if (!shared) {
    return (
      <div className="flex items-center gap-2 text-xs text-fg-muted">
        <span>{t("contextLeftOut")}</span>
        <button type="button" onClick={() => onShared(true)} className="rounded px-1 font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent">
          {t("contextShare")}
        </button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1 self-start rounded-md border border-line bg-surface-2 py-0.5 ps-2 pe-0.5 text-xs text-fg" title={t("contextHint")}>
      <Eye aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
      <span className="sr-only">{t("contextShared")}: </span>
      <span className="min-w-0 truncate">{parts.join(" · ")}</span>
      <button
        type="button"
        onClick={() => onShared(false)}
        aria-label={t("contextRemove")}
        title={t("contextRemove")}
        className="flex size-6 shrink-0 items-center justify-center rounded text-fg-muted hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * A conversation: its turns, the answer streaming in, the page's context and the composer. Used in the shell's
 * panel (compact, with the page's context) and on the assistant's own page.
 */
export function Chat({
  conversation,
  onConversation,
  page = null,
  pageContext = null,
  compact = false,
  app,
  volcano = null,
}: {
  conversation: string | null;
  onConversation: (id: string) => void;
  page?: AssistantPanelProps["page"];
  pageContext?: AssistantPageContext | null;
  compact?: boolean;
  /** The app a new conversation is started from. */
  app?: string;
  /** The volcano a new conversation opens with. */
  volcano?: VolcanoRef | null;
}) {
  const t = useT(assistantMessages);
  const qc = useQueryClient();
  const status = useStatus();
  const detail = useConversation(conversation);
  const live = useLiveTurn(conversation);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [option, setOption] = useState(0);
  const [shut, setShut] = useState(-1);
  const [away, setAway] = useState(false);
  const listId = useId();
  const [shared, setShared] = useState(true);
  const [includeView, setIncludeView] = useState(false);
  const [deep, setDeep] = useState(false);
  const [viewFailed, setViewFailed] = useState(false);
  const viewOffered = useAssistantSnapshotOffered();
  const [startProblem, setStartProblem] = useState<LiveTurn["problem"] | null>(null);
  const [starting, setStarting] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);
  const announce = useAnnouncer(live);
  const running = isRunning(live) || starting;
  const turns = mergeTurns(detail.data?.turns ?? [], live);
  const lastKey = turns.length ? `${turns.length}:${JSON.stringify(turns[turns.length - 1]!.segments).length}:${turns[turns.length - 1]!.tools.length}` : "";

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lastKey]);

  // Charts and tables arrive after their answer; who reads the latest stays there.
  useEffect(() => {
    const el = scroller.current;
    const content = el?.firstElementChild;
    if (!content || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [lastKey]);

  // A view is sent only at the person's request, when the site's policy and the provider allow images.
  const canIncludeView = !!status.data?.images && viewOffered && shared;

  const mention = mentionAt(text, caret);
  const typing = mention && mention.from !== shut ? mention : null;
  const mentions = useMentions(typing?.word ?? null);
  const listing = typing !== null && mentions.length > 0;
  const chosen = Math.min(option, mentions.length - 1);
  const insert = (m: Mention) => {
    if (!typing) return;
    const head = `${text.slice(0, typing.from)}${m.insert} `;
    setText(head + text.slice(caret));
    setCaret(head.length);
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(head.length, head.length);
    });
  };
  const put = (q: string) => {
    setText(q);
    setCaret(q.length);
    composer.current?.focus();
  };

  const send = async (asked?: string) => {
    const q = (asked ?? text).trim();
    if (!q || running) return;
    setStartProblem(null);
    if (asked === undefined) setText("");
    setStarting(true);
    setViewFailed(false);
    pinned.current = true;
    let images: TurnImage[] | undefined;
    if (includeView && canIncludeView) {
      const png = await takeAssistantSnapshot()
        .then((b) => (b ? pngImage(b) : null))
        .catch(() => null);
      if (png) images = [png];
      else setViewFailed(true);
      setIncludeView(false);
    }
    const problem = await ask({ qc, conversation, text: q, context: shared ? toPageContext(page, pageContext) : undefined, deep, images, app, onConversation }).finally(() => setStarting(false));
    if (problem) {
      setStartProblem(problem);
      setText(q);
    }
  };

  if (status.isPending) return <Loading label={t("loading")} />;
  if (status.isError) {
    const e = status.error;
    const kind = e instanceof ApiError ? problemKind(e) : null;
    if (kind === "forbidden") return <EmptyState headingLevel={compact ? 3 : 2} icon={Sparkles} title={t("noAccess")} description={t("noAccessHint")} />;
    if (kind === "off") return <Off compact={compact} />;
    if (kind === "iam") return <ErrorState error={new Error(t("problemIam"))} onRetry={() => status.refetch()} />;
    return <ErrorState error={e} onRetry={() => status.refetch()} />;
  }
  if (status.data.mode === "off") return <Off compact={compact} />;

  const capped = status.data.allowance.site_capped;
  // On its own page a new conversation starts in the middle, as a question; then the composer moves to the bottom.
  const fresh = !compact && !conversation && turns.length === 0;
  const last = turns[turns.length - 1];
  const suggestions = last && !running && !last.live && last.status === "finished" ? followUps(last.segments) : [];
  const options = (
    <div className="flex flex-wrap items-center gap-x-3">
      {canIncludeView && (
        <span title={t("includeViewHelp")}>
          <Checkbox size="xs" checked={includeView} onChange={setIncludeView}>
            {t("includeView")}
          </Checkbox>
        </span>
      )}
      <span title={t("deepAnalysisHelp")}>
        <Checkbox size="xs" checked={deep} onChange={setDeep}>
          {t("deepAnalysis")}
        </Checkbox>
      </span>
    </div>
  );
  const chip = <ContextChip page={page} ctx={pageContext} shared={shared} onShared={setShared} />;
  const submit = running ? (
    <Button type="button" variant="secondary" size="sm" onClick={() => conversation && cancel(conversation)} aria-label={t("stop")} title={t("stop")}>
      <Square aria-hidden className="size-3.5" />
      <span className={clsx(compact && "sr-only")}>{t("stop")}</span>
    </Button>
  ) : (
    <Button type="submit" variant="primary" size="sm" disabled={!text.trim()} aria-label={t("send")} title={t("sendHint")}>
      <ArrowUp aria-hidden className="size-4" />
      <span className={clsx(compact && "sr-only")}>{t("send")}</span>
    </Button>
  );
  return (
    <div className={clsx("flex min-h-0 flex-1 flex-col", fresh && "justify-center overflow-y-auto pb-[12dvh]")}>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
        }}
        className={clsx(fresh ? "shrink-0" : "min-h-0 flex-1 overflow-y-auto", compact ? "px-3 py-2" : "px-4 py-4")}
      >
        {detail.isError ? (
          <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
        ) : conversation && detail.isPending && !live ? (
          <Loading label={t("loading")} />
        ) : fresh ? (
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-2 text-center">
            <Sparkles aria-hidden className="size-7 text-accent" />
            <p className="text-2xl font-semibold text-balance text-fg">{volcano ? t("emptyVolcano", { volcano: volcano.name }) : t("emptyChat")}</p>
            <p className="text-sm text-fg-muted">{t("emptyHint")}</p>
          </div>
        ) : turns.length === 0 ? (
          <div className="flex flex-col gap-2 py-4 text-sm text-fg-muted">
            <p className="font-medium text-fg">{t("emptyChat")}</p>
            <p>{t("emptyChatHint")}</p>
          </div>
        ) : (
          <div className={clsx("flex flex-col", compact ? "gap-4" : "gap-8 mx-auto w-full max-w-3xl")}>
            {turns.map((turn) => (
              <TurnView key={turn.key} turn={turn} conversation={conversation} compact={compact} onReuse={put} />
            ))}
            {suggestions.length > 0 && (
              <ul aria-label={t("followUps")} className="flex flex-wrap gap-2">
                {suggestions.map((k) => (
                  <li key={k}>
                    <button type="button" onClick={() => void send(t(k))} className={clsx(CHIP, compact ? "text-xs" : "text-sm")}>
                      {t(k)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <form
        className={clsx("relative flex shrink-0 flex-col gap-1.5", compact ? "border-t border-line px-3 py-2" : "mx-auto w-full max-w-200 px-4 pb-3 pt-1")}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {away && !fresh && (
          <button
            type="button"
            aria-label={t("toLatest")}
            title={t("toLatest")}
            onClick={() => {
              const el = scroller.current;
              if (el) el.scrollTop = el.scrollHeight;
              composer.current?.focus();
            }}
            className="absolute bottom-full start-1/2 z-10 mb-2 flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-line bg-surface text-fg shadow-card hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent rtl:translate-x-1/2"
          >
            <ArrowDown aria-hidden className="size-4" />
          </button>
        )}
        {startProblem && <Problem problem={startProblem} />}
        {status.data.mode === "replay" && (
          <span className="self-start">
            <Badge tone="warn">{t("testMode")}</Badge>
          </span>
        )}
        {capped && (
          <Alert type="warning" announce={false}>
            {t("siteCapped")}
          </Alert>
        )}
        {compact && chip}
        {viewFailed && <p className="text-xs text-warn">{t("includeViewFailed")}</p>}
        {compact && options}
        <div
          className={clsx(
            "relative",
            compact
              ? "flex items-end gap-2"
              : "flex flex-col gap-1 rounded-2xl border border-line bg-surface p-2 shadow-sm focus-within:outline-2 focus-within:outline-accent",
          )}
        >
          {listing && <MentionList id={listId} items={mentions} active={chosen} onChoose={insert} onActive={setOption} />}
          <textarea
            ref={composer}
            data-autofocus
            aria-label={t("composerLabel")}
            placeholder={t("composerPlaceholder")}
            value={text}
            maxLength={8000}
            rows={2}
            aria-autocomplete="list"
            aria-controls={listing ? listId : undefined}
            aria-activedescendant={listing ? `${listId}-${chosen}` : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
              setOption(0);
              if (!e.target.value.includes("@")) setShut(-1);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onFocus={() => setShut(-1)}
            onBlur={() => setShut(mention?.from ?? -1)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (listing) {
                const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (step) setOption((chosen + step + mentions.length) % mentions.length);
                else if (e.key === "Enter" || e.key === "Tab") insert(mentions[chosen]!);
                else if (e.key === "Escape") setShut(typing.from);
                else return;
                e.preventDefault();
                return;
              }
              if (e.key === "ArrowUp" && text === "" && turns.length > 0) {
                e.preventDefault();
                put(turns[turns.length - 1]!.question);
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            className={clsx(
              "resize-none text-fg placeholder:text-fg-subtle",
              compact
                ? "min-h-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-accent"
                : "field-sizing-content max-h-60 min-h-12 w-full bg-transparent px-2 py-1 text-base focus:outline-none",
            )}
          />
          {compact ? (
            submit
          ) : (
            <div className="flex items-end justify-between gap-2 ps-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                {chip}
                {options}
              </div>
              {submit}
            </div>
          )}
        </div>
        {fresh && volcano && <Briefing volcano={volcano} onAsk={(q) => void send(q)} disabled={running} />}
        {fresh && !volcano && (
          <ul className="mt-2 flex flex-wrap justify-center gap-2">
            {(["example1", "example2", "example3"] as const).map((k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => put(t(k))}
                  className={clsx(CHIP, "text-sm")}
                >
                  {t(k)}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className={clsx("text-xs text-fg-subtle", !compact && "text-center")}>{t("readOnlyNote")}</p>
      </form>
    </div>
  );
}

function Off({ compact }: { compact: boolean }) {
  const t = useT(assistantMessages);
  return (
    <div className="p-3">
      <EmptyState
        headingLevel={compact ? 3 : 2}
        icon={PowerOff}
        title={t("offTitle")}
        description={t("offHint")}
        action={
          <Link to="/assistant/settings" className="text-sm font-medium text-link hover:underline">
            {t("offSettings")}
          </Link>
        }
      />
    </div>
  );
}
