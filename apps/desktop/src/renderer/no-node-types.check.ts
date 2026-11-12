// The renderer has no Node.js (INV-11), so its code must not even type-check against Node.js globals
// (spec 4.6). If Node.js types ever leak into this project, the names below start to exist, the
// directives become unused, and the type-check fails.

// @ts-expect-error -- `process` must not be declared in the renderer.
export type NodeProcess = typeof process

// @ts-expect-error -- `Buffer` must not be declared in the renderer.
export type NodeBuffer = typeof Buffer
