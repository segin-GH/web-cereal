# ESP32 fast demo

This program prints about 750 log lines per second, so you can see how Cereal's plotter handles fast signals. It needs only an ESP32 board and a USB cable. The signals are made up. The timing is measured by the chip.

Start with the [plotter demo](../esp32-plotter-demo/README.md) if you have not used **Add values** yet.

## Put it on a board

You need [ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/get-started/). This replaces the program that is on the board now. Press **Disconnect** in Cereal first, then run in this folder:

```bash
idf.py set-target esp32          # or esp32s3, esp32c3, ...
idf.py -p /dev/ttyUSB0 flash     # use your board's port
```

Set the baud rate in Cereal to **921600**, not the usual 115200. At any other rate you see garbage. A few strange characters after a reset are normal, because the chip itself starts at 115200.

## What to plot

| Lines per second | Line | Try |
|---|---|---|
| 500 | `wave:0.482 noisy:0.731 smooth:0.455` | **New chart**, then click all three numbers |
| 100 | `motor: control target=1500 rpm, speed=1320 rpm` | **New chart**, then click both numbers |
| 100 | `beam: point x=0.588 mm, y=0.951 mm` | Click `y`, and set **X axis** to `x` |
| 50 | `timing: last pass took=276 us` | Click the number |

- **Wave:** hide `noisy` by clicking its name. `smooth` follows `wave` a little late, which is the price of filtering out noise.
- **Motor:** the target changes every 2 seconds. The speed overshoots, swings and settles. This is the picture you need to tune a real motor controller.
- **Beam:** the dots draw a figure of crossing loops, as on an oscilloscope in X and Y mode.
- **Timing:** nearly flat, at about 270 us on an ESP32. Most of that goes into printing one `wave` line. Add work to `print_wave` in `main.c` and flash again to see it rise.

Use **New chart** for each of these, to see them together. The charts then all show the 10 seconds of the wave. Remove the wave chart to see more of the motor.

Press **Pause** to study a moment, then drag across the chart to zoom in.

## Limits of fast data

- The chart keeps the newest 5000 samples: about 10 seconds of the wave, or 50 seconds of the motor.
- Cereal uses the time at which a line reaches the computer. Lines arrive in small groups, so when you zoom in to a few milliseconds, a fast signal has small steps that are not in the signal itself.
- At 921600 baud, about 92 KB fits through the cable each second. This program uses about a third of it. When a program prints more than fits, printing slows the program down.
