/** The choices of one observation, made for a phone: big targets instead of typing. */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import type { inputZone } from "@openkaldera/app-sdk";
import { Button, Card, FormField, IconButton, Input, Select, Textarea } from "@openkaldera/ui";
import { ACTIVITY_KINDS, GLOWS, INTENSITIES, PLUME_COLOURS, SOUNDS, SUMMITS, VISIBILITIES, WEATHERS, type Activity, type EntryInput } from "../api/schemas";
import { CheckChips, RadioChips } from "../shared/Chips";
import { DirectionPicker } from "../shared/DirectionPicker";
import { useOT } from "../text";

/** What an observation starts as. */
export const blank = (post: string): EntryInput => ({
  post_id: post,
  observed_at: new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString(),
  weather: "clear",
  visibility: "good",
  visibility_km: null,
  summit: "clear",
  plume: { observed: false, colour: "", intensity: "", height_m: null, drift: "" },
  activity: [],
  incandescence: "none",
  sounds: [],
  notes: "",
  frames: [],
  photos: [],
  position: null,
});

export function EntryFields({ value: v, onChange, posts, postFixed = false, zone, children }: {
  value: EntryInput;
  onChange: Dispatch<SetStateAction<EntryInput>>;
  posts: { id: string; display_name: string }[];
  postFixed?: boolean;
  zone: ReturnType<typeof inputZone>;
  /** Shown after the notes: the photos. */
  children?: ReactNode;
}) {
  const t = useOT();
  const set = (patch: Partial<EntryInput>) => onChange((x) => ({ ...x, ...patch }));
  const setPlume = (patch: Partial<EntryInput["plume"]>) => onChange((x) => ({ ...x, plume: { ...x.plume, ...patch } }));
  const setActivity = (i: number, patch: Partial<Activity>) => onChange((x) => ({ ...x, activity: x.activity.map((a, k) => (k === i ? { ...a, ...patch } : a)) }));
  return (
    <>
      <Card className="flex flex-col gap-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("fPost")}>
            <Select value={v.post_id} disabled={postFixed} onChange={(e) => set({ post_id: e.target.value })} options={posts.map((p) => ({ value: p.id, label: p.display_name }))} />
          </FormField>
          <FormField label={zone.label(t("fObservedAt"))}>
            <Input type="datetime-local" value={zone.show(v.observed_at)} onChange={(e) => zone.iso(e.target.value) && set({ observed_at: zone.iso(e.target.value) })} />
          </FormField>
        </div>
        <RadioChips legend={t("fWeather")} value={v.weather} onChange={(weather) => set({ weather })} options={WEATHERS.map((w) => ({ value: w, label: t(`weather_${w}`) }))} />
        <RadioChips legend={t("fVisibility")} value={v.visibility} onChange={(visibility) => set({ visibility })} options={VISIBILITIES.map((w) => ({ value: w, label: t(`visibility_${w}`) }))} />
        <RadioChips legend={t("fSummit")} value={v.summit} onChange={(summit) => set({ summit })} columns={3} options={SUMMITS.map((w) => ({ value: w, label: t(`summit_${w}`) }))} />
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <RadioChips
          legend={t("fPlume")}
          value={v.plume.observed ? "yes" : "no"}
          columns={2}
          onChange={(x) => setPlume(x === "yes" ? { observed: true, colour: v.plume.colour || "white", intensity: v.plume.intensity || "thin" } : { observed: false })}
          options={[
            { value: "no", label: t("plumeNo") },
            { value: "yes", label: t("plumeYes") },
          ]}
        />
        {v.plume.observed && (
          <>
            <RadioChips legend={t("fPlumeColour")} value={v.plume.colour} onChange={(colour) => setPlume({ colour })} options={PLUME_COLOURS.map((c) => ({ value: c, label: t(`colour_${c}`) }))} />
            <RadioChips legend={t("fIntensity")} value={v.plume.intensity} columns={3} onChange={(intensity) => setPlume({ intensity })} options={INTENSITIES.map((c) => ({ value: c, label: t(`intensity_${c}`) }))} />
            <div className="flex flex-wrap items-start gap-6">
              <Stepper label={t("fPlumeHeight")} hint={t("fPlumeHeightHint")} value={v.plume.height_m} step={50} max={20000} onChange={(height_m) => setPlume({ height_m })} unit={t("unitM")} />
              <DirectionPicker legend={t("fDrift")} value={v.plume.drift} allowVertical onChange={(drift) => setPlume({ drift })} />
            </div>
          </>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">{t("fActivity")}</h2>
          <Button size="sm" onClick={() => set({ activity: [...v.activity, { kind: "avalanche", direction: "SW", runout_m: 1000, count: 1, place: "" }] })} disabled={v.activity.length >= 30}>
            <Plus aria-hidden className="size-4" />
            {t("addActivity")}
          </Button>
        </div>
        {v.activity.length === 0 && <p className="text-sm text-fg-muted">{t("noActivity")}</p>}
        {v.activity.map((a, i) => (
          <fieldset key={i} className="rounded-lg bg-surface-2 p-3">
            <legend className="float-start mb-2 w-full text-sm font-semibold text-fg">{t("activityN", { n: i + 1 })}</legend>
            <div className="clear-both flex flex-col gap-3">
              <RadioChips legend={t("fKind")} value={a.kind} columns={3} onChange={(kind) => setActivity(i, { kind })} options={ACTIVITY_KINDS.map((k) => ({ value: k, label: t(`kind_${k}`) }))} />
              <div className="flex flex-wrap items-start gap-6">
                <DirectionPicker legend={t("fDirection")} value={a.direction} onChange={(direction) => setActivity(i, { direction })} />
                <div className="flex flex-col gap-3">
                  <Stepper label={t("fRunout")} value={a.runout_m} step={100} max={20000} onChange={(runout_m) => setActivity(i, { runout_m })} unit={t("unitM")} />
                  <Stepper label={t("fCount")} value={a.count} step={1} min={1} max={500} onChange={(count) => setActivity(i, { count: count ?? 1 })} />
                </div>
              </div>
              <FormField label={t("fPlace")} description={t("fPlaceHint")}>
                <Input value={a.place} maxLength={80} onChange={(e) => setActivity(i, { place: e.target.value })} />
              </FormField>
              <div>
                <Button size="sm" variant="ghost" onClick={() => set({ activity: v.activity.filter((_, k) => k !== i) })}>
                  <Trash2 aria-hidden className="size-4" />
                  {t("removeActivity")}
                </Button>
              </div>
            </div>
          </fieldset>
        ))}
      </Card>

      <Card className="flex flex-col gap-4 p-4">
        <RadioChips legend={t("fGlow")} value={v.incandescence} onChange={(incandescence) => set({ incandescence })} options={GLOWS.map((g) => ({ value: g, label: t(`glowShort_${g}`) }))} />
        <CheckChips legend={t("fSounds")} values={v.sounds} onChange={(sounds) => set({ sounds })} options={SOUNDS.map((s) => ({ value: s, label: t(`sound_${s}`) }))} />
        <FormField label={t("fNotes")}>
          <Textarea rows={3} maxLength={2000} value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
        </FormField>
        {children}
      </Card>
    </>
  );
}

function Stepper({ label, hint, value, step, min = 0, max, unit, onChange }: { label: string; hint?: string; value: number | null; step: number; min?: number; max: number; unit?: string; onChange: (v: number | null) => void }) {
  const t = useOT();
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <FormField label={label} description={hint}>
      <div className="flex items-center gap-1.5">
        <IconButton label={t("less", { what: label })} icon={Minus} variant="secondary" size="lg" onClick={() => onChange(clamp((value ?? step) - step))} />
        <Input type="number" inputMode="numeric" aria-label={label} className="w-24 text-center" min={min} max={max} step={step} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : clamp(Number(e.target.value)))} />
        <IconButton label={t("more", { what: label })} icon={Plus} variant="secondary" size="lg" onClick={() => onChange(clamp((value ?? 0) + step))} />
        {unit && <span className="text-sm text-fg-muted">{unit}</span>}
      </div>
    </FormField>
  );
}
