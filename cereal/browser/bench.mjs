// Measures the real app in Chromium with simulated boards that send without pause.
// Usage: node browser/bench.mjs [--seconds 5] [--only "4 terminals"]
import { launch } from "./launch.mjs";

const option = (name, usual) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : usual;
};
const seconds = Number(option("--seconds", 4));
const only = option("--only", "");
const MB = 1024 * 1024;
const FAST = 92_160; // 921600 baud, 10 bits per byte
const USUAL = 11_520; // 115200 baud

const CASES = [
  { name: "1 terminal, 115200", ports: 1, rate: USUAL },
  { name: "4 terminals, 115200", ports: 4, rate: USUAL },
  { name: "1 terminal, 921600", ports: 1, rate: FAST },
  { name: "terminal + plotter, 921600", ports: 1, rate: FAST, plotter: true },
  { name: "terminal + 4 charts, 921600", ports: 1, rate: FAST, plotter: true, charts: 4 },
  { name: "2 terminals, 921600", ports: 2, rate: FAST },
  { name: "4 terminals, 921600", ports: 4, rate: FAST },
  { name: "8 terminals, 921600", ports: 8, rate: FAST },
];

const app = await launch({ width: 1600, height: 900, built: true });
const browser = await app.context.browser().newBrowserCDPSession();

/** CPU seconds used so far by every browser process, which includes painting. */
async function cpuTime() {
  const { processInfo } = await browser.send("SystemInfo.getProcessInfo");
  return processInfo.reduce((sum, one) => sum + one.cpuTime, 0);
}

async function measure({ name, ports, rate, plotter, charts = 0 }) {
  const page = await app.context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(app.url);
  await page.evaluate((n) => {
    const number = "([-+]?\\d+(?:\\.\\d+)?)";
    const values = ["x", "y", "z"].map((name) => ({ name, pattern: `\\b${name}:${number}`, x: null }));
    localStorage.clear();
    if (n) localStorage.setItem("cereal.plot.12346.4097", JSON.stringify(Array(n).fill(values)));
  }, charts);
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) window.fake.add();
  }, ports);
  const sections = page.locator("section");
  const split = (n) =>
    sections.nth(n).getByRole("button", { name: n % 2 ? "Split down" : "Split right" }).click();
  for (let i = 0; i < ports; i++) {
    if (i > 0) await split((i - 1) >> 1);
    await sections.nth(i).getByRole("button", { name: /Choose (another )?port/ }).click();
    await sections.nth(i).getByText("Connected", { exact: true }).waitFor();
  }
  if (plotter) {
    await split(0);
    await sections.nth(1).getByRole("button", { name: "Plotter" }).click();
    if (!charts) await sections.nth(1).getByRole("button", { name: "Plot automatically" }).click();
  }

  const cdp = await app.context.newCDPSession(page);
  await cdp.send("Performance.enable");
  const metrics = async () =>
    Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const memory = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    return (heap.usedSize + (heap.backingStorageSize ?? 0)) / MB;
  };
  const stream = (bytesPerSecond) =>
    page.evaluate((r) => void (window.stop = window.fake.stream(r, 64)), bytesPerSecond);
  const stop = () => page.evaluate(() => window.stop());

  const idle = await memory();
  await stream(rate);
  await page.waitForTimeout(800);
  const cpuBefore = await cpuTime();
  const first = await metrics();
  const frames = await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const start = performance.now();
        const gaps = [];
        let last = start;
        requestAnimationFrame(function tick(now) {
          gaps.push(now - last);
          last = now;
          if (now - start < ms) requestAnimationFrame(tick);
          else resolve({ fps: (gaps.length / (now - start)) * 1000, worst: Math.max(...gaps.slice(1)) });
        });
      }),
    seconds * 1000,
  );
  const second = await metrics();
  const cpu = (await cpuTime()) - cpuBefore;
  await stop();

  // Fill every log to its limit, which is as large as this session can get.
  await stream(4 * MB);
  await page.waitForTimeout(1600);
  await stop();
  await page.waitForTimeout(700);
  const full = await memory();
  await page.close();

  return {
    case: name,
    "page CPU %": Math.round(
      ((second.TaskDuration - first.TaskDuration) / (second.Timestamp - first.Timestamp)) * 100,
    ),
    "whole browser CPU %": Math.round((cpu / (second.Timestamp - first.Timestamp)) * 100),
    "frames/s": Math.round(frames.fps),
    "worst frame ms": Math.round(frames.worst),
    "MB idle": Math.round(idle),
    "MB full": Math.round(full),
    "MB per port": +((full - idle) / ports).toFixed(1),
  };
}

try {
  const rows = [];
  for (const one of CASES.filter((c) => c.name.includes(only))) rows.push(await measure(one));
  console.table(rows);
} finally {
  await app.close();
}
