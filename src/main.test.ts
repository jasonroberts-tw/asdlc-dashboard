// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, enter, FakeBackend, issue, NOW, press, settle, startApp } from "./test-support";

const ROOT = "/work/app";

let backend: FakeBackend;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  backend = new FakeBackend();
  backend.board = {
    issues: [
      issue("app-epic", { issue_type: "epic", title: "The epic" }),
      issue("app-1", { parent: "app-epic", title: "Ready one", assignee: "sam" }),
      issue("app-2", {
        title: "Blocked one",
        dependencies: [{ issue_id: "app-2", depends_on_id: "app-1", type: "blocks" }],
      }),
      issue("app-3", { title: "Working", status: "in_progress" }),
      issue("app-4", { title: "Parked", status: "deferred" }),
    ],
    blocked_by: { "app-2": ["app-1"] },
  };
});
afterEach(() => {
  vi.useRealTimers();
});

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const card = (id: string) => $(`.card[data-issue="${id}"]`);
const action = (name: string) => $(`[data-action="${name}"]`);
const banner = () => ($("#banner").hidden ? null : $(".banner-text").textContent);

/** Column to the issues in it, as shown. */
function board(): Record<string, string[]> {
  return Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>(".column-body")].map((body) => [
      body.dataset.column!,
      [...body.querySelectorAll<HTMLElement>(".card")].map((c) => c.dataset.issue!),
    ]),
  );
}

const openApp = () => startApp(backend, { recents: [ROOT] });

async function select(id: string): Promise<void> {
  click(card(id));
  await settle();
}

describe("starting", () => {
  it("asks for a folder the first time", async () => {
    await startApp(backend);
    expect($("#empty").hidden).toBe(false);
    expect($("#new-issue").hidden).toBe(true);
    expect(backend.payloads("open_workspace")).toEqual([]);
  });

  it("reopens the last folder and shows its issues in columns", async () => {
    await openApp();
    expect(backend.payloads("open_workspace")).toEqual([{ path: ROOT }]);
    expect(board()).toEqual({
      hold: ["app-4"],
      blocked: ["app-2"],
      ready: ["app-epic", "app-1"],
      active: ["app-3"],
    });
    expect($("#workspace-path").textContent).toBe(ROOT);
    expect(backend.payloads("plugin:window|set_title")[0]).toMatchObject({
      value: "app — ASDLC Dashboard",
    });
  });

  it("starts a second window without a folder", async () => {
    await startApp(backend, { window: "board-1", recents: [ROOT] });
    expect($("#empty").hidden).toBe(false);
    expect(backend.payloads("open_workspace")).toEqual([]);
    expect($<HTMLSelectElement>("#recent").hidden).toBe(false);
  });
});

describe("opening a folder", () => {
  it("opens the picked folder and remembers it first", async () => {
    await openApp();
    backend.picked = "/work/other";
    click(action("open-folder"));
    await settle();
    expect($("#workspace-path").textContent).toBe("/work/other");
    expect(JSON.parse(localStorage.getItem("recent-workspaces")!)).toEqual(["/work/other", ROOT]);
  });

  it("changes nothing when the picker is cancelled", async () => {
    await openApp();
    click(action("open-folder"));
    await settle();
    expect(backend.payloads("open_workspace")).toHaveLength(1);
  });

  it("says why a folder can't be opened and keeps the board", async () => {
    await openApp();
    backend.picked = "/tmp";
    backend.overrides.open_workspace = () => {
      throw "no beads database found";
    };
    click(action("open-folder"));
    await settle();
    expect(banner()).toBe("Couldn't open /tmp: no beads database found");
    expect(card("app-1")).not.toBeNull();
    expect(localStorage.getItem("recent-workspaces")).toBe(JSON.stringify([ROOT]));
  });

  it("drops the answer about a folder the user has since left", async () => {
    await openApp();
    let answer!: (board: unknown) => void;
    backend.overrides.load_board = () => new Promise((resolve) => (answer = resolve));
    press("r", { metaKey: true });
    await settle();
    delete backend.overrides.load_board;
    backend.picked = "/work/other";
    backend.board = { issues: [issue("other-1")], blocked_by: {} };
    click(action("open-folder"));
    await settle();
    answer({ issues: [issue("app-late")], blocked_by: {} });
    await settle();
    expect(board()).toEqual({ ready: ["other-1"] });
  });
});

