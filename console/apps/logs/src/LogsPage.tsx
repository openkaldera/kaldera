import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { ArrowUp, ChevronDown, Ellipsis, FilterX, Link2, PanelLeftClose, PanelLeftOpen, RefreshCw, SearchX, ZoomOut } from "lucide-react";
import { ApiError, LOG_LEVELS, useLogLines, useLogServices, useLogStations, useLogVolume, usePlatformPermissions, type LogLevel, type LogLine } from "@openkaldera/sdk";
import { Button, buttonClass, Drawer, EmptyState, ErrorState, IconButton, Loading, Menu, PageHeader, SegmentedControl, StatusBadge, Toggle } from "@openkaldera/ui";
import { clampWidth, COLUMNS, DETAIL_MAX, DETAIL_MIN, lineId, seriesTotals, shownLines, zoomOut, type Column } from "./analysis";
import { DetailBody, DetailHeader } from "./Detail";
import { Facets } from "./Facets";
import { DebouncedField, LevelChips, NamePicker, RangePicker } from "./Filters";
import { usePrefs, useWide } from "./hooks";
import { LineTable, type LineTableHandle } from "./LineTable";
import { bucketRange, chartData, CLEARED, FOLLOW_MS, isFiltered, isLive, levelCounts, OTHER, parseView, resolveRange, toFilters, updateView, verdictOf, type View } from "./model";
import { Patterns } from "./Patterns";
import { levelLabel, rangePhrase, stepText, useLogsT } from "./text";
import { useTail } from "./useTail";
import { ServiceLegend, VolumeChart } from "./VolumeChart";

export function LogsPage() {
  const t = useLogsT();
  const perms = usePlatformPermissions(["logs.lines.read"]);
  if (perms.pending) return <Loading label={t("loadingIdentity")} />;
  if (!perms.can("logs.lines.read"))
    return (
      <div className="p-[min(1rem,var(--d-pad))] sm:p-[var(--d-gap-l)]">
        <PageHeader title={t("title")} description={t("description")} />
        <EmptyState headingLevel={2} title={t("noPermission")} description={t("noPermissionBody")} />
      </div>
    );
  return <LogsView />;
}

export function useView() {
  const [params, setParams] = useSearchParams();
  const view = useMemo(() => parseView(params), [params]);
  const set = useCallback(
    (patch: Partial<View>, replace = false) => setParams((prev) => updateView(prev, patch), { replace }),
    [setParams],
  );
  return { view, set };
}

const typing = (el: Element | null) => !!el && (el.matches("input, textarea, select, [contenteditable=''], [contenteditable='true']") || !!el.closest("[role=dialog][aria-modal=true]"));

/** What is set once and left: the columns, wrapping, and a link to the view. */
function MoreMenu({ hidden, wrap, onChange }: { hidden: Column[]; wrap: boolean; onChange: (p: { hidden?: Column[]; wrap?: boolean }) => void }) {
  const t = useLogsT();
  const [done, setDone] = useState<"" | "ok" | "failed">("");
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(""), 2500);
    return () => clearTimeout(id);
  }, [done]);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setDone("ok");
    } catch {
      setDone("failed");
    }
  };
  const names: Record<Column, string> = { time: t("colTime"), level: t("colLevel"), source: t("colSource") };
  return (
    <>
      <span role="status" className={clsx("text-xs", done ? "text-fg-muted" : "sr-only")}>
        {done === "ok" ? t("shareDone") : done === "failed" ? t("shareFailed") : ""}
      </span>
      <Menu
        label={t("viewOptions")}
        className={buttonClass("ghost", "sm", true)}
        items={[
          ...COLUMNS.map((c) => ({
            key: c,
            label: t("showColumn", { name: names[c] }),
            toggle: true,
            checked: !hidden.includes(c),
            onSelect: () => onChange({ hidden: hidden.includes(c) ? hidden.filter((x) => x !== c) : [...hidden, c] }),
          })),
          { key: "wrap", label: t("wrap"), toggle: true, checked: wrap, onSelect: () => onChange({ wrap: !wrap }) },
          { key: "share", label: t("share"), icon: Link2, rule: true, onSelect: share },
        ]}
      >
        <Ellipsis aria-hidden className="size-4" />
      </Menu>
    </>
  );
}

