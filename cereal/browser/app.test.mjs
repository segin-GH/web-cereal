import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { launch } from "./launch.mjs";

const SHOTS = process.env.SCREENSHOTS;
let app;
let page;
let problems;

before(async () => {
  app = await launch();
});
after(() => app?.close());

beforeEach(async () => {
  await page?.close();
  page = await app.context.newPage();
  page.setDefaultTimeout(5000);
  problems = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.push(m.text()));
  page.on("pageerror", (error) => problems.push(String(error)));
  await page.goto(app.url);
  // The tests share a browser, which remembers the settings and charts of the last one.
  await page.evaluate(() => localStorage.clear());
});

const pane = (n) => page.locator("section").nth(n);
const button = (n, name) => pane(n).getByRole("button", { name, exact: true });
const say = (port, text) => page.evaluate(([p, t]) => window.fake.ports[p].say(t), [port, text]);
const sent = (port) => page.evaluate((p) => window.fake.ports[p].sent, port);
const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function screen(n) {
  return (await pane(n).locator(".xterm-rows").innerText()).replace(/\u00a0/g, " ");
}
async function until(check, message) {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await page.waitForTimeout(50);
  }
  assert.fail(message);
}
/** Flips a switch in the Display menu of a pane. */
async function display(n, name) {
  await button(n, "Settings").click();
  await page.getByRole("switch", { name }).click();
  await page.keyboard.press("Escape");
}
const shows = (n, text) => until(async () => (await screen(n)).includes(text), `pane ${n} lacks "${text}"`);

async function open(n, port) {
  await page.evaluate((p) => {
    while (window.fake.ports.length <= p) window.fake.add();
    window.fake.pick(p);
  }, port);
  await pane(n).getByRole("button", { name: /Choose (another )?port/ }).click();
  await pane(n).getByText("Connected", { exact: true }).waitFor();
}

test("one terminal: receive, send, type and change the view", async () => {
  await open(0, 0);
  await say(0, "ESP-ROM:esp32s3\r\nI (312) cpu: start\r\nE (418) sd: none\r\n");
  await shows(0, "sd: none");
  const command = pane(0).getByRole("textbox", { name: "Command" });
  await command.fill("version");
  await button(0, "Send").click();
  await shows(0, "> version");
  await shows(0, "cereal-sensor v0.3.1");
  await command.press("ArrowUp");
  assert.equal(await command.inputValue(), "version");

  await pane(0).locator(".xterm").click();
  await page.keyboard.type("ls");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+c");
  await until(async () => (await sent(0)).length === 5, "typed keys were not sent");
  assert.deepEqual(await sent(0), ["version\r\n", "l", "s", "\r\n", "\x03"]);

  // The terminal answers a device query once, and never again on a redraw.
  await say(0, "\x1b[c");
  await until(async () => (await sent(0)).length === 6, "the query got no answer");
  await display(0, "Timestamps");
  await until(async () => /\[\d\d:\d\d:\d\d\.\d{3}\] ESP-ROM/.test(await screen(0)), "no timestamps");
  assert.equal((await sent(0)).length, 6);
  await display(0, "Timestamps");

  await button(0, "Settings").click();
  await page.waitForTimeout(200);
  await shot("settings");
  await page.keyboard.press("Escape");
  await button(0, "Pause").click();
  await say(0, "while paused\r\n");
  await page.waitForTimeout(150);
  assert.ok(!(await screen(0)).includes("while paused"));
  await button(0, "Resume").click();
  await shows(0, "while paused");
  assert.deepEqual(problems, []);
});