describe("keeping up with the database", () => {
  it("reloads when bd has written, and not otherwise", async () => {
    await openApp();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(backend.payloads("load_board")).toHaveLength(1);
    backend.board.issues.push(issue("app-5"));
    backend.marker = 2;
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(card("app-5")).not.toBeNull();
    expect(backend.payloads("load_board")).toHaveLength(2);
  });

  it("reloads every minute for changes that leave no marker", async () => {
    await openApp();
    await vi.advanceTimersByTimeAsync(64_000);
    expect(backend.payloads("load_board")).toHaveLength(2);
  });

  it("keeps the board and offers a retry when a reload fails", async () => {
    await openApp();
    backend.overrides.load_board = () => {
      throw "database is locked";
    };
    click(action("refresh"));
    await settle();
    expect(banner()).toBe("Couldn't load issues: database is locked");
    expect(card("app-1")).not.toBeNull();
    delete backend.overrides.load_board;
    click($('#banner [data-action="refresh"]'));
    await settle();
    expect(banner()).toBeNull();
  });
});

describe("filters", () => {
  it("narrows the board and clears again", async () => {
    await openApp();
    enter($<HTMLInputElement>("#search"), "blocked");
    expect(board()).toEqual({ blocked: ["app-2"] });
    expect($("#clear-filters").hidden).toBe(false);
    click(action("clear-filters"));
    expect(Object.values(board()).flat()).toHaveLength(5);
  });

  it("remembers preferences, but not filters, for the next start", async () => {
    await openApp();
    $<HTMLInputElement>("#filter-hold").checked = true;
    enter($<HTMLSelectElement>("#filter-done"), "30");
    enter($<HTMLSelectElement>("#filter-assignee"), "sam");
    await openApp();
    expect($<HTMLSelectElement>("#filter-done").value).toBe("30");
    expect($<HTMLSelectElement>("#filter-assignee").value).toBe("");
    expect(board()).not.toHaveProperty("hold");
    expect(card("app-3")).not.toBeNull();
  });

  it("drops a filter whose choice is gone after a reload", async () => {
    await openApp();
    enter($<HTMLSelectElement>("#filter-assignee"), "sam");
    delete backend.board.issues[1].assignee;
    click(action("refresh"));
    await settle();
    expect($<HTMLSelectElement>("#filter-assignee").value).toBe("");
    expect(Object.values(board()).flat()).toHaveLength(5);
  });
});

describe("the details panel", () => {
  it("opens from a card by click or key, and closes with Esc", async () => {
    await openApp();
    await select("app-1");
    expect($(".detail-title").textContent).toBe("Ready one");
    expect(card("app-1").classList).toContain("selected");
    press("Escape");
    expect($("#detail").hidden).toBe(true);
    expect(document.activeElement).toBe(card("app-1"));
    press("Enter");
    await settle();
    expect($("#detail").hidden).toBe(false);
  });

  it("closes on a click on empty space, but not at the end of a drag out of it", async () => {
    await openApp();
    await select("app-1");
    click($("#board"), $(".detail-title"));
    expect($("#detail").hidden).toBe(false);
    click($("#board"));
    expect($("#detail").hidden).toBe(true);
  });

  it("ignores the answer for an issue that is no longer shown", async () => {
    await openApp();
    const answers: Record<string, (detail: unknown) => void> = {};
    backend.overrides.load_issue = ({ id }) =>
      new Promise((resolve) => (answers[id as string] = resolve));
    await select("app-1");
    await select("app-3");
    const answer = (id: string) =>
      answers[id]({
        ...issue(id),
        comments: [{ id: "1", author: "sam", text: `About ${id}`, created_at: NOW.toISOString() }],
      });
    answer("app-3");
    answer("app-1");
    await settle();
    expect($(".detail-title").textContent).toBe("Working");
    expect($(".comment .markdown").textContent!.trim()).toBe("About app-3");
  });

  it("opens web links in the browser and ignores other kinds", async () => {
    backend.board.issues[1].description = "[site](https://example.com) and [file](docs/plan.md)";
    await openApp();
    await select("app-1");
    const links = document.querySelectorAll(".markdown a[href]");
    expect(links).toHaveLength(2);
    links.forEach((link) => click(link));
    await settle();
    expect(backend.payloads("plugin:opener|open_url").map((p) => p.url)).toEqual([
      "https://example.com",
    ]);
  });
});

