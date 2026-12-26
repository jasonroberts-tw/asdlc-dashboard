// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Issue, IssueDetail, RelatedIssue } from "./beads";
import { renderDetail, type DetailContext, type DetailState } from "./detail";
import { issueRefPattern } from "./markdown";
import { CATEGORIES, issue, NOW } from "./test-support";

function render(
  shown: Issue,
  state: DetailState = { status: "loading" },
  others: Issue[] = [],
  fields: Partial<DetailContext> = {},
): HTMLElement {
  const issuesById = new Map([shown, ...others].map((i) => [i.id, i]));
  const panel = document.createElement("aside");
  panel.append(
    ...renderDetail(shown, state, {
      issuesById,
      blockedBy: {},
      progress: new Map(),
      categories: CATEGORIES,
      refs: { pattern: issueRefPattern("app")!, isKnown: (id) => issuesById.has(id) },
      now: NOW,
      ...fields,
    }),
  );
  return panel;
}

function loaded(shown: Issue, fields: Partial<IssueDetail>): DetailState {
  return { status: "loaded", detail: { ...shown, dependencies: undefined, ...fields } };
}

function related(id: string, dependency_type: string): RelatedIssue {
  return { id, title: `Title of ${id}`, status: "open", priority: 2, issue_type: "task", dependency_type };
}

/** The content of the section with this heading. */
function section(panel: HTMLElement, heading: string): HTMLElement | undefined {
  return [...panel.querySelectorAll<HTMLElement>(".detail-section")].find(
    (s) => s.querySelector("h3")?.textContent === heading,
  );
}

/** Heading to linked issue IDs in the Links section. */
function links(panel: HTMLElement): Record<string, string[]> {
  return Object.fromEntries(
    [...panel.querySelectorAll(".relation-group")].map((group) => [
      group.querySelector("h4")!.textContent!,
      [...group.querySelectorAll<HTMLElement>(".relation")].map((a) => a.dataset.issue!),
    ]),
  );
}

function meta(panel: HTMLElement): Record<string, string> {
  return Object.fromEntries(
    [...panel.querySelectorAll("dt")].map((dt) => [
      dt.textContent!,
      dt.nextElementSibling!.textContent!,
    ]),
  );
}

describe("renderDetail", () => {
  it("lists the fields that are set", () => {
    const parent = issue("app-epic", { title: "The epic" });
    const panel = render(
      issue("app-1", { parent: "app-epic", labels: ["ui", "api"], created_by: "sam" }),
      undefined,
      [parent],
    );
    const fields = meta(panel);
    expect(fields).toMatchObject({ Assignee: "Unassigned", Parent: "app-epicThe epic", Labels: "uiapi" });
    expect(fields.Created).toMatch(/ by sam$/);
    expect(Object.keys(fields)).not.toContain("Closed");
  });

  it("renders text as markdown, without scripts, and links the IDs of known issues", () => {
    const panel = render(
      issue("app-1", {
        description: "See **app-2** and app-9 <img src=x onerror=alert(1)><script>alert(1)</script>",
      }),
      undefined,
      [issue("app-2")],
    );
    const body = section(panel, "Description")!;
    expect(body.querySelector("strong a.issue-ref")?.textContent).toBe("app-2");
    expect(body.querySelectorAll("a")).toHaveLength(1);
    expect(body.querySelector("script")).toBeNull();
    expect(body.querySelector("img")!.hasAttribute("onerror")).toBe(false);
  });

  it("leaves out sections with nothing but whitespace", () => {
    expect(section(render(issue("app-1", { notes: " \n " })), "Notes")).toBeUndefined();
  });

  it("offers Edit only for an issue of this workspace", () => {
    const edit = '[data-action="edit-issue"]';
    expect(render(issue("app-1")).querySelector(edit)).not.toBeNull();
    const foreign = render(issue("other-1"), undefined, [], { issuesById: new Map() });
    expect(foreign.querySelector(edit)).toBeNull();
  });

  it("names the open blockers", () => {
    const panel = render(issue("app-1"), undefined, [issue("app-2")], {
      blockedBy: { "app-1": ["app-2"] },
    });
    expect(section(panel, "Blocked by")!.textContent).toContain("Title of app-2");
  });

  it("groups links in both directions by what they mean", () => {
    const shown = issue("app-1");
    const panel = render(
      shown,
      loaded(shown, {
        dependencies: [
          related("app-2", "blocks"),
          related("app-3", "parent-child"),
          related("app-4", "custom_link"),
        ],
        dependents: [
          related("app-5", "blocks"),
          related("app-6", "parent-child"),
          related("app-7", "custom_link"),
        ],
      }),
    );
    // The parent has a row of its own among the fields.
    expect(links(panel)).toEqual({
      "Depends on": ["app-2"],
      "Custom link": ["app-4"],
      Blocks: ["app-5"],
      Children: ["app-6"],
      "Custom link (from)": ["app-7"],
    });
  });

  it("falls back to the links and comment count of the list while loading", () => {
    const shown = issue("app-1", {
      comment_count: 2,
      dependencies: [{ issue_id: "app-1", depends_on_id: "app-2", type: "blocks" }],
    });
    const panel = render(shown);
    expect(links(panel)).toEqual({ "Depends on": ["app-2"] });
    expect(section(panel, "Links")!.textContent).toContain("Loading linked issues…");
    expect(section(panel, "Comments (2)")!.textContent).toContain("Loading comments…");
  });

  it("says why the links and comments didn't load", () => {
    const panel = render(issue("app-1", { comment_count: 1 }), {
      status: "failed",
      error: "bd broke",
    });
    expect(section(panel, "Links")!.querySelector(".error-text")!.textContent).toBe("bd broke");
    expect(section(panel, "Comments (1)")!.querySelector(".error-text")!.textContent).toBe("bd broke");
  });

  it("shows comments with their author", () => {
    const shown = issue("app-1");
    const panel = render(
      shown,
      loaded(shown, {
        comments: [{ id: "1", author: "sam", text: "*Done*", created_at: "2026-09-28T11:00:00Z" }],
      }),
    );
    const comment = section(panel, "Comments (1)")!.querySelector(".comment")!;
    expect(comment.querySelector("strong")!.textContent).toBe("sam");
    expect(comment.querySelector("time")!.textContent).toBe("1h ago");
    expect(comment.querySelector("em")!.textContent).toBe("Done");
  });
});
