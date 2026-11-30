import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const desktop = fileURLToPath(new URL('../../../emulsion/renderer/src', import.meta.url))
const aliases = Object.fromEntries(['react', 'react-dom', 'react-markdown', 'remark-gfm', 'lucide-react'].map(name => [name, fileURLToPath(new URL(`./node_modules/${name}`, import.meta.url))]))
await build({ entryPoints: ['src/main.mjs'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: 'dist/main.mjs' })
await build({ entryPoints: ['src/Viewer.tsx'], bundle: true, platform: 'browser', format: 'iife', target: 'chrome130', jsx: 'automatic', outfile: 'ui/viewer.js', minify: true, alias: { '@': desktop, ...aliases }, define: { 'process.env.NODE_ENV': '"production"' } })
execFileSync(process.execPath, [fileURLToPath(new URL('./node_modules/@tailwindcss/cli/dist/index.mjs', import.meta.url)), '-i', 'src/tailwind.css', '-o', 'ui/tailwind.css', '--minify'], { stdio: 'inherit' })