describe("creating and editing", () => {
  const submit = () => click($('dialog button[type="submit"]'));
  const title = () => $<HTMLInputElement>('dialog input[type="text"]');

  it("creates an issue under the filtered epic and shows it", async () => {
    await openApp();
    enter($<HTMLSelectElement>("#filter-epic"), "app-epic");
    backend.overrides.create_issue = () => {
      const created = issue("app-new", { title: "New one", parent: "app-epic" });
      backend.board.issues.push(created);
      return created;
    };
    press("c", {}, document.body);
    enter(title(), "New one");
    submit();
    await settle();
    expect(backend.payloads("create_issue")).toEqual([
      {
        path: ROOT,
        fields: { title: "New one", issue_type: "task", priority: 2, status: "open", parent: "app-epic" },
      },
    ]);
    expect(document.querySelector("dialog")).toBeNull();
    expect(card("app-new")).not.toBeNull();
    expect($(".detail-title").textContent).toBe("New one");
  });

  it("sends an edit as the changed fields and reloads the board", async () => {
    await openApp();
    await select("app-1");
    backend.overrides.update_issue = () => (backend.board.issues[1].title = "Renamed");
    press("e", {}, document.body);
    enter(title(), "Renamed");
    submit();
    await settle();
    expect(backend.payloads("update_issue")).toEqual([
      { path: ROOT, id: "app-1", fields: { title: "Renamed" } },
    ]);
    expect(card("app-1").querySelector(".card-title")!.textContent).toBe("Renamed");
  });

  it("leaves the app's shortcuts alone while the form is open", async () => {
    await openApp();
    click(action("new-issue"));
    press("o", { metaKey: true });
    press("/");
    await settle();
    expect(backend.payloads("plugin:dialog|open")).toEqual([]);
    expect(document.activeElement).toBe(title());
  });
});

describe("the dependency graph", () => {
  it("turns to the direction that has links, and opens issues beside it", async () => {
    await openApp();
    await select("app-1");
    // app-1 depends on nothing; app-2 depends on it.
    click(action("open-graph"));
    expect($('[aria-pressed="true"]').dataset.direction).toBe("dependents");
    click($('.graph-node[data-issue="app-2"]'));
    await settle();
    expect($(".detail-title").textContent).toBe("Blocked one");
    press("Escape");
    expect($("#graph").hidden).toBe(false);
    press("Escape");
    expect($("#graph").hidden).toBe(true);
  });
});

describe("windows and zoom", () => {
  it("opens another window", async () => {
    await openApp();
    press("n", { metaKey: true });
    await settle();
    expect(backend.payloads("new_window")).toHaveLength(1);
  });

  it("zooms in steps and remembers the level", async () => {
    await openApp();
    press("=", { metaKey: true });
    press("+", { ctrlKey: true });
    press("-", { metaKey: true });
    await settle();
    const levels = backend.payloads("plugin:webview|set_webview_zoom").map((p) => p.value);
    expect(levels).toEqual([1.1, 1.25, 1.1]);
    expect(localStorage.getItem("zoom")).toBe("1.1");
  });

  it("follows a zoom made in another window", async () => {
    await openApp();
    localStorage.setItem("zoom", "1.5");
    window.dispatchEvent(new StorageEvent("storage", { key: "zoom" }));
    await settle();
    expect(backend.payloads("plugin:webview|set_webview_zoom")).toMatchObject([{ value: 1.5 }]);
  });
});
