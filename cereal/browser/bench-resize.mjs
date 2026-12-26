// Measures how smooth it is to drag a divider and to resize the window, with
// four full terminals that keep receiving at 921600 baud.
import { launch } from "./launch.mjs";

const app = await launch({ width: 1600, height: 900, built: true });

/** Counts frames while an action runs, and how often the terminal text lags its pane. */
async function record(page, action) {
  await page.evaluate(() => {
    const state = { gaps: [], stale: 0, last: performance.now(), on: true };
    window.record = state;
    const screens = [...document.querySelectorAll(".xterm")];
    requestAnimationFrame(function tick(now) {
      state.gaps.push(now - state.last);
      state.last = now;
      // Text wider than its pane is cut off, and a wide gap is wasted space.
      const lag = screens.some((x) => {
        const gap = x.parentElement.clientWidth - x.querySelector(".xterm-screen").clientWidth;
        return gap < 0 || gap > 40;
      });
      if (lag) state.stale++;
      if (state.on) requestAnimationFrame(tick);
    });
  });
  await action();
  const { gaps, stale } = await page.evaluate(() => {
    window.record.on = false;
    return window.record;
  });
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  return {
    "frames/s": Math.round((gaps.length / total) * 1000),
    "worst frame ms": Math.round(Math.max(...gaps.slice(2))),
    "% frames with stale text": Math.round((stale / gaps.length) * 100),
  };
}

try {
  const page = await app.context.newPage();
  await page.goto(app.url);
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.fake.add();
  });
  const panes = page.locator("section");
  for (let i = 0; i < 4; i++) {
    if (i > 0) await panes.nth((i - 1) >> 1).getByRole("button", { name: i % 2 ? "Split right" : "Split down" }).click();
    await panes.nth(i).getByRole("button", { name: /Choose (another )?port/ }).click();
    await panes.nth(i).getByText("Connected", { exact: true }).waitFor();
  }
  // Fill every scrollback, which makes re-wrapping as slow as it gets.
  await page.evaluate(() => void (window.stop = window.fake.stream(1_000_000, 512)));
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.stop();
    window.stop = window.fake.stream(92_160, 64);
  });
  await page.waitForTimeout(500);

  const divider = page.locator('[role=separator][aria-orientation="vertical"]').first();
  const box = await divider.boundingBox();
  const y = box.y + box.height / 4;
  const drag = await record(page, async () => {
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    for (let i = 0; i <= 120; i++) await page.mouse.move(box.x + Math.sin(i / 19) * 300, y);
    await page.mouse.up();
  });
  const resize = await record(page, async () => {
    for (let i = 0; i <= 40; i++) {
      await page.setViewportSize({ width: Math.round(1600 - Math.sin(i / 13) * 700), height: 900 });
    }
  });
  await page.evaluate(() => window.stop());
  console.table({ "drag a divider": drag, "resize the window": resize });
} finally {
  await app.close();
}
