// Bundles src/extension.ts into the one file Copilot loads, extensions/aside/extension.mjs.
// The SDK is Copilot's own and is resolved by it at load time, so it stays outside the bundle.

import { build } from 'esbuild'

await build({
  entryPoints: ['src/extension.ts'],
  outfile: 'extensions/aside/extension.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['@microsoft/copilot-sdk/extension'],
  legalComments: 'none',
  logLevel: 'info',
})

await build({
  entryPoints: ['src/statusline.ts'],
  outfile: 'extensions/aside/statusline.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  logLevel: 'info',
})
