import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { resolveChromePath } from "./browser-environment";

export type DiagnosticLevel = "PASS" | "WARN" | "FAIL";
export type Diagnostic = { level: DiagnosticLevel; name: string; detail: string; next?: string };

const requiredFiles = [
  "package.json",
  "index.html",
  "styles.css",
  "server.js",
  "app/asasbits-studio.ts",
  "app/asasbits-studio.browser.js",
  "docs/MAINTAINER-HANDBOOK.md",
  "docs/MAINTAINER-LAB-SOLUTIONS.md",
  "tests/browser-smoke.js"
];

export async function inspectRepository(root: string, options: {
  environment?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  gitStatus?: string | null;
} = {}) {
  const environment = options.environment || process.env;
  const platform = options.platform || process.platform;
  const diagnostics: Diagnostic[] = [];
  const add = (level: DiagnosticLevel, name: string, detail: string, next?: string) => diagnostics.push({ level, name, detail, next });

  const missing = requiredFiles.filter(file => !existsSync(join(root, file)));
  if (missing.length) add("FAIL", "Repository files", `Missing: ${missing.join(", ")}`, "Restore the missing files from Git before making changes.");
  else add("PASS", "Repository files", `Found all ${requiredFiles.length} required entry points.`);

  const sourcePath = join(root, "app", "asasbits-studio.ts");
  const bundlePath = join(root, "app", "asasbits-studio.browser.js");
  if (existsSync(sourcePath) && existsSync(bundlePath)) {
    const [sourceInfo, bundleInfo] = await Promise.all([stat(sourcePath), stat(bundlePath)]);
    const banner = (await Bun.file(bundlePath).text()).slice(0, 100);
    if (!banner.includes("Generated browser artifact")) {
      add("FAIL", "Generated bundle", "The browser bundle does not contain its generated-file banner.", "Do not edit the bundle directly. Run: bun run build");
    } else if (bundleInfo.mtimeMs < sourceInfo.mtimeMs) {
      add("WARN", "Generated bundle", "The TypeScript source is newer than the browser bundle.", "Run: bun run build");
    } else add("PASS", "Generated bundle", "The browser artifact is present and not older than its source.");
  }

  const chrome = resolveChromePath(platform, environment);
  if (chrome) add("PASS", "Chrome", chrome);
  else {
    const override = environment.CHROME_PATH ? `CHROME_PATH points to ${environment.CHROME_PATH}, but that file does not exist.` : "No supported Chrome or Chromium executable was found.";
    add("FAIL", "Chrome", override, "Install Chrome/Chromium or set CHROME_PATH to its executable.");
  }

  let gitStatus = options.gitStatus;
  if (gitStatus === undefined) {
    if (!existsSync(join(root, ".git"))) gitStatus = null;
    else {
      const result = Bun.spawnSync(["git", "status", "--short"], { cwd: root, stdout: "pipe", stderr: "pipe" });
      gitStatus = result.exitCode === 0 ? result.stdout.toString().trim() : null;
    }
  }
  if (gitStatus === null) add("WARN", "Git worktree", "Git status could not be read.", "Run: git status --short");
  else if (gitStatus) add("WARN", "Git worktree", "There are uncommitted changes. Protect them before starting a lab.", "Run: git status --short, then commit or git stash push");
  else add("PASS", "Git worktree", "The working tree is clean.");

  const registryPath = join(root, ".asasbits-data", "projects.json");
  if (!existsSync(registryPath)) add("PASS", "Project-service data", "No server registry exists yet; it will be created on first synchronized save.");
  else {
    try {
      const registry = await Bun.file(registryPath).json();
      if (!Array.isArray(registry?.workspaces) || !Array.isArray(registry?.closedWorkspaces)) throw new Error("workspace lists are missing");
      add("PASS", "Project-service data", `Readable registry with ${registry.workspaces.length} active project(s).`);
    } catch (error) {
      add("FAIL", "Project-service data", `The local registry is not readable: ${error instanceof Error ? error.message : error}`, "Do not overwrite it. Copy .asasbits-data/projects.json, then restore a valid export or known-good registry.");
    }
  }
  return diagnostics;
}

export function printDiagnostics(diagnostics: Diagnostic[]) {
  for (const item of diagnostics) {
    console.log(`[${item.level}] ${item.name}: ${item.detail}`);
    if (item.next) console.log(`       Next: ${item.next}`);
  }
  const counts = { PASS: 0, WARN: 0, FAIL: 0 };
  diagnostics.forEach(item => counts[item.level]++);
  console.log(`\nDoctor summary: ${counts.PASS} passed, ${counts.WARN} warning(s), ${counts.FAIL} failure(s).`);
  return counts.FAIL ? 1 : 0;
}

if (import.meta.main) {
  const root = new URL("..", import.meta.url).pathname;
  process.exitCode = printDiagnostics(await inspectRepository(root));
}
