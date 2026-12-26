/** Shared by the tests of the UI modules, which run in jsdom. Not part of the app. */
/// <reference types="vite/client" />
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { vi } from "vitest";
import type { BoardData, Issue, IssueDetail, StatusCategory, Workspace } from "./beads";
import page from "../index.html?raw";

export const NOW = new Date("2026-09-28T12:00:00Z");

export const CATEGORIES: Record<string, StatusCategory> = {
  open: "active",
  in_progress: "wip",
  blocked: "wip",
  closed: "done",
  deferred: "frozen",
};

export function issue(id: string, fields: Partial<Issue> = {}): Issue {
  return {
    id,
    title: `Title of ${id}`,
    status: "open",
    priority: 2,
    issue_type: "task",
    created_at: "2026-09-01T00:00:00Z",
    updated_at: "2026-09-28T10:00:00Z",
    ...fields,
  };
}

/** Adds the parts of the browser that jsdom leaves out and the app calls. */
export function polyfillDom(): void {
  Element.prototype.scrollIntoView ??= () => {};
  // As in a browser, `close` fires after the call returns.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
    queueMicrotask(() => this.dispatchEvent(new Event("close")));
  };
}

/** What a user does to a text field, a select or a text area. */
export function enter(
  control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
): void {
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
}

export function press(key: string, init: KeyboardEventInit = {}, target?: Element): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (target ?? document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

/** A click with the pointer, which the app follows from where the press began. */
export function click(target: Element, pressedOn: Element = target): void {
  pressedOn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

type Payload = Record<string, unknown>;

/** Stands in for the Rust side and the plugins. A test changes its fields as it goes. */
export class FakeBackend {
  workspace: Workspace = {
    beads_dir: "/work/app/.beads",
    prefix: "app",
    status_categories: CATEGORIES,
    issue_types: ["task", "bug", "feature", "epic"],
  };
  board: BoardData = { issues: [], blocked_by: {} };
  details: Record<string, Partial<IssueDetail>> = {};
  marker = 1;
  /** What the folder picker returns. */
  picked: string | null = null;
  /** Answers that replace a command's own; throw to make the command fail. */
  overrides: Record<string, (payload: Payload) => unknown> = {};
  readonly calls: { command: string; payload: Payload }[] = [];

  handle(command: string, payload: Payload): unknown {
    this.calls.push({ command, payload });
    const override = this.overrides[command];
    if (override) return override(payload);
    switch (command) {
      case "open_workspace":
        return this.workspace;
      case "load_board":
        return structuredClone(this.board);
      case "load_issue": {
        const id = payload.id as string;
        const { dependencies: _, ...listed } = this.board.issues.find((i) => i.id === id)!;
        return { ...listed, ...this.details[id] };
      }
      case "change_marker":
        return this.marker;
      case "plugin:dialog|open":
        return this.picked;
      default:
        return null;
    }
  }

  payloads(command: string): Payload[] {
    return this.calls.filter((call) => call.command === command).map((call) => call.payload);
  }
}

/** Undoes what the app did to the page's globals, which outlive the module. */
let stopApp: (() => void) | null = null;

/** Loads the page and runs `main.ts` afresh, as opening a window does. */
export async function startApp(
  backend: FakeBackend,
  { window: label = "main", recents = [] as string[] } = {},
): Promise<void> {
  stopApp?.();
  polyfillDom();
  const parsed = new DOMParser().parseFromString(page, "text/html");
  document.body.replaceChildren(...parsed.body.childNodes);
  if (recents.length > 0) localStorage.setItem("recent-workspaces", JSON.stringify(recents));
  // What `isTauri` looks for.
  Object.assign(globalThis, { isTauri: true });
  mockWindows(label);
  mockIPC((command, payload) => backend.handle(command, (payload ?? {}) as Payload));

  const listeners = new AbortController();
  const spies = [document, window].map((target) => {
    const add = target.addEventListener.bind(target) as EventTarget["addEventListener"];
    return vi
      .spyOn(target as EventTarget, "addEventListener")
      .mockImplementation((type, listener, options) =>
        add(type, listener, {
          ...(typeof options === "object" ? options : { capture: options }),
          signal: listeners.signal,
        }),
      );
  });
  stopApp = () => {
    listeners.abort();
    stopApp = null;
  };
  vi.resetModules();
  await import("./main");
  for (const spy of spies) spy.mockRestore();
  await settle();
}

/** Lets the answers from the backend arrive and be drawn, without moving the clock. */
export async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
}
