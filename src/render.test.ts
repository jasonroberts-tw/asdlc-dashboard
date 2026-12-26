// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Column, ColumnId } from "./board";
import type { Issue } from "./beads";
import { progressBar, renderColumns, statusChip, typeChip, type BoardContext } from "./render";
import { CATEGORIES, issue, NOW } from "./test-support";

const context: BoardContext = {
  categories: CATEGORIES,
  blockedBy: {},
  progress: new Map(),
  selectedId: null,
  now: NOW,
};

let board: HTMLElement;

beforeEach(() => {
  board = document.createElement("main");
  document.body.replaceChildren(board);
});

function column(id: ColumnId, issues: Issue[], hidden = 0): Column {
  return { id, title: id, hint: "", issues, hidden };
}

function render(columns: Column[], fields: Partial<BoardContext> = {}, doneDays = 7): void {
  renderColumns(board, columns, { ...context, ...fields }, doneDays);
}

const text = (selector: string) => board.querySelector(selector)?.textContent;

describe("renderColumns", () => {
  it("draws a card for each issue under its column's title and count", () => {
    render([column("ready", [issue("a"), issue("b")]), column("done", [])]);
    expect(text(".column-ready .count")).toBe("2");
    expect([...board.querySelectorAll<HTMLElement>(".card")].map((c) => c.dataset.issue)).toEqual([
      "a",
      "b",
    ]);
    expect(text(".column-done .column-empty")).toBe("Nothing here");
  });

  it("shows markup in a title as text", () => {
    render([column("ready", [issue("a", { title: "<img src=x onerror=alert(1)>" })])]);
    expect(text(".card-title")).toBe("<img src=x onerror=alert(1)>");
    expect(board.querySelector("img")).toBeNull();
  });

  it("shows blockers, comments, progress and the assignee", () => {
    render([column("blocked", [issue("a", { comment_count: 1, assignee: "Sam Lee" })])], {
      blockedBy: { a: ["b", "c"] },
      progress: new Map([["a", { done: 1, total: 4 }]]),
    });
    const blocked = board.querySelector<HTMLElement>(".badge-blocked")!;
    expect([blocked.textContent, blocked.title]).toEqual(["2", "Blocked by b, c"]);
    expect(board.querySelector('[title="1 comment"]')?.textContent).toBe("1");
    expect(text(".progress-text")).toBe("1/4");
    expect(text(".avatar")).toBe("SL");
  });

  it("folds labels after the third into a count", () => {
    render([column("ready", [issue("a", { labels: ["l1", "l2", "l3", "l4", "l5"] })])]);
    const labels = [...board.querySelectorAll<HTMLElement>(".label")];
    expect(labels.map((label) => label.textContent)).toEqual(["l1", "l2", "l3", "+2"]);
    expect(labels[3].title).toBe("l4, l5");
  });

  it("dates a card by what matters in its column", () => {
    const dates = {
      started_at: "2026-09-28T09:00:00Z",
      closed_at: "2026-09-28T11:00:00Z",
      defer_until: "2026-10-01T12:00:00Z",
    };
    const when = (id: ColumnId) => {
      render([column(id, [issue("a", dates)])]);
      return text(".when");
    };
    expect(when("ready")).toBe("updated 2h ago");
    expect(when("active")).toBe("started 3h ago");
    expect(when("done")).toBe("closed 1h ago");
    expect(when("hold")).toBe("until in 3d");
  });

  it("says how many closed issues the window leaves out", () => {
    render([column("done", [], 3)], {}, 1);
    expect(text(".column-note")).toBe("3 closed more than a day ago");
    render([column("done", [], 3)], {}, 30);
    expect(text(".column-note")).toBe("3 closed more than 30 days ago");
  });

  it("keeps the scroll position, the focused card and the selection when drawn again", () => {
    const columns = [column("ready", [issue("a"), issue("b.1")])];
    render(columns);
    board.querySelector<HTMLElement>(".column-body")!.scrollTop = 40;
    board.querySelector<HTMLElement>('[data-issue="b.1"]')!.focus();
    render(columns, { selectedId: "a" });
    expect(board.querySelector<HTMLElement>(".column-body")!.scrollTop).toBe(40);
    expect((document.activeElement as HTMLElement).dataset.issue).toBe("b.1");
    expect(board.querySelector<HTMLElement>(".card.selected")!.dataset.issue).toBe("a");
  });
});

describe("chips and progress", () => {
  it("makes class names out of custom types", () => {
    expect(typeChip("My Type!").className).toBe("type type-my-type-");
  });

  it("colors a status by its category, and one without a category as active", () => {
    expect(statusChip("in_progress", "wip").className).toBe("status status-wip");
    expect(statusChip("in_progress", "wip").textContent).toBe("in progress");
    expect(statusChip("odd", undefined).className).toBe("status status-active");
  });

  it("fills the bar in proportion, also with nothing to do", () => {
    const width = (done: number, total: number) =>
      progressBar({ done, total }).querySelector<HTMLElement>(".progress-fill")!.style.width;
    expect(width(1, 3)).toBe("33%");
    expect(width(0, 0)).toBe("0%");
  });
});