/** The detail pane beside the lines, wide screens only; its left edge resizes it, by pointer or arrow keys. */
function DetailPane({ width, onWidth, onClose, children }: { width: number; onWidth: (w: number) => void; onClose: () => void; children: ReactNode }) {
  const t = useLogsT();
  const titleId = useId();
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [w, setW] = useState(width);
  useEffect(() => setW(width), [width]);
  const onKey = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 80 : 20;
    if (e.key === "ArrowLeft") onWidth(clampWidth(w + step));
    else if (e.key === "ArrowRight") onWidth(clampWidth(w - step));
    else return;
    e.preventDefault();
  };
  return (
    <aside
      aria-labelledby={titleId}
      style={{ width: w }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="relative flex shrink-0 flex-col border-s border-line bg-surface"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("resizeDetail")}
        aria-valuemin={DETAIL_MIN}
        aria-valuemax={DETAIL_MAX}
        aria-valuenow={w}
        tabIndex={0}
        onKeyDown={onKey}
        onPointerDown={(e: ReactPointerEvent) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, w };
        }}
        onPointerMove={(e) => drag.current && setW(clampWidth(drag.current.w + drag.current.x - e.clientX))}
        onPointerUp={() => {
          if (drag.current) onWidth(w);
          drag.current = null;
        }}
        className="absolute inset-y-0 -start-1 z-20 w-2 cursor-col-resize hover:bg-accent/30 focus-visible:bg-accent/40 focus-visible:outline-none"
      />
      <DetailHeader onClose={onClose} titleId={titleId} />
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}

/**
 * The logs explorer: one toolbar, facets on the left, the volume strip and the lines in the middle, the open line on
 * the right; the filters are in the URL. With `station`, only that station's lines, sized to sit in its page, with
 * `actions` in the toolbar.
 */
