import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Link, Outlet, RouterProvider } from "react-router";
import { useUnsaved } from "@openkaldera/sdk";
import { LeaveGuard } from "./LeaveGuard";

function Editor({ dirty }: { dirty: boolean }) {
  useUnsaved(dirty);
  return <><Link to="/edit?section=two">Section</Link><Link to="/other">Other</Link><Link to="/sign-in">Sign in</Link></>;
}
const start = (dirty: boolean) => {
  const router = createMemoryRouter(
    [{ element: <><Outlet /><LeaveGuard /></>, children: [{ path: "/edit", element: <Editor dirty={dirty} /> }, { path: "*", element: <p>Elsewhere</p> }] }],
    { initialEntries: ["/before", "/edit"], initialIndex: 1 },
  );
  render(<RouterProvider router={router} />);
  return router;
};
const at = (r: ReturnType<typeof start>) => r.state.location.pathname + r.state.location.search;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
afterEach(cleanup);

it("asks before a link or Back leaves unsaved changes", async () => {
  const r = start(true);
  expect(unload()).toBe(true);
  fireEvent.click(screen.getByText("Section"));
  await waitFor(() => expect(at(r)).toBe("/edit?section=two"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByText("Other"));
  await screen.findByRole("alertdialog");
  press("Keep editing");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(at(r)).toBe("/edit?section=two");
  void r.navigate(-2);
  await screen.findByRole("alertdialog");
  press("Discard changes");
  await waitFor(() => expect(at(r)).toBe("/before"));
  expect(unload()).toBe(false);
});

it("does not ask when all is saved, nor when the session ends", async () => {
  let r = start(false);
  fireEvent.click(screen.getByText("Other"));
  await waitFor(() => expect(at(r)).toBe("/other"));
  cleanup();
  r = start(true);
  fireEvent.click(screen.getByText("Sign in"));
  await waitFor(() => expect(at(r)).toBe("/sign-in"));
});
