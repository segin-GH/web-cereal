// Measures how long common actions take, from the click to the finished screen.
// Usage: node browser/bench-actions.mjs [--dev]
import { launch } from "./launch.mjs";

const RUNS = 7;
const app = await launch({ width: 1600, height: 900, built: !process.argv.includes("--dev") });
const results = {};
const add = (name, ms) => (results[name] ??= []).push(ms);

/** Clicks a button and waits, frame by frame, until the page looks as expected. */
const act = (page, name, target, ready) =>
  page.evaluate(
    async ([target, ready]) => {
      const button = [...document.querySelectorAll(target[0])].filter(
        (e) => (e.ariaLabel ?? e.textContent).trim() === target[1],
      ).at(target[2] ?? 0);
      const done = new Function(`return ${ready}`);
      const start = performance.now();
      button.click();
      while (!done()) {
        if (performance.now() - start > 4000) throw new Error(`timed out: ${ready}`);
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      return performance.now() - start;
    },
    [target, ready],
  ).then((ms) => add(name, ms));

const text = (n) => `[...document.querySelectorAll(".xterm-rows")].at(${n})?.innerText.replace(/\\u00a0/g, " ")`;

try {
  for (let run = 0; run < RUNS; run++) {
    const page = await app.context.newPage();
    const start = performance.now();
    await page.goto(app.url, { waitUntil: "commit" });
    await page.getByRole("heading").waitFor();
    if (run > 0) add("open the app", performance.now() - start);
    await page.evaluate(() => {
      window.fake.add();
      window.fake.add();
    });

    await page.evaluate(() => {
      const values = [{ name: "y", pattern: "y:(-?[\\d.]+)", x: null }];
      localStorage.setItem("cereal.plot.12346.4097", JSON.stringify([values]));
    });
    await act(page, "connect", ["button", "Choose port"], `document.querySelector(".xterm-rows")`);
    // A long session: 1.5 MB of history that ends in a known line.
    await page.evaluate(() => {
      const line = "I (12345) imu: x:0.123 y:-0.456 z:0.789\r\n";
      window.fake.ports[0].say(line.repeat(36_000) + "THE END\r\n");
    });
    await page.waitForFunction(() => document.querySelector(".xterm-rows").innerText.includes("END"));
    await page.waitForTimeout(400);

    await act(page, "terminal to plotter", ["[role=tab]", "Plotter"], `document.querySelector("canvas") && document.body.innerText.includes("0.456")`);
    await act(page, "plotter to terminal", ["[role=tab]", "Terminal"], `${text(0)}?.includes("THE END")`);
    await act(page, "open settings", ["button", "Settings"], `document.querySelector("[role=switch]") && !document.getAnimations().some((a) => a.playState === "running")`);
    await act(page, "turn on timestamps", ["[role=switch]", "Timestamps"], `/\\] THE END/.test(${text(0)})`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    await act(page, "split", ["button", "Split right"], `document.querySelectorAll("section[aria-label]").length > 1`);

    // From a byte on the wire to the same byte on the screen.
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(60);
      add("received byte to screen", await page.evaluate(async (mark) => {
        const start = performance.now();
        window.fake.ports[0].say(mark);
        while (!document.querySelector(".xterm-rows").innerText.includes(mark)) await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return performance.now() - start;
      }, `<${i}>`));
    }
    await page.close();
  }
  const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  console.table(Object.fromEntries(
    Object.entries(results).map(([name, list]) => [name, { "typical ms": Math.round(middle(list)), "worst ms": Math.round(Math.max(...list)) }]),
  ));
} finally {
  await app.close();
}
