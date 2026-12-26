/** The pane toolbar on a narrow pane: what leaves the row is still reachable by name behind "More tools". */
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Minus, Plus } from "lucide-react";
import { actionTool, selectTool, Toolbar } from "./toolbar";

afterEach(() => vi.restoreAllMocks());

function show(room: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  // Without it the popover is never placed, and stays hidden.
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
  const smaller = vi.fn();
  render(
    <Toolbar
      tools={[
        { id: "channel", row: <span>Channel</span> },
        selectTool("filter", 2, "Filter", { label: "Filter band", value: "a", options: [{ value: "a", label: "1–15 Hz" }], onChange: () => {} }),
        actionTool("amplitude", 1, [
          { label: "Smaller", icon: Minus, onClick: smaller },
          { label: "Larger", icon: Plus, onClick: () => {} },
        ]),
      ]}
    />,
  );
  return smaller;
}

it("shows every tool, and no More button, where they fit", () => {
  show(1000);
  expect(screen.getByRole("button", { name: "Smaller" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "More tools" })).toBeNull();
});

it("moves what does not fit into the More panel, where it still works", () => {
  const smaller = show(220);
  expect(screen.getByText("Channel")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Smaller" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More tools" }));
  const panel = within(screen.getByRole("dialog", { name: "More tools" }));
  expect(panel.getByRole("combobox", { name: "Filter band" })).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "Smaller" }));
  fireEvent.click(panel.getByRole("button", { name: "Smaller" }));
  expect(smaller).toHaveBeenCalledTimes(2);
});
