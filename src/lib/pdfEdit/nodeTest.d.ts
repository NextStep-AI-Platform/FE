// Minimal typings for the two Node built-ins the PDF tests use (the app has no @types/node).
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array
}
declare module 'node:module' {
  export function createRequire(url: string): { resolve(id: string): string }
}
