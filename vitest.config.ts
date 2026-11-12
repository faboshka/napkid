import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "tooling",
          root: "scripts",
          environment: "node",
          include: ["*.test.ts"],
        },
      },
      "apps/desktop/vitest.main.config.ts",
      "apps/desktop/vitest.renderer.config.ts",
      {
        test: {
          name: "contracts",
          root: "packages/contracts",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "core",
          root: "packages/core",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
    ],
    // Measured from the start; the thresholds of spec 18.4 are switched on by the phases that own them.
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.{ts,tsx}", "apps/desktop/src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.d.ts", "**/*.check.ts", "apps/desktop/src/renderer/test/**"],
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
    },
  },
})
