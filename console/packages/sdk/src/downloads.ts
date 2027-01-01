import { format, useLocale } from "@openkaldera/i18n";
import { ApiError, getToken, refusal } from "./api";
import { sdkMessages } from "./messages";

/** An export of a period that holds no data. */
export const isEmptyExport = (e: unknown) => e instanceof ApiError && e.status === 204;

/**
 * Downloads a file the platform serves. The token is sent in the Authorization header, never in the URL, so it does not
 * end up in server logs or browser history. Without a name the file keeps the one the service gives it.
 */
export async function downloadExport(url: string, opts: { name?: string; signal?: AbortSignal } = {}): Promise<void> {
  const token = getToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: opts.signal });
  if (res.status === 204) throw new ApiError(204, format(sdkMessages, "downloadEmpty"));
  if (res.status === 403) throw new ApiError(403, format(sdkMessages, "downloadNotAllowed"));
  if (!res.ok) throw refusal(res, await res.text());
  const blob = await res.blob();
  const name = opts.name ?? /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "export";
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** Why a stream cannot be downloaded, for a disabled button; undefined when it can. The server decides either way. */
export function useDownloadReason(downloadable: boolean | undefined): string | undefined {
  const locale = useLocale();
  return downloadable ? undefined : format(sdkMessages, "downloadNotAllowed", undefined, locale);
}
