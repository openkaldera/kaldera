/** Lists of places a forecast answers for, read from a table people keep. */

export type ListedPlace = { id: string; name: string; lat: number; lon: number };
/** One more number a list may give: the names its column goes by, and its limits. */
export type PlaceNumber = { columns: readonly string[]; low: number; high: number; whole?: boolean };

const COLUMNS = {
  name: ["name", "place", "village", "nama", "tempat", "desa"],
  lat: ["lat", "latitude", "lintang"],
  lon: ["lon", "lng", "long", "longitude", "bujur"],
} as const;

/** A coordinate or height as people write it, with a decimal comma or point; null when it is not a number. */
function decimal(v: string): number | null {
  const x = v.trim().replace(",", ".");
  return x === "" || !Number.isFinite(Number(x)) ? null : Number(x);
}

/** A typed value. "9,000" and "9.000" are refused: one person means nine, another nine thousand. */
export const typedNumber = (v: string): number | null => (/^\s*[1-9]\d{0,2}[.,]\d{3}\s*$/.test(v) ? null : decimal(v));

export function placeId(name: string, taken: Set<string>): string {
  const base = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56).replace(/-+$/, "") || "place";
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  taken.add(id);
  return id;
}

/**
 * Rows of a table with a header line. A place already in the list, by name, keeps its id. `more` is the extra number,
 * null where the list leaves it out. `bad` holds the line numbers that cannot be read.
 */
export function readPlaces(rows: string[][], existing: ListedPlace[], extra: PlaceNumber): { places: (ListedPlace & { more: number | null })[]; bad: number[] } | null {
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (names: readonly string[]) => head.findIndex((h) => names.includes(h));
  const [name, lat, lon, more] = [col(COLUMNS.name), col(COLUMNS.lat), col(COLUMNS.lon), col(extra.columns)];
  if (name < 0 || lat < 0 || lon < 0) return null;
  const known = new Map(existing.map((p) => [p.name.toLowerCase(), p.id]));
  const taken = new Set(existing.map((p) => p.id));
  const used = new Set<string>();
  const places: (ListedPlace & { more: number | null })[] = [];
  const bad: number[] = [];
  rows.slice(1).forEach((r, i) => {
    const label = (r[name] ?? "").trim();
    const y = decimal(r[lat] ?? "");
    const x = decimal(r[lon] ?? "");
    const raw = more < 0 ? "" : (r[more] ?? "").trim();
    const z = raw === "" ? null : decimal(raw);
    const wrong = raw !== "" && (z === null || z < extra.low || z > extra.high || (extra.whole && !Number.isInteger(z)));
    if (!label || label.length > 80 || y === null || Math.abs(y) > 90 || x === null || Math.abs(x) > 180 || wrong) return void bad.push(i + 2);
    const old = known.get(label.toLowerCase());
    const id = old && !used.has(old) ? old : placeId(label, taken);
    used.add(id);
    places.push({ id, name: label, lat: y, lon: x, more: z });
  });
  return { places, bad };
}
