/**
 * Platform settings: the observatory's names, the defaults new users see, whom to ask, and a notice for
 * everyone. Served by IAM: the whole document to any signed-in user, a public subset (names and defaults) to the
 * sign-in page, changes by administrators only, with the version they edited.
 */
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, apiFetch } from "./api";

const str = z.string().nullish().transform((v) => v ?? "");

export const platformSettingsSchema = z.object({
  observatory: z.object({ name: str, short_name: str }).nullish().transform((v) => v ?? { name: "", short_name: "" }),
  defaults: z
    .object({ language: str, time_zone: str, theme: str })
    .nullish()
    .transform((v) => v ?? { language: "", time_zone: "", theme: "" }),
  support: z
    .object({ name: str, email: str, phone: str, url: str })
    .nullish()
    .transform((v) => v ?? { name: "", email: "", phone: "", url: "" }),
  notice: z.object({ text: str, tone: str }).nullish().transform((v) => v ?? { text: "", tone: "" }),
  /** mfa: "required" for everyone, else optional ("" or "optional"); administrators always need it. */
  security: z.object({ mfa: str }).nullish().transform((v) => v ?? { mfa: "" }),
});

export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

export const settingsVersionSchema = z.object({
  settings: platformSettingsSchema,
  version: z.number(),
  updated_at: z.string().nullish(),
  updated_by: z.string().nullish().transform((v) => v ?? ""),
});

export type SettingsVersion = z.infer<typeof settingsVersionSchema>;

const publicSchema = z.object({
  settings: z.object({ observatory: platformSettingsSchema.shape.observatory, defaults: platformSettingsSchema.shape.defaults }),
  version: z.number(),
  exercise: z.boolean().optional(),
});

export type PublicSettings = z.infer<typeof publicSchema>["settings"] & { exercise: boolean };

/** The whole document, for a signed-in user. */
export function usePlatformSettings(enabled = true) {
  return useQuery({
    queryKey: ["iam", "settings"] as const,
    queryFn: () => apiFetch("/api/iam/v1/settings", settingsVersionSchema),
    enabled,
    staleTime: 60_000,
  });
}

/** Names and defaults, readable before sign-in. */
export function usePublicSettings() {
  return useQuery({
    queryKey: ["iam", "settings", "public"] as const,
    queryFn: async (): Promise<PublicSettings> => {
      const d = await apiFetch("/api/iam/v1/settings/public", publicSchema);
      return { ...d.settings, exercise: d.exercise ?? false };
    },
    staleTime: 300_000,
    retry: false,
  });
}

const EXERCISE = "kal.exercise";

/** Whether this is a copy of the platform kept for exercises. The last answer holds while there is no connection. */
export function useExercise(): boolean {
  const known = usePublicSettings().data?.exercise;
  useEffect(() => {
    if (known === undefined) return;
    try {
      if (known) localStorage.setItem(EXERCISE, "1");
      else localStorage.removeItem(EXERCISE);
    } catch {
      // Optional.
    }
  }, [known]);
  if (known !== undefined) return known;
  try {
    return localStorage.getItem(EXERCISE) === "1";
  } catch {
    return false;
  }
}

/** A save refused because someone else saved first carries their version. */
export class SettingsConflict extends Error {
  constructor(readonly current: SettingsVersion) {
    super("conflict");
    this.name = "SettingsConflict";
  }
}

/** Saves the document edited at `version`; a 409 becomes a SettingsConflict with the current one. */
export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { version: number; settings: PlatformSettings }) => {
      try {
        return await apiFetch("/api/iam/v1/settings", settingsVersionSchema, { method: "PUT", body: JSON.stringify(input) });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const cur = settingsVersionSchema.safeParse(e.details.current);
          if (cur.success) throw new SettingsConflict(cur.data);
        }
        throw e;
      }
    },
    onSuccess: (v) => {
      qc.setQueryData(["iam", "settings"], v);
      qc.invalidateQueries({ queryKey: ["iam", "settings", "public"] });
      qc.invalidateQueries({ queryKey: ["iam", "audit"] });
    },
  });
}

/** What an error says for people. */
export const apiErrorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
