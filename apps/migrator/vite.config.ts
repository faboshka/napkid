import { defineConfig } from "vite"

// The program as one file for Node.js, with everything it imports inside (migrator spec 30.2, 30.3):
// the core is TypeScript source that Node.js cannot run as it is.
export default defineConfig({
  build: {
    ssr: "src/cli.ts",
    outDir: "dist",
    emptyOutDir: true,
    target: "node24",
    minify: false,
    // The first line lets a system start the file as a program, which the `bin` entry needs.
    rollupOptions: { output: { entryFileNames: "cli.js", format: "es", banner: "#!/usr/bin/env node" } },
  },
  ssr: { noExternal: true },
})
