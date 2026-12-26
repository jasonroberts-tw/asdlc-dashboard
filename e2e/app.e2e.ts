import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { App } from "./app";
import { createWorkspace, tempFolder, type TestWorkspace } from "./workspace";

let workspace: TestWorkspace;
let app: App;

beforeAll(async () => {
  workspace = createWorkspace();
  const { bd } = workspace;
  bd("-q", "create", "Lay the foundation", "--id", "e2e-base", "--description", "Dig **deep**.");
  bd("-q", "create", "Raise the walls", "--id", "e2e-walls");
  bd("-q", "dep", "add", "e2e-walls", "e2e-base");
  bd("-q", "create", "Paint the door", "--id", "e2e-door", "--notes", "Two coats");
  app = await App.start();
  await app.openFolder(workspace.dir);
});

afterAll(async () => {
  await app?.stop();
  workspace?.remove();
});

describe("the app with a real bd workspace", () => {
  it("shows the issues in columns", async () => {
    await app.cardIn("ready", "e2e-base");
    await app.cardIn("ready", "e2e-door");
    await app.cardIn("blocked", "e2e-walls");
    expect(await app.text("#workspace-path")).toBe(workspace.dir);
  });

  it("shows an issue's details and the issues linked to it", async () => {
    await (await app.cardIn("ready", "e2e-base")).click();
    expect(await app.text("#detail .detail-title")).toBe("Lay the foundation");
    expect(await app.text("#detail .markdown strong")).toBe("deep");
    // The links to an issue come from `bd show` alone.
    expect(await app.text('#detail .relation[data-issue="e2e-walls"]')).toContain("Raise the walls");
    await app.click('[data-action="close-detail"]');
  });

  it("creates an issue", async () => {
    await app.click("#new-issue");
    await (await app.field("Title")).sendKeys("--hang the sign");
    await (await app.field("Labels")).sendKeys("outside, sign");
    await app.click('dialog button[type="submit"]');
    await app.formClosed();

    expect(await app.text("#detail .detail-title")).toBe("--hang the sign");
    const id = (await (await app.find("#detail .detail-id")).getAttribute("data-id"))!;
    await app.cardIn("ready", id);
    expect(workspace.show(id)).toMatchObject({
      title: "--hang the sign",
      issue_type: "task",
      labels: ["outside", "sign"],
      created_by: "e2e",
    });
    await app.click('[data-action="close-detail"]');
  });

  it("saves only the fields that were edited", async () => {
    await (await app.cardIn("ready", "e2e-door")).click();
    await app.click('[data-action="edit-issue"]');
    const title = await app.field("Title");
    await title.clear();
    await title.sendKeys("Paint the door red");
    // Written while the form is open, by someone else.
    workspace.bd("-q", "update", "e2e-door", "--notes", "Three coats");
    await app.click('dialog button[type="submit"]');
    await app.formClosed();

    expect(await app.text('.card[data-issue="e2e-door"] .card-title')).toBe("Paint the door red");
    expect(workspace.show("e2e-door")).toMatchObject({
      title: "Paint the door red",
      notes: "Three coats",
    });
    await app.click('[data-action="close-detail"]');
  });

  it("notices what bd writes outside the app", async () => {
    workspace.bd("-q", "create", "Order the roof tiles", "--id", "e2e-tiles");
    await app.cardIn("ready", "e2e-tiles");
    workspace.bd("-q", "update", "e2e-tiles", "--status", "in_progress");
    await app.cardIn("active", "e2e-tiles");
  });

  it("opens a second window", async () => {
    const [first, ...others] = await app.driver.getAllWindowHandles();
    expect(others).toEqual([]);
    await app.click("#new-window");
    await app.waitFor(
      async () => (await app.driver.getAllWindowHandles()).length === 2,
      "a second window",
    );
    const second = (await app.driver.getAllWindowHandles()).find((handle) => handle !== first)!;
    await app.driver.switchTo().window(second);
    try {
      // Only the first window reopens the last folder.
      await app.find("#empty:not([hidden])");
      expect(await app.text("#empty h1")).toBe("Open a beads database");
    } finally {
      await app.driver.close();
      await app.driver.switchTo().window(first);
    }
  });

  it("says why a folder without a beads database can't be opened", async () => {
    const folder = tempFolder();
    try {
      await app.openFolder(folder);
      expect(await app.text("#banner .banner-text")).toContain(`Couldn't open ${folder}`);
      expect(await (await app.find("#empty")).isDisplayed()).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
