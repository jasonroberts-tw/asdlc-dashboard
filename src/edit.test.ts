import { describe, expect, it } from "vitest";
import type { Issue, StatusCategory } from "./beads";
import {
  changedFields,
  formValues,
  hasChanges,
  NEW_ISSUE,
  newIssueFields,
  overwritten,
  parentChoices,
  parseLabels,
  statusChoices,
} from "./edit";

const categories: Record<string, StatusCategory> = {
  open: "active",
  in_progress: "wip",
  blocked: "wip",
  review: "wip",
  closed: "done",
  deferred: "frozen",
};

function issue(id: string, fields: Partial<Issue> = {}): Issue {
  return {
    id,
    title: `Title of ${id}`,
    status: "open",
    priority: 2,
    issue_type: "task",
    created_at: "2026-09-01T00:00:00Z",
    updated_at: "2026-09-01T00:00:00Z",
    ...fields,
  };
}

describe("formValues", () => {
  it("fills the fields bd leaves out with empty values", () => {
    expect(formValues(issue("a-1"))).toEqual({
      ...NEW_ISSUE,
      title: "Title of a-1",
    });
  });

  it("takes every editable field from the issue", () => {
    const values = formValues(
      issue("a-1", {
        issue_type: "bug",
        priority: 0,
        status: "in_progress",
        assignee: "sam",
        parent: "a-epic",
        labels: ["ui", "p0"],
        description: "What",
        design: "How",
        acceptance_criteria: "Done when",
        notes: "By the way",
      }),
    );
    expect(values).toEqual({
      title: "Title of a-1",
      issue_type: "bug",
      priority: 0,
      status: "in_progress",
      assignee: "sam",
      parent: "a-epic",
      labels: ["ui", "p0"],
      description: "What",
      design: "How",
      acceptance_criteria: "Done when",
      notes: "By the way",
    });
  });
});

describe("parseLabels", () => {
  it("splits on commas, trims, and drops blanks and repeats", () => {
    expect(parseLabels(" ui, needs review ,,ui , p0,")).toEqual(["ui", "needs review", "p0"]);
    expect(parseLabels("  ")).toEqual([]);
  });
});

describe("newIssueFields", () => {
  it("sends the required fields and leaves out the empty ones", () => {
    expect(newIssueFields({ ...NEW_ISSUE, title: "Fix it", description: " \n" })).toEqual({
      title: "Fix it",
      issue_type: "task",
      priority: 2,
      status: "open",
    });
  });

  it("sends what was entered, priority 0 included", () => {
    const fields = newIssueFields({
      ...NEW_ISSUE,
      title: "Fix it",
      issue_type: "bug",
      priority: 0,
      assignee: "sam",
      parent: "a-epic",
      labels: ["ui"],
      description: "Line one\nLine two",
      notes: "n",
    });
    expect(fields).toEqual({
      title: "Fix it",
      issue_type: "bug",
      priority: 0,
      status: "open",
      assignee: "sam",
      parent: "a-epic",
      add_labels: ["ui"],
      description: "Line one\nLine two",
      notes: "n",
    });
  });
});

describe("changedFields", () => {
  const before = formValues(
    issue("a-1", { assignee: "sam", labels: ["ui", "old"], description: "What", priority: 1 }),
  );

  it("is empty when nothing was edited", () => {
    const fields = changedFields(before, { ...before, labels: ["old", "ui"] });
    expect(fields).toEqual({});
    expect(hasChanges(fields)).toBe(false);
  });

  it("holds only the fields that differ", () => {
    const fields = changedFields(before, { ...before, title: "Renamed", priority: 0 });
    expect(fields).toEqual({ title: "Renamed", priority: 0 });
    expect(hasChanges(fields)).toBe(true);
  });

  it("clears a field with an empty string", () => {
    expect(changedFields(before, { ...before, assignee: "", description: "" })).toEqual({
      assignee: "",
      description: "",
    });
  });

  it("adds and removes labels one by one", () => {
    expect(changedFields(before, { ...before, labels: ["ui", "new"] })).toEqual({
      add_labels: ["new"],
      remove_labels: ["old"],
    });
    expect(changedFields(before, { ...before, labels: [] })).toEqual({
      remove_labels: ["ui", "old"],
    });
  });
});

describe("overwritten", () => {
  const opened = issue("a-1", { notes: "first", assignee: "sam" });

  it("names a field that was edited here and changed elsewhere", () => {
    const latest = { ...opened, notes: "first\nsecond", title: "Renamed elsewhere" };
    expect(overwritten(opened, latest, { notes: "mine", priority: 1 })).toEqual(["Notes"]);
    expect(overwritten(opened, latest, { notes: "mine", title: "Mine" })).toEqual([
      "Title",
      "Notes",
    ]);
  });

  it("ignores a field that only one side changed", () => {
    const latest = { ...opened, title: "Renamed elsewhere" };
    expect(overwritten(opened, latest, { notes: "mine" })).toEqual([]);
    expect(overwritten(opened, opened, { notes: "mine", assignee: "" })).toEqual([]);
  });

  it("ignores a field both sides changed to the same value", () => {
    const latest = { ...opened, assignee: undefined, status: "closed" };
    expect(overwritten(opened, latest, { assignee: "", status: "closed" })).toEqual([]);
  });

  it("ignores labels, and an issue the board no longer has", () => {
    const latest = { ...opened, labels: ["theirs"] };
    expect(overwritten(opened, latest, { add_labels: ["mine"] })).toEqual([]);
    expect(overwritten(opened, undefined, { notes: "mine" })).toEqual([]);
  });
});

describe("statusChoices", () => {
  it("orders statuses by category, then by name", () => {
    expect(statusChoices(categories)).toEqual([
      "open",
      "blocked",
      "in_progress",
      "review",
      "deferred",
      "closed",
    ]);
  });
});

describe("parentChoices", () => {
  const issues = [
    issue("a-2"),
    issue("a-1", { status: "in_progress" }),
    issue("a-done", { status: "closed" }),
    issue("a-epic", { issue_type: "epic" }),
    issue("a-old-epic", { issue_type: "epic", status: "closed" }),
    issue("a-feat", { issue_type: "feature", parent: "a-epic" }),
    issue("a-task", { parent: "a-feat" }),
  ];
  const ids = (groups: [string, Issue[]][]) =>
    groups.map(([group, items]) => [group, items.map((item) => item.id)]);

  it("groups the issues that aren't closed", () => {
    expect(ids(parentChoices(issues, categories))).toEqual([
      ["Epics", ["a-epic"]],
      ["Features", ["a-feat"]],
      ["Other issues", ["a-1", "a-2", "a-task"]],
    ]);
  });

  it("leaves out the issue itself and everything under it", () => {
    expect(ids(parentChoices(issues, categories, "a-feat"))).toEqual([
      ["Epics", ["a-epic"]],
      ["Other issues", ["a-1", "a-2"]],
    ]);
  });
});