test("port settings, reset, unplugging, saving and closing", async () => {
  await open(0, 0);
  await pane(0).getByLabel("Baud rate").click();
  await page.getByRole("option", { name: "9600", exact: true }).click();
  assert.equal(await pane(0).getByLabel("Baud rate").innerText(), "9600");
  await until(() => page.evaluate(() => window.fake.ports[0].opens.at(-1).baudRate === 9600), "not reopened");
  await pane(0).getByText("Connected", { exact: true }).waitFor();
  const signals = () => page.evaluate(() => window.fake.ports[0].signals.length);
  await until(async () => (await signals()) === 2, "connecting did not restart the board once");
  await button(0, "Reset board").click();
  await until(async () => (await signals()) === 4, "no reset");
  await page.evaluate(() => window.fake.ports[0].unplug());
  await pane(0).getByText("reconnects by itself").waitFor();
  await page.evaluate(() => window.fake.replug(0));
  await pane(0).getByText("Connected", { exact: true }).waitFor();
  await say(0, "back again\r\n");
  await shows(0, "back again");
  await button(0, "Settings").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save log" }).click(),
  ]);
  await page.keyboard.press("Escape");
  assert.match(download.suggestedFilename(), /^cereal-\d{4}-\d\d-\d\dT[\d-]+\.log$/);
  assert.equal(await signals(), 0, "an automatic reconnect restarted the board");

  // The row stays in place while its last button changes.
  const places = () => pane(0).getByRole("button", { name: /^(Pause|Settings|Connect|Disconnect)$/ })
    .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().x)));
  const before = await places();
  assert.equal(before.length, 3);
  await display(0, "Restart on connect");
  await button(0, "Disconnect").click();
  await pane(0).getByText("Disconnected").waitFor();
  assert.deepEqual(await places(), before, "the buttons moved");
  await shot("disconnected");
  await shows(0, "back again");
  await button(0, "Connect").click();
  await pane(0).getByText("Connected", { exact: true }).waitFor();
  await page.waitForTimeout(200);
  assert.equal(await signals(), 0, "it restarted the board although that is off");
  await button(0, "Close pane and port").click();
  await page.getByText("No board connected").waitFor();
  assert.deepEqual(problems, []);
});

