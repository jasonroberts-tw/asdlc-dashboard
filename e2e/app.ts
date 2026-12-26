import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Builder, By, until, type WebDriver, type WebElement } from "selenium-webdriver";

/** What `pnpm build:e2e` builds: the app with a WebDriver server inside it. */
const BINARY = fileURLToPath(
  new URL(
    `../src-tauri/target/debug/asdlc-dashboard-e2e${process.platform === "win32" ? ".exe" : ""}`,
    import.meta.url,
  ),
);
const START_TIMEOUT_MS = 60_000;
/** Longer than the board's 2 s watch interval plus a reload on a slow machine. */
const WAIT_MS = 20_000;

/** The running app, driven through its window. */
export class App {
  private constructor(
    private readonly process: ChildProcess,
    readonly driver: WebDriver,
  ) {}

  static async start(): Promise<App> {
    if (!existsSync(BINARY)) throw new Error(`${BINARY} is missing: run pnpm build:e2e`);
    const port = await freePort();
    const child = spawn(BINARY, {
      env: { ...process.env, TAURI_WEBDRIVER_PORT: String(port), BEADS_ACTOR: "e2e" },
      stdio: "inherit",
    });
    try {
      const server = `http://127.0.0.1:${port}`;
      await serverReady(server, child);
      const driver = await new Builder()
        .usingServer(server)
        .withCapabilities({ browserName: "tauri" })
        .build();
      const app = new App(child, driver);
      // The server answers before the page has loaded.
      await app.find("#empty:not([hidden])");
      // An earlier run's recent folders and preferences, kept under the test build's own name.
      await driver.executeScript("localStorage.clear()");
      return app;
    } catch (error) {
      child.kill();
      throw error;
    }
  }

  async stop(): Promise<void> {
    const exited = new Promise((resolve) => this.process.once("exit", resolve));
    if (this.process.exitCode !== null || !this.process.kill()) return;
    await exited;
  }

  /**
   * Opens a folder the way the app reopens the last one at startup. The folder picker is a
   * native dialog, which WebDriver can't reach.
   */
  async openFolder(dir: string): Promise<void> {
    await this.driver.executeScript(
      "localStorage.setItem('recent-workspaces', JSON.stringify([arguments[0]]))",
      dir,
    );
    await this.driver.navigate().refresh();
  }

  find(css: string): Promise<WebElement> {
    return this.driver.wait(until.elementLocated(By.css(css)), WAIT_MS, `No element ${css}`);
  }

  async click(css: string): Promise<void> {
    await (await this.find(css)).click();
  }

  async text(css: string): Promise<string> {
    return (await this.find(css)).getText();
  }

  /** The control of the issue form under a label. */
  field(label: string): Promise<WebElement> {
    return this.driver.wait(
      until.elementLocated(
        By.xpath(`//dialog//label[span[starts-with(normalize-space(), "${label}")]]/*[last()]`),
      ),
      WAIT_MS,
      `No form field ${label}`,
    );
  }

  /** Waits until the column holds the card. */
  cardIn(column: string, id: string): Promise<WebElement> {
    return this.find(`[data-column="${column}"] .card[data-issue="${id}"]`);
  }

  async formClosed(): Promise<void> {
    await this.driver.wait(
      async () => (await this.driver.findElements(By.css("dialog"))).length === 0,
      WAIT_MS,
      "The issue form is still open",
    );
  }

  async waitFor(condition: () => Promise<boolean>, what: string): Promise<void> {
    await this.driver.wait(condition, WAIT_MS, `Timed out waiting for ${what}`);
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

async function serverReady(server: string, child: ChildProcess): Promise<void> {
  let failure: Error | null = null;
  child.once("error", (error) => (failure = error));
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (failure) throw failure;
    if (child.exitCode !== null) throw new Error(`The app exited with code ${child.exitCode}`);
    try {
      if ((await fetch(`${server}/status`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The app's WebDriver server did not start");
}
