import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { listDevices } from "./serial-devices";

let root: string;
let roots: { sys: string; proc: string; dev: string };
const write = (path: string, text = "") => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const link = (path: string, target: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  symlinkSync(join(root, target), join(root, path));
};

function plug(tty: string, vendor: string, product: string, name: string) {
  const usb = `sys/devices/usb-${tty}`;
  write(`${usb}/idVendor`, `${vendor}\n`);
  write(`${usb}/idProduct`, `${product}\n`);
  write(`${usb}/product`, `${name}\n`);
  write(`${usb}/port/${tty}/uevent`);
  link(`sys/class/tty/${tty}/device`, `${usb}/port/${tty}`);
  write(`dev/${tty}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cereal-"));
  roots = { sys: join(root, "sys"), proc: join(root, "proc"), dev: join(root, "dev") };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("lists USB serial ports in number order and skips built-in ones", () => {
  plug("ttyUSB10", "10c4", "ea60", "CP2102");
  plug("ttyUSB2", "1a86", "55d4", "USB Single Serial");
  write("sys/class/tty/ttyS0/dev");
  expect(listDevices(roots)).toEqual([
    { name: "ttyUSB2", vendorId: 0x1a86, productId: 0x55d4, product: "USB Single Serial", usedBy: null, allowed: true },
    { name: "ttyUSB10", vendorId: 0x10c4, productId: 0xea60, product: "CP2102", usedBy: null, allowed: true },
  ]);
});

it("names the program that has a port open", () => {
  plug("ttyACM0", "303a", "1001", "ESP32-S3");
  write("proc/42/comm", "picocom\n");
  link("proc/42/fd/3", "dev/ttyACM0");
  expect(listDevices(roots)[0].usedBy).toBe("picocom");
});

it("goes by the account's groups when this process has no access", () => {
  plug("ttyUSB0", "10c4", "ea60", "CP2102");
  const port = join(root, "dev/ttyUSB0");
  chmodSync(port, 0o060);
  write("group", `other:x:1:sam\ndialout:x:${statSync(port).gid}:kim,sam\n`);
  const allowed = (user: string) => listDevices({ ...roots, groupFile: join(root, "group"), user })[0].allowed;
  expect(allowed("sam")).toBe(true);
  expect(allowed("lee")).toBe(false);
});

it("returns an empty list when nothing is plugged in", () => {
  expect(listDevices(roots)).toEqual([]);
});
