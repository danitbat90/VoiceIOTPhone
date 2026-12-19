import { cp, mkdir, rm, writeFile } from "node:fs/promises";

if (process.versions.node.split(".")[0] !== "22") throw new Error("Use Node 22 for hosting builds.");
const output = new URL("../firebase-hosting/", import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const [app, base] of [["guest-web", "g"], ["manager-console", "manager"]]) {
  await cp(new URL(`../apps/${app}/dist/`, import.meta.url), new URL(base, output), { recursive: true });
}
await writeFile(new URL("index.html", output), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GAIA · Restaurant operations</title>
<style>
  body { color: #392b20; background: #faf6ed; margin: 0; font: 1.125rem/1.5 system-ui, sans-serif; }
  main { max-width: 27rem; padding: 12vh 1.5rem; margin: auto; }
  h1 { font: 3rem Georgia, serif; letter-spacing: .08em; margin-block-end: 0; }
  a { display: inline-block; background: #73502c; color: #fffdf8; padding: .85rem 1.25rem; border-radius: .75rem; text-decoration: none; }
  a:hover { background: #52361d; }
  a:focus-visible { outline: 3px solid #392b20; outline-offset: 4px; }
</style>
<main>
  <h1>GAIA</h1>
  <p>Dining here? Scan the code at your table to join.</p>
  <a href="/manager/">Staff sign in</a>
</main>
</html>
`);
