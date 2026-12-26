import { accessSync, constants, existsSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import type { Connect, Plugin } from "vite";
import type { Device } from "../src/serial/devices";

const PATH = "/api/serial-devices";
const USB_SERIAL = /^tty(USB|ACM)\d+$/;

function list(folder: string) {
  try {
    return readdirSync(folder);
  } catch {
    // Other users' processes, or ones that ended meanwhile.
    return [];
  }
}

function read(file: string) {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

/** The USB device folder above a tty, which holds its IDs and names. */
function usbFolder(sys: string, tty: string) {
  let folder: string;
  try {
    folder = realpathSync(join(sys, "class/tty", tty, "device"));
  } catch {
    return null;
  }
  while (!existsSync(join(folder, "idVendor"))) {
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
  return folder;
}

/** Finds which program has each port open, among this user's programs. */
function findUsers(proc: string, dev: string, names: string[]) {
  const users = new Map<string, string>();
  const paths = new Map(names.map((name) => [join(dev, name), name]));
  for (const pid of list(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    const folder = join(proc, pid, "fd");
    for (const fd of list(folder)) {
      try {
        const name = paths.get(readlinkSync(join(folder, fd)));
        if (name) users.set(name, read(join(proc, pid, "comm")) || "another program");
      } catch {
        // The file closed while we were looking.
      }
    }
  }
  return users;
}

/**
 * Whether the user's account may open a port. The browser opens it, not this
 * server, and a server in an old tmux session can lack a group that the browser
 * has. So the account's groups count too, not only those of this process.
 */
function canOpen(path: string, groupFile: string, user: string) {
  try {
    accessSync(path, constants.R_OK | constants.W_OK);
    return true;
  } catch {
    // Not through this process, so look at the account.
  }
  try {
    const { gid, mode } = statSync(path);
    if ((mode & 0o060) !== 0o060) return false;
    return read(groupFile).split("\n").some((line) => {
      const [, , id, members = ""] = line.split(":");
      return Number(id) === gid && members.split(",").includes(user);
    });
  } catch {
    return false;
  }
}

/** Lists USB serial ports from the files Linux keeps about them. */
export function listDevices({
  sys = "/sys", proc = "/proc", dev = "/dev", groupFile = "/etc/group", user = userInfo().username,
} = {}): Device[] {
  const names = list(join(sys, "class/tty"))
    .filter((name) => USB_SERIAL.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (names.length === 0) return [];
  const users = findUsers(proc, dev, names);
  return names.flatMap((name) => {
    const usb = usbFolder(sys, name);
    if (!usb) return [];
    return {
      name,
      vendorId: parseInt(read(join(usb, "idVendor")), 16),
      productId: parseInt(read(join(usb, "idProduct")), 16),
      product: read(join(usb, "product")),
      usedBy: users.get(name) ?? null,
      allowed: canOpen(join(dev, name), groupFile, user),
    };
  });
}

/**
 * Tells the page the names of serial ports, which a browser keeps from it.
 * It answers null on systems other than Linux, and the page then shows USB IDs.
 */
export function serialDevices(): Plugin {
  const use = (middlewares: Connect.Server) => {
    middlewares.use(PATH, (_request, response) => {
      const devices = process.platform === "linux" ? listDevices() : null;
      response.setHeader("Content-Type", "application/json");
      response.setHeader("Cache-Control", "no-store");
      response.end(JSON.stringify(devices));
    });
  };
  return {
    name: "serial-devices",
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares),
  };
}