test("two ports side by side, and a plotter next to its terminal", async () => {
  await open(0, 0);
  await say(0, "from A\r\n");
  await shows(0, "from A");
  await page.evaluate(() => (document.querySelector(".xterm").dataset.kept = "yes"));
  await button(0, "Split right").click();
  await shot("chooser");
  await open(1, 1);
  await say(1, "from B\r\n");
  await shows(1, "from B");
  assert.ok(!(await screen(0)).includes("from B"));
  assert.equal(await page.locator("[data-kept]").count(), 1, "splitting rebuilt the terminal");

  await button(0, "Split down").click();
  await pane(2).getByRole("button", { name: "Plotter" }).first().click();
  await button(2, "New chart").click();
  await page.getByRole("textbox", { name: "Paste a log line" }).fill("imu: x:0.1 y:0.2 z:0.3");
  for (const name of ["x 0.1", "y 0.2", "z 0.3"]) await page.getByRole("dialog").getByRole("button", { name }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add chart" }).click();
  const stop = await page.evaluateHandle(() => window.fake.stream(20_000, 64));
  await pane(2).getByText("Latest").waitFor();
  await page.waitForTimeout(1500);
  await shot("split");
  assert.equal(await page.getByRole("textbox", { name: "Command" }).count(), 2, "one command box per port");
  await stop.evaluate((end) => end());

  // The slim scrollbar still scrolls when dragged by its clear edge.
  const slider = pane(1).locator(".scrollbar.vertical > .slider");
  await pane(1).locator(".xterm").hover();
  const bar = await slider.boundingBox();
  const before = await screen(1);
  await page.mouse.move(bar.x + 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + 2, bar.y - 150, { steps: 3 });
  await until(async () => (await screen(1)) !== before, "dragging the scrollbar did nothing");
  await shot("scrollbar");
  await page.mouse.up();
  assert.deepEqual(await pane(2).locator("li span:nth-child(2)").allInnerTexts(), ["x", "y", "z"]);
  await pane(2).locator(".u-over").hover();
  await pane(2).getByText(/^\d\d:\d\d:\d\d\.\d{3}$/).waitFor();

  // The terminal and the plotter share port 0, so closing one keeps it open.
  await button(0, "Close pane").click();
  assert.ok(await page.evaluate(() => window.fake.ports[0].readable !== null));
  await button(1, "Close pane and port").click();
  await until(() => page.evaluate(() => window.fake.ports[0].readable === null), "port left open");
  await shows(0, "imu");
  assert.deepEqual(problems, []);
});

test("values picked from a pasted line are plotted and remembered", async () => {
  const heap = (n) => `I (${n}) app: before q32 init heap: 8bit=${305_132 - n} bytes, 32bit=${382_128 - n} bytes, exec=204620 bytes\r\n`;
  const legend = () => pane(0).getByRole("list", { name: "Values" }).first().locator("li").allInnerTexts()
    .then((all) => all.map((one) => one.replace(/\s+/g, " ").trim()));
  const legendIs = (expected) =>
    until(async () => (await legend()).join() === expected.join(), `the legend is not ${expected}`);
  const add = (name = "Add values") => button(0, name).click();
  const line = page.getByRole("textbox", { name: "Paste a log line" });
  const picker = page.getByRole("dialog");

  await open(0, 0);
  await say(0, `I (1) boot: ready\r\n${heap(0)}`);
  await pane(0).getByRole("tab", { name: "Plotter" }).click();
  await pane(0).getByText("Nothing is plotted yet").waitFor();
  assert.equal(await pane(0).locator("canvas").count(), 0);
  await shot("plot-empty");

  await add("New chart");
  await picker.getByRole("button", { name: /before q32/ }).waitFor();
  await shot("picker-recent");
  await line.fill(`[09:05:07.042] ${heap(5).trim()}`);
  await picker.getByRole("button", { name: "8bit 305127" }).click();
  await picker.getByRole("button", { name: "exec 204620" }).click();
  await picker.getByText("1 match so far, latest 305132").waitFor();
  await picker.getByRole("textbox", { name: "Name of exec" }).fill("executable");
  await shot("picker");
  await picker.getByRole("button", { name: "Add chart" }).click();
  await legendIs(["8bit 305132", "executable 204620"]);
  for (let n = 1; n < 30; n++) {
    await say(0, heap(n * n * 20));
    await page.waitForTimeout(30);
  }
  await legendIs(["8bit 288312", "executable 204620"]);
  await shot("plot-heap");

  // Dragging zooms in, and new values do not move the view.
  const box = await pane(0).locator(".u-over").boundingBox();
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + 100, { steps: 4 });
  await page.mouse.up();
  await button(0, "Reset zoom").waitFor();
  await say(0, heap(0));
  await page.waitForTimeout(200);
  await shot("plot-zoom");
  await button(0, "Reset zoom").click();
  await until(async () => (await button(0, "Reset zoom").count()) === 0, "the zoom stayed");

  await button(0, "Show executable").click();
  assert.equal(await button(0, "Show executable").getAttribute("aria-pressed"), "false");
  await shot("plot-hidden");
  await button(0, "Remove executable").click();
  await legendIs(["8bit 305132"]);

  // The other view and a new visit bring the same values back.
  await pane(0).getByRole("tab", { name: "Terminal" }).click();
  await pane(0).getByRole("tab", { name: "Plotter" }).click();
  await legendIs(["8bit 305132"]);
  await page.reload();
  await open(0, 0);
  await pane(0).getByRole("tab", { name: "Plotter" }).click();
  await pane(0).getByText("No values yet").waitFor();
  await say(0, heap(2));
  await legendIs(["8bit 305130"]);
  await shot("plot-one");

  // A value for the x axis cannot share a chart with the time.
  await add();
  await line.fill("sweep v=1.5 i=20");
  await picker.getByRole("button", { name: "i 20" }).click();
  await picker.getByRole("combobox", { name: "X axis" }).click();
  await page.getByRole("option", { name: "v (1.5)" }).click();
  await picker.getByText("Any line with v= and i=").or(picker.getByText("Any line with i= and v=")).click();
  await picker.getByText("No matches yet").waitFor();
  await shot("picker-xy");
  await picker.getByText("gets its own chart").waitFor();
  await picker.getByRole("button", { name: "Add chart" }).click();
  for (let n = 0; n < 40; n++) await say(0, `sweep v=${((n * 7) % 40) / 10} i=${((n * 7) % 40) ** 2}\r\n`);
  await pane(0).getByRole("region", { name: "Chart 2" }).getByText("1089").waitFor();
  await legendIs(["8bit 305130"]);
  await shot("plot-xy");
  assert.deepEqual(problems, []);
});

