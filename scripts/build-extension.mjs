// Usage: DASHBOARD_URL=https://ideas.example.gov pnpm extension:build
// Writes extension-dist/ (load unpacked or zip for the Chrome Web Store / managed policy).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";

const url = process.env.DASHBOARD_URL;
if (!url) throw new Error("Set DASHBOARD_URL, e.g. https://ideas.example.gov");
const origin = new URL(url).origin;
if (!origin.startsWith("https://") && !origin.startsWith("http://localhost")) throw new Error("DASHBOARD_URL must be https");

rmSync("extension-dist", { recursive: true, force: true });
mkdirSync("extension-dist");
cpSync("extension", "extension-dist", { recursive: true });
for (const f of ["manifest.json", "config.js"]) {
  const p = `extension-dist/${f}`;
  writeFileSync(p, readFileSync(p, "utf8").replaceAll("__DASHBOARD_ORIGIN__", origin));
}
try { execSync("cd extension-dist && zip -qr ../ideas-dashboard-extension.zip .", { stdio: "inherit" }); } catch {}
console.log(`Built extension for ${origin}: extension-dist/ and ideas-dashboard-extension.zip (${readdirSync("extension-dist").length} files)`);
