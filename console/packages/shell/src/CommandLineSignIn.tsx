import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { apiFetch, ErrorLine, mfaErrorText, useMe, useSession } from "@openkaldera/sdk";
import { useT } from "@openkaldera/i18n";
import { Button, Card, Logo, OneTimeSecret, useTheme } from "@openkaldera/ui";
import { shellMessages } from "./messages";
import { SignIn } from "./SignIn";

const approvalSchema = z.object({ code: z.string().min(1) });

/** What `kaldera login` asks for in the address it opens; null when it is incomplete. Without a port the code is pasted. */
export function readRequest(q: URLSearchParams): { challenge: string; state: string; port: number | null } | null {
  const challenge = q.get("challenge") ?? "";
  const state = q.get("state") ?? "";
  const raw = q.get("port");
  const port = raw === null ? null : Number(raw);
  if (!/^[\w-]{43}$/.test(challenge) || !/^[\w-]{16,128}$/.test(state)) return null;
  if (port !== null && !(Number.isInteger(port) && port >= 1024 && port <= 65535)) return null;
  return { challenge, state, port };
}

/** The page `kaldera login` opens: the signed-in person lets the command line act for them. */
export function CommandLineSignIn({ leave = (url) => window.location.assign(url) }: { leave?: (url: string) => void }) {
  const [params] = useSearchParams();
  const { token } = useSession();
  useTheme("system");
  if (params.has("done")) return <Done />;
  if (!token) return <SignIn />;
  return <Approve request={readRequest(params)} leave={leave} />;
}

function Done() {
  const t = useT(shellMessages);
  return (
    <Page title={t("cliDone")}>
      <p className="text-sm text-fg-muted">{t("cliDoneBody")}</p>
    </Page>
  );
}

function Approve({ request, leave }: { request: ReturnType<typeof readRequest>; leave: (url: string) => void }) {
  const t = useT(shellMessages);
  const me = useMe();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  if (!request) {
    return (
      <Page title={t("cliTitle")}>
        <ErrorLine>{t("cliIncomplete")}</ErrorLine>
      </Page>
    );
  }
  const answer = (v: Record<string, string>) => leave(`http://127.0.0.1:${request.port}/callback?${new URLSearchParams({ ...v, state: request.state })}`);
  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      const got = await apiFetch("/api/iam/v1/auth/cli/authorizations", approvalSchema, { method: "POST", body: JSON.stringify({ code_challenge: request.challenge }) });
      if (request.port === null) setCode(got.code);
      else answer({ code: got.code });
    } catch (e) {
      setError(mfaErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (code) {
    return (
      <Page title={t("cliTitle")}>
        <OneTimeSecret title={t("cliPaste")} secret={code}>
          <p className="mt-2 text-xs text-fg-muted">{t("cliPasteWarning")}</p>
        </OneTimeSecret>
      </Page>
    );
  }
  return (
    <Page title={t("cliTitle")}>
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-fg">{t("cliBody", { person: me.data?.subject ?? "…" })}</p>
        <p className="text-fg-muted">{t("cliWarning")}</p>
        {error && <ErrorLine>{error}</ErrorLine>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={busy} onClick={approve}>
            {t("cliApprove")}
          </Button>
          <Button disabled={busy} onClick={() => (request.port === null ? navigate("/", { replace: true }) : answer({ error: "access_denied" }))}>
            {t("cliDeny")}
          </Button>
        </div>
      </div>
    </Page>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" className="flex min-h-full items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-md p-6">
        <div className="mb-5 flex items-center gap-3">
          <Logo size={40} />
          <h1 className="text-base font-semibold text-fg">{title}</h1>
        </div>
        {children}
      </Card>
    </main>
  );
}
