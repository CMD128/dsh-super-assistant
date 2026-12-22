import { build } from 'esbuild'
const shared = { bundle: true, outdir: 'lib', logLevel: 'info', legalComments: 'inline' }
await build({
  ...shared,
  entryPoints: ['src/index.ts', 'src/tools.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['@deepseek-ai/*'],
})
await build({
  ...shared,
  entryPoints: ['src/client.ts'],
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
})
