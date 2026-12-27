import { useSearchParams } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { Input, Select } from "@openkaldera/ui";
import { networkMessages } from "../messages";

/** Filters kept in the URL, so a filtered list can be shared and old addresses can land on one (?kind=post). */
export function useUrlFilters<K extends string>(keys: readonly K[]): [Record<K, string>, (k: K, v: string) => void] {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ""])) as Record<K, string>;
  const set = (k: K, v: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: true },
    );
  return [values, set];
}

/** A compact select for a list's filter bar; its empty option reads "Status: any", so it needs no label beside it. */
export function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const t = useT(networkMessages);
  return (
    <Select
      aria-label={label}
      width="auto"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[{ value: "", label: t("filterAny", { label }) }, ...options]}
      className="max-w-[14rem]"
    />
  );
}

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <Input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className="w-full sm:w-72" />;
}

/** "Show retired" switch for a filter bar. */
export function RetiredToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-fg-muted">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-accent" />
      {label}
    </label>
  );
}
