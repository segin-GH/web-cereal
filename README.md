
# Web Cereal

![Web Cereal Logo](https://github.com/segin-GH/web-cereal/assets/98380527/b0314f50-1c09-4c0d-90fc-e6041abff6bd)

Web Cereal provides a fast and lightweight solution for managing your serial data over the web. Discover more on our [official website](https://web-cereal.segin.in).

## Getting Started

You need Node.js 22.12 or newer, and desktop Chrome or Edge. The browser talks to the board through the [Web Serial API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API), so there is no backend to install.

```bash
git clone https://github.com/segin-GH/web-cereal.git
cd web-cereal/cereal
npm install
npm start
```

Open the address that Vite prints and press **Connect** next to your board. The first time, the browser asks you to confirm it. Web Serial works only on `localhost` or an `https` address.

Connecting restarts the board, so the output starts from boot. To attach to a running board without disturbing it, turn off **Restart on connect** in the pane's settings. A board that comes back by itself, or a new baud rate, never causes a restart.

On Linux, the list shows names such as `ttyUSB0` and `ttyACM0`. A browser hides these from web pages, so the local server started by `npm start` or `npm run dev` reads them. Elsewhere, the app shows USB IDs instead.

On Linux, your user needs permission to open serial ports. On Debian and Ubuntu, run `sudo usermod -aG dialout $USER`, then log out and back in.

### Split screen

Use the split buttons in a pane to open up to 8 panes. Each pane shows its own port, or a second view of a port that is already open, such as a plotter next to its terminal. Drag the line between panes to resize them, or double-click it to make them equal. In a narrow window, panes stack and the page scrolls.

### Plotter

The plotter draws nothing until you choose what. Press **New chart** and paste a log line, or choose a recent one. Click the numbers to plot, such as `8bit` and `exec` here:

```text
before q32 init heap: 8bit=305132 bytes, 32bit=382128 bytes, exec=204620 bytes
```

The chart then follows that message, or any line with the same labels. Values are drawn over time, or against another number of the same line as dots. A chart holds up to 8 values and the newest 5000 samples, and your choice is remembered for each kind of device. Drag across the chart to zoom in, double-click to zoom out, and click a name to hide its line.

A plotter holds up to 6 charts, one above the other. Click the name above a chart to change it. Each has its own Y axis, so a temperature and a heap size both stay readable. Charts over time share their times: pointing at or zooming one does the same in the others. If one has fast data, all start where its newest 5000 samples do.

To learn the plotter with a real board, follow the lessons in the [ESP32 plotter demo](examples/esp32-plotter-demo/README.md). The [fast demo](examples/esp32-fast-demo/README.md) then shows signals with hundreds of values per second.

### Development

Run these in the `cereal` directory:

| Command | What it does |
|---|---|
| `npm start` | Builds the app and serves it, which is about twice as fast to use as `npm run dev` |
| `npm run dev` | Starts the development server |
| `npm test` | Runs the unit tests |
| `npm run test:browser` | Clicks through the app in Chrome with simulated boards |
| `npm run bench` | Measures how fast clicks, resizing and streaming are, with up to 8 simulated boards |
| `npm run build` | Checks types and builds into `dist` |

The browser commands use an installed Chrome, Edge or Chromium. Set `CHROME_PATH` if they do not find it.

The serial code is in `src/serial`, and the panes and the ports they share are in `src/workspace`. The interface is in `src/components/pane`, the local server's port list is in `server`, and the shadcn/ui components are in `src/components/ui`.


# Contributing to Web Cereal

Web Cereal welcomes contributions from developers of all skill levels. If you're looking to contribute, follow these steps:

## 1. Explore the Issues
Start by exploring the [issues](https://github.com/segin-GH/web-cereal/issues) on the GitHub repository. Pick an issue that interests you or propose a new feature or bug fix in a new branch if you are propsing a fix to `dev/v1.1.0` then name you branch `fix/v1.1.0_thecoolfix`.


Remember, every contribution, whether big or small, is valuable to the project. Happy coding!
