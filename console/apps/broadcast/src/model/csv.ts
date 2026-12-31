export const IMPORT_FIELDS = ["display_name", "organisation", "role", "region", "language", "phone", "phone_2", "email", "email_2", "whatsapp", "telegram", "groups", "notes"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

const SYNONYMS: Record<ImportField, string[]> = {
  display_name: ["name", "full name", "nama", "nama lengkap", "contact"],
  organisation: ["organisation", "organization", "org", "company", "agency", "organisasi", "instansi", "lembaga"],
  role: ["role", "title", "job title", "position", "jabatan", "peran"],
  region: ["region", "area", "district", "village", "wilayah", "daerah", "desa", "kecamatan"],
  language: ["language", "lang", "bahasa"],
  phone: ["phone", "mobile", "phone number", "telephone", "telepon", "hp", "no hp", "nomor hp", "ponsel"],
  phone_2: ["phone 2", "other phone", "work phone", "telepon 2", "telepon kantor"],
  email: ["email", "e-mail", "email address", "surel"],
  email_2: ["email 2", "other email", "email lain"],
  whatsapp: ["whatsapp", "wa", "no wa", "nomor wa"],
  telegram: ["telegram", "tg", "telegram username"],
  groups: ["groups", "labels", "label", "group", "grup", "kelompok"],
  notes: ["notes", "note", "comment", "catatan", "keterangan"],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ");

/** The field each column most likely holds, by its header in English or Bahasa Indonesia; "" to ignore it. */
export function guessMapping(headers: string[]): (ImportField | "")[] {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const n = norm(h);
    const hit = IMPORT_FIELDS.find((f) => !used.has(f) && (norm(f) === n || SYNONYMS[f].includes(n)));
    if (hit) used.add(hit);
    return hit ?? "";
  });
}
