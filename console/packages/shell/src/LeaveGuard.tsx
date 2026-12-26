import { useBlocker } from "react-router";
import { hasUnsaved, LeaveDialog } from "@openkaldera/sdk";

/** Asks before a link, the search or the browser's Back leaves a page with unsaved changes. Needs a data router. */
export function LeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    // Signing out asks for itself, and an ended session cannot save anyway.
    currentLocation.pathname !== nextLocation.pathname && nextLocation.pathname !== "/sign-in" && hasUnsaved("page"));
  return <LeaveDialog open={blocker.state === "blocked"} onLeave={() => blocker.proceed?.()} onStay={() => blocker.reset?.()} />;
}
