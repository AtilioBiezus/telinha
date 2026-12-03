// Gera a interface (renderer) e a versão web.
//   node build.mjs          -> dist-renderer/ (app desktop) + web/index.html (versão navegador, arquivo único)
//   node build.mjs --test   -> igual, mas usando um relay local (para testes automatizados)
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import path from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const privacyUrl = (pkg.homepage || 'https://github.com') + '/privacidade.html'

const test = process.argv.includes('--test')
const net = path.resolve(test ? 'src/net/test.js' : 'src/net/nostr.js')
const out = await build({
  entryPoints: ['src/renderer/app.js'], bundle: true, format: 'iife', target: 'chrome120',
  minify: !test, write: false, alias: { 'telinha-net': net }, define: { __PRIVACY_URL__: JSON.stringify(privacyUrl) }, legalComments: 'eof', logLevel: 'warning'
})
const js = out.outputFiles[0].text
mkdirSync('src/renderer-dist', { recursive: true })
writeFileSync('src/renderer-dist/app.js', js)
copyFileSync('src/renderer/index.html', 'src/renderer-dist/index.html')
copyFileSync('src/renderer/styles.css', 'src/renderer-dist/styles.css')

// versão web num arquivo só (para quem quiser assistir pelo navegador)
mkdirSync('web', { recursive: true })
const css = readFileSync('src/renderer/styles.css', 'utf8')
const html = readFileSync('src/renderer/index.html', 'utf8')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, '')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script src="app.js"></script>', () => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`)
writeFileSync(test ? 'web/test.html' : 'web/index.html', html)
console.log('build ok', test ? '(teste)' : '', (js.length / 1024).toFixed(0) + ' KB')
