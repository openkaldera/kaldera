/** One observation in a list: when and where, what was seen, and with `azimuth` a small drawing of it. */
import { useState } from "react";
import { Link } from "react-router";
import { ImageOff, Lock } from "lucide-react";
import { Badge, Button } from "@openkaldera/ui";
import { usePicture } from "../api/hooks";
import type { Entry } from "../api/schemas";
import { op } from "../shared/paths";
import { fmt, useOT } from "../text";
import { VolcanoView } from "../visual/VolcanoView";

export function EntryRow({ entry: e, postName, azimuth, tz, canWrite, inShift = false }: {
  entry: Entry;
  postName: string;
  azimuth?: number;
  tz: string;
  canWrite: boolean;
  /** On its shift's page, which already says the post, the date and whether it is signed. */
  inShift?: boolean;
}) {
  const t = useOT();
  const editable = canWrite && !e.signed;
  const flows = e.activity.reduce((s, a) => s + a.count, 0);
  const longest = Math.max(0, ...e.activity.map((a) => a.runout_m ?? 0));
  const seen = [
    t(`weather_${e.weather}`),
    t(`summit_${e.summit}`),
    ...(e.plume.observed ? [e.plume.height_m !== null ? t("chipPlume", { m: fmt.num(e.plume.height_m), colour: t(`colour_${e.plume.colour || "white"}`) }) : t("plumeNoHeight")] : []),
    ...e.sounds.map((s) => t(`sound_${s}`)),
    ...(e.frames.length + e.photos.length > 0 ? [t("chipPhotos", { count: e.frames.length + e.photos.length })] : []),
  ];
  const time = <span className="tabular-nums">{fmt.time(e.observed_at, tz)}</span>;
  const link = "font-semibold text-link hover:underline";
  return (
    <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      {azimuth !== undefined && (
        <div className="w-full shrink-0 sm:w-56">
          <VolcanoView postName={postName} azimuth={azimuth} view={e} height={130} compact />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          {editable ? (
            <Link to={op(`log/entries/${encodeURIComponent(e.id)}`)} className={link}>
              {time}
            </Link>
          ) : inShift ? (
            <span className="font-semibold text-fg">{time}</span>
          ) : (
            <Link to={op(`shifts/${encodeURIComponent(e.shift_id)}`)} className={link}>
              {time}
            </Link>
          )}
          {!inShift && (
            <>
              <span className="text-fg">{postName}</span>
              <span className="text-xs text-fg-muted">{fmt.date(e.observed_at, tz)}</span>
              {e.signed && (
                <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
                  <Lock aria-hidden className="size-3" />
                  {t("signedShort")}
                </span>
              )}
            </>
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg">
          <span>{seen.join(" · ")}</span>
          {flows > 0 && <Badge tone="warn">{t("chipFlows", { count: flows, km: fmt.num(longest / 1000, 1) })}</Badge>}
          {e.late && <Badge tone="warn">{t("lateBadge")}</Badge>}
          {e.incandescence !== "none" && <Badge tone="bad">{t(`glow_${e.incandescence}`)}</Badge>}
        </div>
        {e.notes && <p className="mt-1 line-clamp-2 text-sm text-fg-muted">{e.notes}</p>}
        {inShift && <FieldFacts entry={e} tz={tz} />}
      </div>
    </div>
  );
}

/** An arrival this much after the writing says the note waited for a signal. */
const WAITED = 5 * 60_000;

/** What a field note adds: when it was written and arrived, where, and its photos, which are read only when asked for. */
function FieldFacts({ entry: e, tz }: { entry: Entry; tz: string }) {
  const t = useOT();
  const [open, setOpen] = useState(false);
  const waited = e.written_at && Date.parse(e.created_at) - Date.parse(e.written_at) > WAITED;
  const p = e.position;
  return (
    <>
      {waited && <p className="mt-1 text-sm text-fg-muted">{t("writtenArrived", { written: fmt.dateTime(e.written_at!, tz), arrived: fmt.dateTime(e.created_at, tz) })}</p>}
      {e.late && <p className="mt-1 text-sm text-fg-muted">{t("lateHint")}</p>}
      {p && (
        <p className="mt-1 text-sm tabular-nums text-fg-muted">
          {t("writtenAt", { place: p.accuracy_m === null ? t("positionPlain", { lat: fmt.num(p.lat, 5), lon: fmt.num(p.lon, 5) }) : t("positionWithin", { lat: fmt.num(p.lat, 5), lon: fmt.num(p.lon, 5), m: fmt.num(p.accuracy_m) }) })}
        </p>
      )}
      {e.photos.length > 0 && (
        <div className="mt-2">
          {open ? (
            <ul className="flex flex-wrap gap-2">
              {e.photos.map((id, i) => (
                <li key={id}>
                  <Photo id={id} label={t("photoOf", { n: i + 1, time: fmt.dateTime(e.observed_at, tz) })} />
                </li>
              ))}
            </ul>
          ) : (
            <Button size="sm" onClick={() => setOpen(true)}>{t("showPhotos", { count: e.photos.length })}</Button>
          )}
        </div>
      )}
    </>
  );
}

function Photo({ id, label }: { id: string; label: string }) {
  const q = usePicture(id, "entry-photos");
  return q.data ? (
    <img src={q.data} alt={label} className="max-h-96 max-w-full rounded-md" />
  ) : (
    <span role="img" aria-label={label} className="flex h-40 w-56 items-center justify-center rounded-md border border-dashed border-line text-fg-muted">
      {q.isError && <ImageOff aria-hidden className="size-4" />}
    </span>
  );
}
