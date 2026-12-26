import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A throwaway folder with a beads database, whose issue IDs start with `e2e-`. */
export interface TestWorkspace {
  dir: string;
  /** Runs bd in the folder, as an agent working beside the app would. */
  bd(...args: string[]): string;
  /** An issue as bd reports it. */
  show(id: string): Record<string, unknown>;
  remove(): void;
}

/** A new empty folder. Resolved, since bd reports real paths and macOS's temp folder is a link. */
export function tempFolder(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "asdlc-e2e-")));
}

export function createWorkspace(): TestWorkspace {
  const dir = tempFolder();
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, BEADS_ACTOR: "e2e", BD_NON_INTERACTIVE: "1" },
    });
  const bd = (...args: string[]) => run("bd", args);
  run("git", ["init", "-q"]);
  bd("init", "--non-interactive", "-q", "-p", "e2e");
  return {
    dir,
    bd,
    show: (id) => JSON.parse(bd("--readonly", "--json", "show", id))[0],
    remove: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}
