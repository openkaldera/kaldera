import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider, setToken } from "@openkaldera/sdk";
import { setLocale } from "@openkaldera/i18n";
import { CommandLineSignIn, readRequest } from "./CommandLineSignIn";

const challenge = "c".repeat(43);
const state = "s".repeat(22);
const leave = vi.fn();
const approvals: unknown[] = [];

function mount(search: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SessionProvider>
        <MemoryRouter initialEntries={[`/cli?${search}`]}>
          <CommandLineSignIn leave={leave} />
        </MemoryRouter>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLocale("en");
  setToken("t");
  leave.mockReset();
  approvals.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const path = String(input);
      if (path === "/api/iam/v1/me") return Response.json({ subject: "ana@obs", principal: "user:ana@obs", kind: "user", apps: [] });
      if (path === "/api/iam/v1/auth/cli/authorizations") {
        approvals.push(JSON.parse(String(init.body)));
        return Response.json({ code: "one-time", expires_at: "2027-01-01T00:10:00Z" }, { status: 201 });
      }
      return Response.json({ detail: "unavailable" }, { status: 503 });
    }),
  );
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("command line sign-in", () => {
  it("hands the code to the program that asked, only after approval", async () => {
    mount(`challenge=${challenge}&state=${state}&port=51234`);
    await screen.findByText(/ana@obs/);
    expect(approvals).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(leave).toHaveBeenCalledWith(`http://127.0.0.1:51234/callback?code=one-time&state=${state}`));
    expect(approvals).toEqual([{ code_challenge: challenge }]);
  });

  it("tells the program when the person refuses", async () => {
    mount(`challenge=${challenge}&state=${state}&port=51234`);
    fireEvent.click(await screen.findByRole("button", { name: "Refuse" }));
    expect(leave).toHaveBeenCalledWith(`http://127.0.0.1:51234/callback?error=access_denied&state=${state}`);
    expect(approvals).toEqual([]);
  });

  it("shows the code to paste when there is no port", async () => {
    mount(`challenge=${challenge}&state=${state}`);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("one-time")).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();
  });

  it("asks a signed-out person to sign in first", async () => {
    sessionStorage.clear();
    mount(`challenge=${challenge}&state=${state}&port=51234`);
    expect(await screen.findByLabelText("Password")).toBeTruthy();
  });

  it("refuses incomplete requests and ports that are not a program's", () => {
    const read = (q: string) => readRequest(new URLSearchParams(q));
    expect(read(`challenge=${challenge}&state=${state}&port=51234`)).toEqual({ challenge, state, port: 51234 });
    for (const bad of ["", `challenge=x&state=${state}`, `challenge=${challenge}`, `challenge=${challenge}&state=${state}&port=80`, `challenge=${challenge}&state=${state}&port=1@evil.test`]) {
      expect(read(bad)).toBeNull();
    }
  });
});
