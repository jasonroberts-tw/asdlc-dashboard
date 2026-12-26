// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue, IssueFields } from "./beads";
import { closeIssueForm, issueFormOpen, openIssueForm, type IssueFormOptions } from "./form";
import { click, enter, issue, polyfillDom, press } from "./test-support";

polyfillDom();

const save = vi.fn<(fields: IssueFields) => Promise<void>>();

beforeEach(() => {
  save.mockReset().mockResolvedValue();
  document.body.replaceChildren();
});
afterEach(closeIssueForm);

function open(options: Partial<IssueFormOptions> = {}): void {
  openIssueForm({
    types: ["task", "bug"],
    statuses: ["open", "in_progress", "closed"],
    assignees: ["sam"],
    parents: [["Epics", [issue("app-epic", { issue_type: "epic" })]]],
    latest: () => options.issue,
    save,
    ...options,
  });
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function control(label: string): Control {
  const field = [...document.querySelectorAll("dialog .field")].find((f) =>
    f.querySelector(".field-label")!.textContent!.startsWith(label),
  );
  return field!.querySelector<Control>("input, select, textarea")!;
}

const dialog = () => document.querySelector("dialog");
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
  )!;
const said = () => document.querySelector(".form-message")!.textContent;
/** Esc, which a browser turns into this event. */
const escape = () => dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));

describe("creating an issue", () => {
  it("starts with bd's defaults and the given parent, and focuses the title", () => {
    open({ defaults: { parent: "app-epic" } });
    expect(document.activeElement).toBe(control("Title"));
    expect(["Type", "Priority", "Status", "Parent"].map((name) => control(name).value)).toEqual([
      "task",
      "2",
      "open",
      "app-epic",
    ]);
  });

  it("asks for a title before saving", () => {
    open();
    enter(control("Title"), "   ");
    click(button("Create issue"));
    expect(said()).toBe("Give the issue a title.");
    expect(save).not.toHaveBeenCalled();
  });

  it("saves what was entered and closes", async () => {
    open();
    enter(control("Title"), " Fix it ");
    enter(control("Type"), "bug");
    enter(control("Labels"), "ui, api, ui");
    click(button("Create issue"));
    await vi.waitFor(() => expect(issueFormOpen()).toBe(false));
    expect(save).toHaveBeenCalledExactlyOnceWith({
      title: "Fix it",
      issue_type: "bug",
      priority: 2,
      status: "open",
      add_labels: ["ui", "api"],
    });
    expect(dialog()).toBeNull();
  });

  it("saves with ⌘↩ from any field", () => {
    open();
    enter(control("Title"), "Fix it");
    press("Enter", { metaKey: true }, control("Description"));
    expect(save).toHaveBeenCalledOnce();
  });
});

describe("editing an issue", () => {
  const edited: Issue = issue("app-1", { notes: "Line 1\r\nLine 2", labels: ["ui"] });

  it("sends only what the user changed", () => {
    open({ issue: edited });
    enter(control("Priority"), "0");
    enter(control("Labels"), "api");
    click(button("Save"));
    expect(save).toHaveBeenCalledExactlyOnceWith({
      priority: 0,
      add_labels: ["api"],
      remove_labels: ["ui"],
    });
  });

  it("closes without saving when nothing changed", () => {
    // The text area drops the notes' carriage returns, which isn't an edit.
    open({ issue: edited });
    click(button("Save"));
    expect(issueFormOpen()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps values that the choices don't offer", () => {
    open({ issue: issue("app-1", { issue_type: "gate", status: "odd", parent: "app-closed" }) });
    expect(["Type", "Status", "Parent"].map((name) => control(name).value)).toEqual([
      "gate",
      "odd",
      "app-closed",
    ]);
  });

  it("asks for a second Save before overwriting someone else's change", () => {
    let latest = edited;
    open({ issue: edited, latest: () => latest });
    enter(control("Title"), "Mine");
    latest = { ...edited, title: "Theirs", status: "closed" };
    click(button("Save"));
    expect(said()).toBe(
      "Title was changed by someone else while you were editing. Save again to overwrite it.",
    );
    expect(save).not.toHaveBeenCalled();
    click(button("Save"));
    expect(save).toHaveBeenCalledExactlyOnceWith({ title: "Mine" });
  });

  it("asks again when another field clashes after the first warning", () => {
    let latest = edited;
    open({ issue: edited, latest: () => latest });
    enter(control("Title"), "Mine");
    enter(control("Status"), "in_progress");
    latest = { ...latest, title: "Theirs" };
    click(button("Save"));
    latest = { ...latest, status: "closed" };
    click(button("Save"));
    expect(said()).toMatch(/^Title and status were changed by someone else/);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("while saving", () => {
  it("can't be closed or saved twice", async () => {
    let finish!: () => void;
    save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    open();
    enter(control("Title"), "Fix it");
    click(button("Create issue"));
    expect(button("Saving…").disabled).toBe(true);
    press("Enter", { ctrlKey: true }, control("Title"));
    escape();
    expect(save).toHaveBeenCalledOnce();
    expect(issueFormOpen()).toBe(true);
    finish();
    await vi.waitFor(() => expect(issueFormOpen()).toBe(false));
  });

  it("stays open with the reason when bd refuses", async () => {
    save.mockRejectedValueOnce("epic has an open child");
    open();
    enter(control("Title"), "Fix it");
    click(button("Create issue"));
    await vi.waitFor(() => expect(said()).toBe("epic has an open child"));
    expect(control("Title").value).toBe("Fix it");
    expect(button("Create issue").disabled).toBe(false);
  });
});

describe("closing", () => {
  it("closes at once when nothing was entered", () => {
    open();
    escape();
    expect(issueFormOpen()).toBe(false);
  });

  it("asks before discarding changes, and forgets it asked once the user types on", () => {
    open();
    enter(control("Title"), "Fix it");
    escape();
    expect(said()).toContain("unsaved changes");
    expect(button("Discard")).toBeDefined();
    enter(control("Title"), "Fix it now");
    expect(said()).toBe("");
    escape();
    expect(issueFormOpen()).toBe(true);
    click(button("Discard"));
    expect(issueFormOpen()).toBe(false);
  });

  it("closes on a click on the backdrop, but not at the end of a drag out of the form", () => {
    open();
    click(dialog()!, control("Title"));
    expect(issueFormOpen()).toBe(true);
    click(dialog()!);
    expect(issueFormOpen()).toBe(false);
  });

  it("gives focus back to the button that opened it, or to its replacement", () => {
    const opener = () => {
      const node = document.createElement("button");
      node.dataset.action = "edit-issue";
      return node;
    };
    const first = opener();
    document.body.append(first);
    first.focus();
    open();
    const second = opener();
    first.replaceWith(second);
    escape();
    expect(document.activeElement).toBe(second);
  });

  it("replaces a form that is already open", () => {
    open();
    open({ issue: issue("app-1") });
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(document.querySelector("#issue-form-heading")!.textContent).toBe("Edit app-1");
  });
});
