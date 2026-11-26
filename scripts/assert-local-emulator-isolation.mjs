/**
 * Checks local emulator binding and that every Functions secret is present
 * in functions/.secret.local. Prints key names only, never values.
 *
 * The Functions emulator calls Cloud Secret Manager for any declared secret
 * that is missing or empty in that file. This check must pass before startup.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const secretNames = ["GEMINI_API_KEY", "OPENAI_API_KEY"];
const serviceHosts = {
  auth: { host: "0.0.0.0", port: 9099 },
  firestore: { host: "0.0.0.0", port: 8080 },
  functions: { host: "0.0.0.0", port: 5001 },
};
const loopbackOnly = ["ui", "hub", "logging"];

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2)
    || (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function readSecretFile(path) {
  const values = new Map();
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    values.set(match[1], unquote(match[2]));
  }
  return values;
}

function assertEmulatorBindings() {
  const config = JSON.parse(readFileSync(resolve(root, "firebase.json"), "utf8"));
  const emulators = config.emulators ?? {};
  for (const [name, expected] of Object.entries(serviceHosts)) {
    const actual = emulators[name] ?? {};
    if (actual.host !== expected.host || actual.port !== expected.port) {
      fail(
        `firebase.json emulators.${name} must listen on ${expected.host}:${expected.port}.`,
      );
    }
  }
  for (const name of loopbackOnly) {
    const host = emulators[name]?.host;
    if (host && host !== "127.0.0.1" && host !== "localhost") {
      fail(`firebase.json emulators.${name}.host must stay on loopback.`);
    }
  }
}

function assertLocalSecrets() {
  const index = readFileSync(resolve(root, "functions/index.js"), "utf8");
  const declared = [...index.matchAll(/defineSecret\(\s*["']([A-Za-z0-9_]+)["']\s*\)/g)].map((match) => match[1]);
  const required = [...new Set(declared)];
  for (const name of secretNames) {
    if (!required.includes(name)) required.push(name);
  }
  const secretPath = resolve(root, "functions/.secret.local");
  const values = readSecretFile(secretPath);
  const missing = required.filter((name) => !values.get(name));
  if (!existsSync(secretPath) || missing.length > 0) {
    fail(
      [
        "Functions emulator isolation check failed.",
        "Create functions/.secret.local with a non-empty value for every declared secret:",
        missing.map((name) => `  ${name}`).join("\n"),
        "The emulator reads only that file. A missing value makes it call Cloud Secret Manager.",
        "Do not commit the file or copy its values into VITE_* variables.",
      ].join("\n"),
    );
    return;
  }
  console.log(`Local function secrets are present (${required.length} names, values hidden).`);
}

assertEmulatorBindings();
assertLocalSecrets();
if (process.exitCode) process.exit(process.exitCode);
console.log("Local emulator bindings are limited to Auth, Firestore, and Functions on 0.0.0.0. UI, hub, and logging stay on loopback.");
