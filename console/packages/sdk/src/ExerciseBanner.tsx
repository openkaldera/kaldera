import { Siren } from "lucide-react";
import { defineMessages, useT } from "@openkaldera/i18n";
import { useExercise } from "./settings";

const messages = defineMessages("sdk.exercise", {
  en: { exercise: "EXERCISE", body: "This copy of the platform is for practice. Nothing here is real, and nothing reaches the public or aviation." },
  id: { exercise: "LATIHAN", body: "Salinan platform ini untuk latihan. Semua di sini tidak nyata, dan tidak ada yang sampai ke masyarakat atau penerbangan." },
});

/** Says, also in print (styles.css), that this copy of the platform is for exercises. Nothing on any other copy. */
export function ExerciseBanner() {
  const t = useT(messages);
  if (!useExercise()) return null;
  return (
    <p role="note" data-exercise="" className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 bg-[#f2c200] px-4 py-1.5 text-center text-sm text-black [print-color-adjust:exact]">
      <strong className="inline-flex items-center gap-1.5 tracking-wide"><Siren aria-hidden className="size-4" />{t("exercise")}</strong>
      <span className="max-sm:sr-only print:not-sr-only">{t("body")}</span>
    </p>
  );
}
