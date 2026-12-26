// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Issue } from "./beads";
import type { GraphDirection } from "./graph";
import { renderGraph } from "./graph-view";
import { CATEGORIES, issue } from "./test-support";

function linked(id: string, links: [dependsOn: string, type: string][], fields: Partial<Issue> = {}) {
  return issue(id, {
    dependencies: links.map(([depends_on_id, type]) => ({ issue_id: id, depends_on_id, type })),
    ...fields,
  });
}

function render(root: string, issues: Issue[], direction: GraphDirection = "dependencies"): HTMLElement {
  const container = document.createElement("section");
  container.append(
    ...renderGraph(root, direction, {
      issues,
      issuesById: new Map(issues.map((i) => [i.id, i])),
      categories: CATEGORIES,
      selectedId: "b",
    }),
  );
  return container;
}

const issues = [
  linked("a", [
    ["b", "blocks"],
    ["gone", "tracks"],
  ]),
  linked("b", [["c", "custom"]]),
  issue("c", { status: "closed" }),
];

const texts = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].map((node) => node.textContent);

describe("renderGraph", () => {
  it("draws a box for every linked issue and marks the special ones", () => {
    const graph = render("a", issues);
    const classes = Object.fromEntries(
      [...graph.querySelectorAll<HTMLElement>(".graph-node")].map((n) => [n.dataset.issue, n.className]),
    );
    expect(classes).toEqual({
      a: "graph-node root",
      b: "graph-node selected",
      c: "graph-node done",
      gone: "graph-node unknown",
    });
    expect(texts(graph, '[data-issue="gone"] .graph-node-title')).toEqual(["Not in this folder's issues"]);
    expect(texts(graph, ".graph-summary")).toEqual(["3 linked issues"]);
  });

  it("describes each link the way it was made, whichever way the graph runs", () => {
    expect(texts(render("b", issues), ".graph-link title")).toEqual(["b depends on c via custom"]);
    expect(texts(render("c", issues, "dependents"), ".graph-link title").sort()).toEqual([
      "a depends on b via blocks",
      "b depends on c via custom",
    ]);
  });

  it("marks a link that closes a cycle", () => {
    const cycle = [
      linked("a", [["b", "blocks"]]),
      linked("b", [["c", "blocks"]]),
      linked("c", [["a", "blocks"]]),
    ];
    expect(texts(render("a", cycle), ".graph-link.back title")).toEqual([
      "c depends on a via blocks, closing a cycle",
    ]);
  });

  it("lists the link types in use, known ones first", () => {
    expect(texts(render("a", issues), ".graph-legend li")).toEqual(["blocks", "tracks", "custom"]);
  });

  it("says when nothing is linked, and leaves out the legend", () => {
    const alone = [issue("x")];
    expect(texts(render("x", alone), ".graph-summary")).toEqual(["Depends on no other issue"]);
    expect(texts(render("x", alone, "dependents"), ".graph-summary")).toEqual(["No issue depends on it"]);
    expect(render("x", alone).querySelector(".graph-legend")).toBeNull();
  });

  it("shows which direction it follows", () => {
    const pressed = render("a", issues, "dependents").querySelector('[aria-pressed="true"]')!;
    expect(pressed.textContent).toBe("Dependents");
  });
});
