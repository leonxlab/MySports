import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit test untuk logika murni (tanpa DOM). Komponen React belum diuji di sini.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
