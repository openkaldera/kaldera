import { useCurrentApp } from "@openkaldera/app-sdk";

/** An app path ("live?cam=…") made absolute under the app's base. */
export function useAppPath(): (rel: string) => string {
  const base = useCurrentApp()?.basePath ?? "/cameras";
  return (rel) => (rel ? `${base}/${rel}` : base);
}