test("charts of one port share their times, and come and go", async () => {
  const chart = (n) => pane(0).getByRole("region", { name: `Chart ${n}`, exact: true });
  const count = async () => pane(0).getByRole("region", { name: /^Chart \d$/ }).count();
  const picker = page.getByRole("dialog");
  const line = page.getByRole("textbox", { name: "Paste a log line" });
  const add = async (name, text, value) => {
    await name.click();
    await line.fill(text);
    await picker.getByRole("button", { name: value }).click();
    await picker.getByRole("button", { name: /^Add/ }).click();
  };
  const time = (n) => chart(n).getByText(/^\d\d:\d\d:\d\d\.\d{3}$/);
  let n = 0;
  const talk = async (times) => {
    for (let i = 0; i < times; i++, n++) {
      await say(0, `temp:${24 + Math.sin(n / 5)}\r\nheap: free=${300_000 - n * 900} bytes\r\n`);
      if (n % 2) await say(0, `motor: at speed=${(n % 20) * 70} rpm\r\n`);
      await page.waitForTimeout(15);
    }
  };

  await open(0, 0);
  await pane(0).getByRole("tab", { name: "Plotter" }).click();
  await talk(10);
  assert.equal(await count(), 0, "it plotted without being asked to");
  await add(button(0, "New chart"), "temp:24", "temp 24");
  await chart(1).getByText("temp").waitFor();

  // The picker opens in the same place from every button, and stays there as it grows.
  const place = async (name) => {
    await name.click();
    const { x, y, width } = await picker.boundingBox();
    await line.fill("heap: free=1 bytes");
    await picker.getByRole("button", { name: "free 1" }).click();
    await picker.getByRole("button", { name: /^Add/ }).waitFor();
    const grown = await picker.boundingBox();
    assert.deepEqual([grown.x, grown.y, grown.width], [x, y, width], "the picker moved");
    await shot(`picker-modal-${page.viewportSize().width}`);
    await picker.getByRole("button", { name: "Close" }).click();
    await until(async () => (await picker.count()) === 0, "the picker stayed open");
    return [x, y, width];
  };
  const placed = await place(button(0, "New chart"));
  await page.setViewportSize({ width: 400, height: 500 });
  await place(button(0, "New chart"));
  const small = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(small <= 400, "the page scrolls sideways");
  await page.setViewportSize({ width: 1280, height: 760 });

  await add(button(0, "New chart"), "heap: free=1 bytes", "free 1");
  await chart(2).getByText("free").waitFor();
  assert.deepEqual(await place(chart(2).getByRole("button", { name: "Add values" })), placed);
  await chart(1).getByText("temp").waitFor();
  await add(button(0, "New chart"), "motor: at speed=1 rpm", "speed 1");
  await chart(3).getByText("speed").waitFor();
  await talk(40);
  await page.waitForTimeout(200);
  await shot("charts");

  // A name can be typed in place. It must not restart the chart, and an empty one is fine.
  const names = () => pane(0).getByRole("textbox", { name: "Chart name" });
  await pane(0).locator("canvas").nth(1).evaluate((canvas) => (canvas.dataset.kept = "yes"));
  await names().nth(1).fill("Free heap");
  await names().nth(1).press("Enter");
  await pane(0).getByRole("region", { name: "Free heap" }).waitFor();
  assert.equal(await pane(0).locator("canvas[data-kept]").count(), 1, "renaming rebuilt the chart");
  await shot("chart-names");
  await names().nth(1).fill("");
  await chart(2).waitFor();

  const areas = async () => {
    const boxes = [];
    for (const i of [1, 2, 3]) boxes.push(await chart(i).locator(".u-over").boundingBox());
    return boxes;
  };
  const [first, ...others] = await areas();
  for (const box of others) {
    assert.ok(Math.abs(box.x - first.x) < 1 && Math.abs(box.width - first.width) < 1, "the time axes are not aligned");
  }

  // Pointing at one chart shows the same time in each.
  await page.mouse.move(first.x + first.width / 2, first.y + 20);
  await time(3).waitFor();
  const cursorsAgree = async () => {
    const lines = await pane(0).locator(".u-cursor-x").evaluateAll((all) => all.map((e) => e.getBoundingClientRect().x));
    assert.ok(Math.max(...lines) - Math.min(...lines) < 1.5, `the cursors differ: ${lines}`);
  };
  await cursorsAgree();
  await shot("charts-point");

  // Zooming in one chart zooms all, also when another one resets it.
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2 + 150, first.y + 20, { steps: 4 });
  await page.mouse.up();
  await until(async () => (await button(0, "Reset zoom").count()) === 3, "not every chart zoomed");
  await page.waitForTimeout(100);
  await cursorsAgree();
  await shot("charts-zoom");
  await page.mouse.move(5, 300);
  await until(async () => (await time(1).count()) + (await time(3).count()) === 0, "the time stayed");
  await chart(3).getByRole("button", { name: "Reset zoom" }).click();
  await until(async () => (await button(0, "Reset zoom").count()) === 0, "a chart stayed zoomed");

  await names().nth(0).fill("Climate");
  await page.reload();
  await open(0, 0);
  await pane(0).getByRole("tab", { name: "Plotter" }).click();
  await until(async () => (await names().count()) === 3, "the charts are gone");
  assert.equal(await names().nth(0).inputValue(), "Climate");
  await names().nth(0).fill("");
  assert.equal(await count(), 3);
  await talk(5);
  await chart(3).getByText("speed").waitFor();

  await chart(3).getByRole("button", { name: "Remove speed" }).click();
  await until(async () => (await count()) === 2, "an empty chart stayed");
  await button(0, "New chart").click();
  await line.fill("heap: free=1 bytes");
  await picker.getByRole("button", { name: "free 1" }).click();
  await picker.getByRole("textbox", { name: "Chart name" }).fill(" Memory ");
  await shot("picker-name");
  await picker.getByRole("button", { name: "Add chart" }).click();
  await pane(0).getByRole("region", { name: "Memory" }).getByRole("button", { name: "Remove chart" }).click();
  await until(async () => (await names().count()) === 2, "the named chart stayed");
  for (let i = 3; i <= 6; i++) {
    await add(button(0, "New chart"), "heap: free=1 bytes", "free 1");
    await until(async () => (await count()) === i, `no chart ${i}`);
  }
  await shot("charts-six");
  await button(0, "New chart").click();
  await line.fill("heap: free=1 bytes");
  await picker.getByRole("button", { name: "free 1" }).click();
  await picker.getByText("no room for another chart").waitFor();
  assert.ok(await picker.getByRole("button", { name: "Add chart" }).isDisabled());
  await page.keyboard.press("Escape");
  while ((await count()) > 0) {
    const before = await count();
    await chart(1).getByRole("button", { name: "Remove chart" }).click();
    await until(async () => (await count()) === before - 1, "the chart stayed");
  }
  await pane(0).getByText("Nothing is plotted yet").waitFor();
  assert.deepEqual(problems, []);
});

