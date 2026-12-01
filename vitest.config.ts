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
      {
        test: {
          name: "migrator",
          root: "apps/migrator",
          environment: "node",
          include: ["src/**/*.test.ts", "spike/**/*.test.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.{ts,tsx}", "apps/desktop/src/**/*.{ts,tsx}", "apps/migrator/src/**/*.ts"],
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/*.d.ts",
        "**/*.check.ts",
        "**/test-support/**",
        "apps/desktop/src/renderer/test/**",
      ],
      // The floors of spec 18.4. Raising a floor is fine; lowering one is a change to the spec.
      thresholds: {
        "packages/core/src/**": { lines: 90, branches: 90 },
        "packages/contracts/src/**": { lines: 90, branches: 90 },
        // The migrator has the floors of the core (migrator spec 31.1).
        "apps/migrator/src/**": { lines: 90, branches: 90 },
        "apps/desktop/src/renderer/**": { lines: 70 },
      },
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
    },
  },
})