export function LogsView({ station, actions }: { station?: string; actions?: ReactNode } = {}) {
  const t = useLogsT();
  const qc = useQueryClient();
  const { view, set } = useView();
  const [prefs, setPrefs] = usePrefs();
  const wide = useWide();
  const roomy = useWide(640);
  const [facetsOpen, setFacetsOpen] = useState(false);
  const [refreshed, setRefreshed] = useState(0);
  const table = useRef<LineTableHandle>(null);
  const search = useRef<HTMLInputElement>(null);
  const embedded = !!station;
  const facetsId = useId();

  const filters = useMemo(() => toFilters(station ? { ...view, stations: [station], notStations: [] } : view), [view, station]);
  const span = { lastSeconds: filters.lastSeconds, start: filters.start, end: filters.end };
  const live = isLive(view);
  const following = view.follow && live;
  const poll = { refetchInterval: following ? FOLLOW_MS : (false as const) };

  const services = useLogServices({ ...span, stations: station ? [station] : undefined });
  const stations = useLogStations(span, { enabled: !station });
  const byLevel = useLogVolume({ ...filters, levels: undefined }, "level", poll);
  const byService = useLogVolume({ ...filters, services: undefined, notServices: undefined }, "service", poll);
  const byStation = useLogVolume({ ...filters, stations: undefined, notStations: undefined }, "station", { ...poll, enabled: !station });
  const volume = useLogVolume(filters, view.by, poll);
  const lines = useLogLines(filters, 200);
  const { tail, pause, resume } = useTail(filters, lines.lines, following, refreshed);

  const shown = useMemo(() => {
    const all = shownLines(tail, lines.lines);
    // The lines left out are left out here too, in case the service does not know the filter.
    const ns = filters.notServices ?? [];
    const nst = filters.notStations ?? [];
    return ns.length || nst.length ? all.filter((l) => !ns.includes(l.service) && !(l.station && nst.includes(l.station))) : all;
  }, [tail, lines.lines, filters.notServices, filters.notStations]);

  const counts = levelCounts(byLevel.data);
  const verdict = verdictOf(counts);
  const range = rangePhrase(t, view.range);
  const chart = useMemo(() => (volume.data && volume.data.by === view.by ? chartData(volume.data) : null), [volume.data, view.by]);
  const filtered = isFiltered(view, { station: embedded });
  const labelOf = (k: string) => (view.by === "level" ? ((LOG_LEVELS as readonly string[]).includes(k) ? levelLabel(t, k as LogLevel) : k) : k === OTHER ? t("other") : k);
  const { start: from, end: to } = resolveRange(view.range, Date.now());
  const withDate = to - from > 86400_000;
  const openLine = view.line ? (shown.find((l) => lineId(l) === view.line) ?? null) : null;

  const failure = byLevel.error ?? volume.error ?? lines.error;
  const retry = () => {
    setRefreshed((n) => n + 1);
    return qc.invalidateQueries({ queryKey: ["logs"] });
  };
  const open = useCallback((l: LogLine | null) => set({ line: l ? lineId(l) : "" }, true), [set]);
  const closeDetail = () => {
    set({ line: "" }, true);
    table.current?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(document.activeElement)) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if ((e.key === "j" || e.key === "k") && (document.activeElement === document.body || document.activeElement?.id === "main")) {
        e.preventDefault();
        table.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const sidebarShown = wide ? prefs.sidebar : facetsOpen;
  const requestField = (className: string) => (
    <DebouncedField mono label={t("requestId")} placeholder={t("requestIdPlaceholder")} value={view.requestId} onCommit={(requestId) => set({ requestId }, true)} className={className} />
  );
  const facets = (
    <Facets
      request={requestField("w-full")}
      view={view}
      set={(patch) => set(patch)}
      levelCounts={counts}
      services={{ totals: seriesTotals(byService.data?.by === "service" ? byService.data : undefined), known: services.data ?? [] }}
      stations={station ? undefined : { totals: byStation.error ? null : seriesTotals(byStation.data?.by === "station" ? byStation.data : undefined), known: stations.data ?? [] }}
    />
  );
  const detail = view.line ? <DetailBody openId={view.line} loaded={openLine} view={view} set={set} fixedStation={embedded} onClose={closeDetail} /> : null;

  const facetsBeside = wide && prefs.sidebar;

  const toolbar = (
    <div role="toolbar" aria-label={t("filtersLabel")} className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-[min(0.75rem,var(--d-pad))] py-2">
      {!embedded && <h1 className="me-1 text-base font-semibold text-fg">{t("title")}</h1>}
      <IconButton
        icon={sidebarShown ? PanelLeftClose : PanelLeftOpen}
        label={sidebarShown ? t("hideFacets") : t("showFacets")}
        aria-expanded={sidebarShown}
        onClick={() => (wide ? setPrefs({ sidebar: !prefs.sidebar }) : setFacetsOpen(!facetsOpen))}
      />
      <DebouncedField ref={search} search shortcut="/" label={t("search")} placeholder={t("searchPlaceholder")} value={view.q} onCommit={(q) => set({ q }, true)} className="order-3 w-full sm:order-none sm:w-auto sm:min-w-52 sm:max-w-xl sm:flex-1" />
      <div className="order-2 sm:order-none">
        <RangePicker range={view.range} onChange={(r) => set({ range: r })} />
      </div>
      {!facetsBeside && (
        <>
          <div className="hidden sm:block">
            <LevelChips levels={view.levels} counts={counts} onChange={(levels) => set({ levels })} />
          </div>
          <NamePicker
            className="hidden sm:block"
            all={services.data ?? []}
            selected={view.services}
            onChange={(s) => set({ services: s, notServices: view.notServices.filter((x) => !s.includes(x)) })}
            text={{ legend: t("services"), all: t("servicesAll"), some: (count) => t("servicesSome", { count }), none: t("servicesNone") }}
          />
          {!station && (
            <NamePicker
              className="hidden sm:block"
              all={stations.data ?? []}
              selected={view.stations}
              onChange={(s) => set({ stations: s, notStations: view.notStations.filter((x) => !s.includes(x)) })}
              text={{ legend: t("stations"), all: t("stationsAll"), some: (count) => t("stationsSome", { count }), none: t("stationsNone") }}
            />
          )}
        </>
      )}
      {view.requestId && !facetsBeside && requestField("hidden sm:block sm:w-44")}
      {filtered && <IconButton icon={FilterX} label={t("clearFilters")} onClick={() => set(station ? CLEARED : { ...CLEARED, stations: view.stations })} />}
      <div className="order-1 ms-auto flex flex-wrap items-center gap-2 sm:order-none">
        {actions}
        <span title={live ? t("followHint") : t("followNeedsNow")}>
          <Toggle checked={following} disabled={!live} description={live ? undefined : t("followNeedsNow")} onChange={(follow) => set({ follow }, true)}>
            {t("follow")}
          </Toggle>
        </span>
        <IconButton icon={RefreshCw} label={t("refresh")} onClick={retry} />
        <MoreMenu hidden={prefs.hidden} wrap={prefs.wrap} onChange={(p) => setPrefs(p)} />
      </div>
    </div>
  );

  const quiet = chart?.max === 0;
  const histogram = (
    <section aria-label={t("volumeTitle")} className="border-b border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-[var(--d-gap-s)] gap-y-1 px-[min(0.75rem,var(--d-pad))] py-1">
        {!quiet && (
          <button
            type="button"
            aria-expanded={prefs.histogram}
            aria-label={t("volumeTitle")}
            title={t("volumeTitle")}
            onClick={() => setPrefs({ histogram: !prefs.histogram })}
            className="inline-flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <ChevronDown aria-hidden className={clsx("size-4 transition-transform", !prefs.histogram && "-rotate-90")} />
          </button>
        )}
        <span role="status" className="contents">
          <StatusBadge status={verdict.status}>{t(verdict.key, { errors: verdict.errors, warnings: verdict.warnings, range })}</StatusBadge>
          {counts && verdict.total > 0 && <span className="hidden text-xs tabular-nums text-fg-muted sm:inline">{t(filtered ? "totalFiltered" : "total", { total: verdict.total })}</span>}
        </span>
        {volume.data && !quiet && prefs.histogram && <span className="hidden text-xs text-fg-subtle md:inline">{t("perStep", { step: stepText(volume.data.step_seconds) })}</span>}
        {chart && !quiet && prefs.histogram && view.by === "service" && (
          <div className="hidden min-w-0 flex-1 lg:block">
            <ServiceLegend chart={chart} labelOf={labelOf} />
          </div>
        )}
        <div className="ms-auto flex items-center gap-1">
          {view.range.kind === "custom" && (
            <Button size="sm" variant="ghost" onClick={() => set({ range: zoomOut(view.range, Date.now()) })}>
              <ZoomOut aria-hidden className="size-4" />
              {t("zoomOut")}
            </Button>
          )}
          <SegmentedControl
            size="xs"
            label={t("byLabel")}
            value={view.by}
            onChange={(by) => set({ by }, true)}
            options={[
              { value: "level", label: t("byLevel") },
              { value: "service", label: t("byService") },
            ]}
          />
        </div>
      </div>
      {prefs.histogram && !quiet && (
        <div className="px-[min(0.75rem,var(--d-pad))] pb-1">
          {chart ? (
            <VolumeChart
              chart={chart}
              by={view.by}
              height={wide ? 88 : 48}
              label={t("chartLabel", { range })}
              labelOf={labelOf}
              onPick={(a, b) => {
                const r = bucketRange(chart, a, b);
                if (r) set({ range: r, follow: false });
              }}
            />
          ) : (
            <div style={{ height: (wide ? 88 : 48) + 18 }} className="animate-pulse rounded bg-surface-2 motion-reduce:animate-none" />
          )}
        </div>
      )}
    </section>
  );

  const linesBar = (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-[min(0.75rem,var(--d-pad))] py-1">
      <SegmentedControl
        size="xs"
        label={t("modeLabel")}
        value={view.mode}
        onChange={(mode) => set({ mode }, true)}
        options={[
          { value: "lines", label: t("linesTitle") },
          { value: "patterns", label: t("patterns") },
        ]}
      />
      <span className="text-xs tabular-nums text-fg-muted">
        {lines.data ? (view.mode === "patterns" ? t("patternsOf", { count: shown.length }) : t(lines.truncated ? "linesMore" : "linesShown", { count: shown.length })) : ""}
      </span>
      {following && (
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
          <span aria-hidden className={clsx("size-2 rounded-full", tail.paused ? "bg-warn" : "bg-ok motion-safe:animate-pulse")} />
          {tail.paused ? t("followPaused") : t("followLive")}
        </span>
      )}
    </div>
  );

  const body = lines.isPending ? (
    <Loading label={t("loading")} />
  ) : shown.length === 0 ? (
    <div className="overflow-y-auto p-[min(1rem,var(--d-pad))]">
      <EmptyState
        headingLevel={2}
        icon={SearchX}
        title={t("noLines")}
        description={t(station ? "noLinesStationBody" : "noLinesBody")}
        action={filtered ? <Button onClick={() => set(station ? CLEARED : { ...CLEARED, stations: view.stations })}>{t("clearFilters")}</Button> : undefined}
      />
    </div>
  ) : view.mode === "patterns" ? (
    <Patterns lines={shown} onSearch={(q) => set({ q, mode: "lines" })} onOpen={(l) => set({ line: lineId(l), mode: "lines" })} />
  ) : (
    <LineTable
      ref={table}
      lines={shown}
      openId={view.line}
      onOpen={open}
      hidden={prefs.hidden}
      wrap={prefs.wrap}
      showStation={!station}
      stacked={!roomy}
      withDate={withDate}
      q={view.q}
      hasMore={lines.truncated}
      loadingMore={lines.isFetchingNextPage}
      onLoadOlder={() => lines.fetchNextPage()}
      onTop={(top) => following && (top ? tail.paused && resume() : !tail.paused && pause())}
    />
  );

  return (
    <div
      className={clsx(
        "flex flex-col overflow-hidden bg-canvas",
        embedded ? "h-[min(80vh,60rem)] min-h-[32rem] rounded-xl" : "-mx-2 -mb-4 -mt-2 h-[calc(100dvh-3rem)] sm:-mx-3 lg:m-0",
      )}
    >
      {toolbar}
      {failure ? (
        <div className="overflow-y-auto p-[min(1rem,var(--d-pad))]">
          <ErrorState error={failure instanceof ApiError && failure.status === 502 ? new ApiError(502, t("unavailable")) : failure} onRetry={retry} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {facetsBeside && (
            <aside aria-labelledby={facetsId} className="w-60 shrink-0 overflow-y-auto border-e border-line bg-surface">
              <h2 id={facetsId} className="sr-only">
                {t("facets")}
              </h2>
              {facets}
            </aside>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            {histogram}
            {linesBar}
            <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
              {following && tail.pending.length > 0 && (
                <div className="pointer-events-none absolute inset-x-0 top-9 z-20 flex justify-center">
                  <Button
                    size="sm"
                    variant="primary"
                    className="pointer-events-auto shadow-float"
                    onClick={() => {
                      resume();
                      table.current?.toTop();
                    }}
                  >
                    <ArrowUp aria-hidden className="size-4" />
                    {t("newLines", { count: tail.pending.length })}
                  </Button>
                </div>
              )}
              <p role="status" className="sr-only">
                {following && tail.paused && tail.pending.length > 0 ? t("newLinesStatus", { count: tail.pending.length }) : ""}
              </p>
              {body}
            </div>
          </div>
          {wide && detail && (
            <DetailPane width={prefs.detailWidth} onWidth={(detailWidth) => setPrefs({ detailWidth })} onClose={closeDetail}>
              {detail}
            </DetailPane>
          )}
        </div>
      )}
      {!wide && (
        <Drawer open={facetsOpen} title={t("facets")} onClose={() => setFacetsOpen(false)} width="20rem">
          {facets}
        </Drawer>
      )}
      {!wide && detail && (
        <Drawer open title={t("lineDetail")} onClose={closeDetail} width="100%">
          {detail}
        </Drawer>
      )}
    </div>
  );
}
