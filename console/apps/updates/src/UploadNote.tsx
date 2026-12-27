import { ChevronDown } from "lucide-react";

/** How a release gets here, folded: needed when adding one, not when reading the page. */
export function UploadNote({ title, body }: { title: string; body: string }) {
  return (
    <details className="group mt-6 text-sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        {title}
      </summary>
      <p className="type-measure mt-2 text-fg-muted">{body}</p>
    </details>
  );
}
