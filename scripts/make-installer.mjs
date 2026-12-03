// Gera um instalador .exe a partir de release/win-unpacked usando o makensis (funciona até no Linux).
// O jeito "oficial" é rodar `npm run dist` no Windows (ou deixar o GitHub Actions gerar) — este script é o plano B.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync, chmodSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const cache = path.join(os.homedir(), '.cache', 'electron-builder', 'nsis-3.0.4.1')
const dir = readdirSync(cache).map(d => path.join(cache, d)).find(d => existsSync(path.join(d, 'linux', 'makensis')))
if (!dir) throw new Error('makensis não encontrado — rode `npx electron-builder --win --dir` antes, que ele baixa o NSIS.')
const makensis = path.join(dir, 'linux', 'makensis')
chmodSync(makensis, 0o755)
const out = path.resolve(`release/Telinha-Setup-${version}.exe`)
execFileSync(makensis, [
  '-V2', `-DVERSION=${version}`, `-DSRC=${path.resolve('release/win-unpacked')}`, `-DOUT=${out}`,
  `-DICON=${path.resolve('build/icon.ico')}`, `-DPRIVACY=${path.resolve('build/privacidade.txt')}`, path.resolve('scripts/installer.nsi')
], { stdio: 'inherit', env: { ...process.env, NSISDIR: dir } })
console.log('Instalador gerado:', out)
