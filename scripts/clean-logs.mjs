#!/usr/bin/env node
/**
 * Clears local runtime / Firebase emulator log files.
 *
 * On Windows, delegates to clean-logs.ps1 so locked start-app redirects can be
 * truncated with shared file access. On other platforms, deletes/truncates
 * directly via Node.
 */
import { spawnSync } from "node:child_process";
import { open, readdir, rm, stat, truncate } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "..");

if (os.platform() === "win32") {
  const ps1 = path.join(scriptDir, "clean-logs.ps1");
  const result = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1],
    { cwd: root, stdio: "inherit" },
  );
  process.exit(result.status ?? 1);
}

const deleted = [];
const truncated = [];
const missing = [];
const failed = [];

async function clearFile(target) {
  const absolute = path.resolve(root, target);
  try {
    const info = await stat(absolute);
    if (info.isDirectory()) {
      failed.push({ target, error: "path is a directory" });
      return;
    }
  } catch {
    missing.push(target);
    return;
  }

  try {
    await rm(absolute, { force: true });
    deleted.push(target);
    return;
  } catch {
    // Fall through when another process holds the file open.
  }

  try {
    await truncate(absolute, 0);
    truncated.push(target);
    return;
  } catch {
    // Some environments reject truncate on open handles.
  }

  try {
    const handle = await open(absolute, "w");
    await handle.close();
    truncated.push(target);
  } catch (error) {
    failed.push({ target, error: error instanceof Error ? error.message : String(error) });
  }
}

async function clearLogDirectory(relativeDir) {
  const absolute = path.resolve(root, relativeDir);
  let entries = [];
  try {
    entries = await readdir(absolute, { withFileTypes: true });
  } catch {
    missing.push(`${relativeDir}/`);
    return;
  }

  for (const entry of entries) {
    const relative = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      try {
        await rm(path.resolve(root, relative), { force: true, recursive: true });
        deleted.push(relative);
      } catch (error) {
        failed.push({ target: relative, error: error instanceof Error ? error.message : String(error) });
      }
      continue;
    }
    await clearFile(relative);
  }
}

await clearLogDirectory(path.join(".run", "logs"));
for (const file of [
  "firebase-debug.log",
  "firestore-debug.log",
  "database-debug.log",
  "pubsub-debug.log",
  "ui-debug.log",
]) {
  await clearFile(file);
}

if (deleted.length) {
  console.log(`Deleted ${deleted.length} log path(s):`);
  for (const item of deleted) console.log(`  - ${item}`);
}
if (truncated.length) {
  console.log(`Truncated ${truncated.length} locked log file(s):`);
  for (const item of truncated) console.log(`  - ${item}`);
}
if (!deleted.length && !truncated.length) {
  console.log("No log files found to clear.");
}
if (failed.length) {
  console.error("Failed to clear:");
  for (const item of failed) console.error(`  - ${item.target}: ${item.error}`);
  process.exitCode = 1;
}
