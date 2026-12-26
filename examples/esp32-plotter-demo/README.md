# ESP32 plotter demo

This program prints four kinds of log lines, so you can learn Cereal's plotter one step at a time. It needs only an ESP32 board and a USB cable. The temperature, diode and signal values are made up. The heap values are real.

## Put it on a board

You need [ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/get-started/) 4.4 or newer. This replaces the program that is on the board now.

Press **Disconnect** in Cereal first, because only one program can use the port. Then, in this folder:

```bash
idf.py set-target esp32          # or esp32s3, esp32c3, ...
idf.py -p /dev/ttyUSB0 flash     # use your board's port
```

Connect to the board in Cereal at 115200 baud. The terminal shows:

```text
temp:24.11 humidity:53.11
I (312) diode: sweep v=0.40 V, i=0.0030 mA
I (312) app: before work heap: 8bit=301508 bytes, 32bit=368324 bytes, exec=170112 bytes
I (322) app: after work heap: 8bit=285120 bytes, 32bit=351936 bytes, exec=153728 bytes
W (322) radio: signal is -67 dBm, still connected
```

Your heap numbers will differ.

## Lesson 1: plot without choosing anything

Open the **Plotter** tab. `temp` and `humidity` are drawn already, because their line holds only `name:value` pairs. This works until you add values yourself, and again after you remove them all.

- Point at the chart to read the values at that moment.
- Drag across it to zoom in. Double-click to go back.
- Click a name to hide its line. The other line then gets the full height.

## Lesson 2: pick numbers from a sentence

The heap lines hold other words too, so Cereal needs to know which numbers you want.

1. Press **Add values**.
2. Click the recent line that starts with `app: before work heap`, or paste one from the terminal.
3. Click the number after `8bit=`. Its name is filled in.
4. Keep **This message** and press **Add**.

The free memory falls in steps for 20 seconds, then jumps back up. The program leaks 2 KB each second and then frees it all. A real leak looks the same, but without the jump.

## Lesson 3: this message, or any line

The program prints the heap before and after it does some work. The **Match** choice decides which of them you follow:

| Match | Follows |
|---|---|
| **This message** | Only `before work heap: ...` |
| **Any line with 8bit=** | Both the `before` and the `after` lines |

Remove `8bit` with its ×, add it again with **Any line with 8bit=**, and the line becomes a zigzag. Each drop is the 16 KB that the work uses.

To compare the two moments instead, add `8bit` from the `before` line and from the `after` line, both with **This message**. Name them `before` and `after`.

## Lesson 4: X and Y

Sometimes time does not matter, and you want to see how one value depends on another. Here, the current through a diode depends on its voltage.

1. Press **Add values** and choose the line that starts with `diode: sweep`.
2. Click the number after `i=`.
3. Set **X axis** to `v`.
4. Press **Replace**. A chart has one X axis, so this cannot join the values over time.

The dots form a curve that is flat at first and then rises steeply. Both numbers must be in the same log line.

## Lesson 5: a number without a label

Choose the `radio: signal is -67 dBm` line. Nothing like `rssi=` stands before the number, so Cereal suggests the word before it, `is`. Type a better name, such as `rssi`. Only **This message** is possible here.

## Print your own values

| You print | What to do in Cereal |
|---|---|
| `printf("speed:%d current:%.2f\n", ...)` | Nothing, it is plotted by itself |
| `ESP_LOGI(TAG, "motor speed=%d rpm", ...)` | Add it once, then it is remembered for that kind of board |

Give each value a label with `=` or `:`, and end each line with a line break. `ESP_LOGI` adds the line break itself. Values that you want to plot against each other belong in one line.

Next, try the [fast demo](../esp32-fast-demo/README.md), with hundreds of values per second.
