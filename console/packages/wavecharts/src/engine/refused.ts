/** The error of a refused response: the detail of a Problem Details body, else its text. */
export async function refused(res: Response): Promise<Error> {
  const text = (await res.text().catch(() => "")).trim();
  let detail: unknown;
  try {
    detail = (JSON.parse(text) as { detail?: unknown } | null)?.detail;
  } catch {
    // Plain text, from FDSN or a proxy.
  }
  const message = typeof detail === "string" && detail ? detail : text;
  return Object.assign(new Error(message || res.statusText || `HTTP ${res.status}`), { status: res.status });
}
