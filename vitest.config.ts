import { cloudflareTest } from "@cloudflare/vitest-pool-workers"
import { defineConfig } from "vitest/config"
import path from "node:path"

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
  resolve: {
    alias: [{ find: "bun:sqlite", replacement: path.resolve("src/shims/bun-sqlite.ts") }],
  },
})
