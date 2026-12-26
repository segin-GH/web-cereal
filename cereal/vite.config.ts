import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { serialDevices } from "./server/serial-devices.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), serialDevices()],
  // The same address as development, so the browser keeps its port permissions.
  preview: { port: 5173 },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
