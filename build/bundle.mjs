import fs from 'node:fs'
import { build } from 'esbuild'
import './art.mjs'

for (const [name, source] of Object.entries({
  inter: '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  ibm: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  pixel: '@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2',
}))
  fs.copyFileSync('node_modules/' + source, 'ui/' + name + '.woff2')
await build({
  entryPoints: ['client/main.mjs'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'chrome136',
  outfile: 'ui/app.js',
  legalComments: 'inline',
  logLevel: 'info',
})