test("dividers resize by mouse and keyboard", async () => {
  await button(0, "Split right").click();
  const divider = page.getByRole("separator");
  const width = async () => (await pane(0).boundingBox()).width;
  const start = await width();
  const box = await divider.boundingBox();
  await page.mouse.move(box.x + 4, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 196, box.y + 200, { steps: 4 });
  await page.mouse.up();
  assert.ok(Math.abs(start - 200 - (await width())) < 4);
  await page.mouse.move(box.x - 196, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(0, box.y + 200, { steps: 4 });
  await page.mouse.up();
  assert.ok(Math.abs((await width()) - 360) < 3, "a pane went below its smallest size");
  await divider.dblclick();
  await divider.focus();
  await divider.press("ArrowRight");
  assert.ok((await width()) > start);
  await divider.dblclick();
  assert.ok(Math.abs((await width()) - start) < 4);
  assert.deepEqual(problems, []);
});

test("four panes stay usable at every window size", async () => {
  await open(0, 0);
  await button(0, "Split right").click();
  await open(1, 1);
  await button(0, "Split down").click();
  await open(2, 2);
  await button(1, "Split down").click();
  await open(3, 3);
  const stop = await page.evaluateHandle(() => window.fake.stream(20_000, 64));
  await page.waitForTimeout(300);

  /** Controls that stick out of their pane or cover each other, by name. */
  const broken = () => page.evaluate(() => {
    const found = [];
    if (document.documentElement.scrollWidth > innerWidth) found.push("page scrolls sideways");
    for (const pane of document.querySelectorAll("section[aria-label=Pane]")) {
      const outer = pane.getBoundingClientRect();
      const controls = [...pane.querySelectorAll("button, input:not([aria-hidden]), [role=combobox]")]
        .map((e) => ({ name: e.ariaLabel ?? e.textContent, box: e.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 2);
      for (const { name, box } of controls) {
        if (box.left < outer.left || box.right > outer.right || box.bottom > outer.bottom) found.push(`${name} sticks out`);
      }
      controls.forEach((a, i) => controls.slice(i + 1).forEach((b) => {
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 1 && down > 1) found.push(`${a.name} covers ${b.name}`);
      }));
      const screen = pane.querySelector(".xterm-screen");
      const room = screen.closest(".xterm").parentElement;
      if (screen.clientHeight < 60) found.push("terminal too short");
      if (screen.clientWidth > room.clientWidth) found.push("terminal text cut off");
    }
    return found;
  });
  for (const [width, height] of [[1920, 1080], [1280, 760], [1024, 600], [800, 600], [740, 500], [600, 900], [390, 700]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    assert.deepEqual(await broken(), [], `at ${width} by ${height}`);
    await shot(`size-${width}`);
  }
  // Every scrollbar looks the same, and a terminal's stays visible while idle.
  await page.setViewportSize({ width: 740, height: 500 });
  await stop.evaluate((end) => end());
  await page.mouse.move(400, 15);
  await page.waitForTimeout(1500);
  const looks = await page.evaluate(() => {
    const look = (style) => [style.width, style.borderLeftWidth, style.borderRadius].join(" ");
    const main = document.querySelector("main > div");
    return {
      page: look(getComputedStyle(main, "::-webkit-scrollbar-thumb")),
      track: main.offsetWidth - main.clientWidth,
      terminals: [...document.querySelectorAll(".xterm .scrollbar.vertical")].map((bar) => ({
        look: look(getComputedStyle(bar.querySelector(".slider"))),
        opacity: getComputedStyle(bar).opacity,
      })),
    };
  });
  await shot("scrollbars");
  assert.equal(looks.track, 14);
  assert.equal(looks.terminals.length, 4);
  for (const { look, opacity } of looks.terminals) {
    assert.equal(look.split(" ").slice(1).join(" "), looks.page.split(" ").slice(1).join(" "));
    assert.equal(opacity, "1");
  }

  // Stacked panes are taller than the window, so the last one is reached by scrolling.
  await button(3, "Pause").click();
  await page.setViewportSize({ width: 1280, height: 760 });
  assert.ok((await pane(1).boundingBox()).x > 600, "panes did not go back side by side");
  assert.deepEqual(problems, []);
});

test("closing a pane gives its memory back", async () => {
  const cdp = await app.context.newCDPSession(page);
  const memory = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    return (heap.usedSize + (heap.backingStorageSize ?? 0)) / 1024 / 1024;
  };
  await open(0, 0);
  await button(0, "Split right").click();
  const round = async () => {
    await open(1, 1);
    await page.evaluate(() => window.fake.ports[1].say("x".repeat(78).concat("\r\n").repeat(40_000)));
    await page.waitForTimeout(400);
    const full = await memory();
    await button(1, "Close pane and port").click();
    await button(0, "Split right").click();
    await page.waitForTimeout(200);
    return { full, after: await memory() };
  };
  const first = await round();
  assert.ok(first.full - first.after > 3, `only ${first.full - first.after} MB came back`);
  let last;
  for (let i = 0; i < 4; i++) last = await round();
  assert.ok(last.after - first.after < 3, `grew by ${last.after - first.after} MB over four rounds`);
});

test("start screen lists boards by name, live, and connects in one click", async () => {
  let devices = [];
  const board = (name, vendorId, productId, product, more) => ({ name, vendorId, productId, product, usedBy: null, allowed: true, ...more });
  await page.route("**/api/serial-devices", (route) => route.fulfill({ json: devices }));
  await page.reload();
  await page.getByText("Plug one in and it appears here.").waitFor();
  devices = [
    board("ttyACM0", 0x1a86, 0x55d4, "USB Single Serial"),
    board("ttyUSB0", 0x10c4, 0xea60, "CP2102 USB to UART Bridge Controller", { usedBy: "picocom" }),
  ];
  await page.getByText("ttyACM0").waitFor();
  await page.getByText("In use by picocom.").waitFor();
  await shot("boards");
  await page.evaluate(() => window.fake.add(0x1a86, 0x55d4));
  await button(0, "Connect ttyACM0").click();
  await pane(0).getByText("Connected", { exact: true }).waitFor();
  await pane(0).getByRole("button", { name: "ttyACM0 CH340" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.fake.filters), [{ usbVendorId: 0x1a86, usbProductId: 0x55d4 }]);
  await button(0, "Split right").click();
  await pane(1).getByRole("button", { name: "Plotter" }).waitFor();
  await pane(1).getByRole("button", { name: "Connect ttyUSB0" }).waitFor();
  // The terminal is on screen already, so only the plotter is left to open.
  assert.ok(await button(1, "Terminal").isDisabled());
  assert.ok(await button(1, "Plotter").isEnabled());
  await shot("boards-split");
  await button(1, "Plotter").click();
  const tab = (n, name) => pane(n).getByRole("tab", { name });
  const off = async (n, name) => (await tab(n, name).getAttribute("aria-disabled")) === "true";
  assert.deepEqual([await off(0, "Plotter"), await off(1, "Terminal")], [true, true]);
  await shot("tabs-taken");
  await button(1, "Close pane").click();
  assert.equal(await off(0, "Plotter"), false);
  assert.deepEqual(problems, []);
});

test("every control names itself in the same kind of tooltip", async () => {
  await open(0, 0);
  const tip = page.locator("[data-slot=tooltip-content]");
  const away = async () => {
    await page.mouse.move(500, 450);
    await until(async () => (await tip.count()) === 0, "the tooltip stayed");
  };
  async function hint(target, text, side) {
    const box = await target.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await until(async () => (await tip.allInnerTexts()).join() === text, `no tooltip "${text}"`);
    if (side) {
      const { y } = await tip.boundingBox();
      assert.equal(y > box.y ? "below" : "above", side, text);
    }
    await away();
  }

  assert.equal(await button(0, "Clear").isDisabled(), true);
  for (const name of ["Split right", "Split down", "Close pane and port", "Pause", "Clear", "Reset board", "Settings"]) {
    await hint(button(0, name), name, "below");
  }
  await hint(pane(0).getByRole("combobox", { name: "Baud rate" }), "Baud rate", "below");
  await hint(pane(0).getByRole("combobox", { name: "Line ending" }), "Line ending", "above");
  await hint(pane(0).getByText(/^RX/), "Received", "below");
  await hint(pane(0).getByText(/^TX/), "Sent", "below");
  await hint(page.getByRole("button", { name: "USB serial" }), "USB serial");
  await button(0, "Reset board").hover();
  await tip.waitFor();
  await shot("tooltip");
  await away();

  // No tooltip repeats a name that is in view, but an icon alone gets one.
  await button(0, "Disconnect").hover();
  await page.waitForTimeout(700);
  assert.equal(await tip.count(), 0);
  await button(0, "Split right").click();
  await page.setViewportSize({ width: 800, height: 760 });
  // The panes take their new size a moment later, which leaves only an icon.
  await until(async () => (await button(0, "Disconnect").boundingBox()).width < 50, "the button kept its text");
  await hint(button(0, "Disconnect"), "Disconnect", "below");
  await hint(button(0, "Send"), "Send", "above");
  await hint(page.getByRole("separator"), "Drag to resize, double-click for equal sizes");

  // A disabled icon does nothing when clicked.
  await button(0, "Clear").click({ force: true });
  assert.equal(await page.locator("[title]").count(), 0);
  assert.deepEqual(problems, []);
});
