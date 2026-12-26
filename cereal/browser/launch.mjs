import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { build, createServer, preview } from "vite";

const BROWSERS = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/microsoft-edge",
  "/usr/bin/chromium",
  "/snap/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];

/**
 * Serves the app and opens it in an installed Chromium with simulated boards.
 * With built, it serves the production build, which is what benchmarks measure.
 */
export async function launch({ width = 1280, height = 760, built = false } = {}) {
  const executablePath = BROWSERS.find((path) => path && existsSync(path));
  if (!executablePath) throw new Error("No Chrome found. Set CHROME_PATH to its location.");

  // A snap can only write inside its own folder.
  const base = executablePath.startsWith("/snap/")
    ? join(homedir(), "snap/chromium/common")
    : tmpdir();
  mkdirSync(base, { recursive: true });
  const profile = mkdtempSync(join(base, "cereal-test-"));

  const server = await (built ? serveBuild : serveSource)(profile);
  const context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: true,
    chromiumSandbox: true,
    // Show page scrollbars as a real window does.
    ignoreDefaultArgs: ["--hide-scrollbars", ...(built ? ["--enable-unsafe-swiftshader"] : [])],
    // Benchmarks draw on the real graphics card, as a real window does.
    args: built ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist"] : [],
    viewport: { width, height },
  });
  // Tests must not depend on the boards plugged into this computer.
  await context.route("**/api/serial-devices", (route) => route.fulfill({ json: null }));
  await context.addInitScript({ path: fileURLToPath(new URL("fake-serial.js", import.meta.url)) });

  return {
    context,
    url: server.resolvedUrls.local[0],
    async close() {
      await context.close();
      await server.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

const root = fileURLToPath(new URL("..", import.meta.url));

async function serveSource(folder) {
  const server = await createServer({
    root,
    server: { port: 0, hmr: false, watch: null },
    cacheDir: join(folder, "vite"),
    logLevel: "error",
  });
  return server.listen();
}

async function serveBuild(folder) {
  const outDir = join(folder, "dist");
  await build({ root, build: { outDir }, logLevel: "error" });
  return preview({ root, build: { outDir }, preview: { port: 0 }, logLevel: "error" });
}
