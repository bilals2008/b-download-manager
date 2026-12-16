// Film the feature stills in both appearances and convert them to WebP for /features.
//   node scripts/film-features.mjs [--url http://localhost:4321] [--only name] [--theme all|light|dark]
// Needs the dev server, ffmpeg, Edge (CHROME_PATH overrides) and sharp. Each scene
// is filmed at 2x with the rehearsal gate; a failing gate stops the run.
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'

const here = dirname(fileURLToPath(import.meta.url))
const siteRoot = resolve(here, '..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i === -1 ? d : args[i + 1] }
const base = opt('url', 'http://localhost:4321').replace(/\/$/, '')
const only = opt('only', null)
const themeArg = opt('theme', 'all')
const themes = themeArg === 'all' ? ['light', 'dark'] : [themeArg]
const film = resolve('C:/Users/muham/.agents/skills/stageshow/scripts/film.mjs')
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const names = ['torrents', 'scheduler', 'captions', 'drive', 'language', 'network', 'debrid', 'addurl', 'themes', 'connections', 'resume', 'probe', 'limits']
const out = resolve(siteRoot, 'public/images/features')
const shots = resolve(siteRoot, '.feat-shots')
mkdirSync(out, { recursive: true })
mkdirSync(shots, { recursive: true })

// The stills are cropped to the app-window edge: the window starts one gutter
// (20px, 40px at 2x) inside the slot and runs off the bottom of it.
const CROP = {
  wide: { left: 40, top: 40, width: 2320, height: 800 },
  normal: { left: 38, top: 38, width: 1204, height: 762 },
}

for (const theme of themes) {
  for (const name of names) {
    if (only && name !== only) continue
    const png = resolve(shots, `${name}-${theme}.png`)
    const r = spawnSync(process.execPath, [film, `${base}/capture/features-${theme}`, '--select', `#f-${name}`, '--width', name === 'themes' ? '1260' : '700', '--still', '--gate', '--out', png], {
      encoding: 'utf8',
      env: { ...process.env, CHROME_PATH: process.env.CHROME_PATH || edge },
    })
    const tail = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /^\[|rehearsal|film:|incomplete/.test(l)).join('\n')
    console.log(`--- ${name} (${theme})\n${tail}`)
    // film's own init script stamps verification attributes before hydration,
    // which React reports as a mismatch; that noise is not a scene fault.
    const noise = /^incomplete: (error: A tree hydrated|error: Failed to load resource.*favicon)/
    const real = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('incomplete:') && !noise.test(l))
    const passed = /rehearsal passed/.test(r.stdout) && real.length === 0
    if (r.status !== 0 && !passed) {
      console.error(`film-features: ${name} (${theme}) failed (exit ${r.status})`)
      process.exit(1)
    }
    const webp = resolve(out, `${name}-${theme}.webp`)
    const cropped = resolve(shots, `${name}-${theme}-crop.png`)
    const box = name === 'themes' ? CROP.wide : CROP.normal
    await sharp(png).extract(box).png().toFile(cropped)
    const c = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', cropped, '-c:v', 'libwebp', '-quality', '90', webp], { encoding: 'utf8' })
    if (c.status !== 0) { console.error(c.stderr); process.exit(1) }
    console.log(`public/images/features/${name}-${theme}.webp (${(statSync(webp).size / 1024).toFixed(0)} KB)`)
  }
}
console.log('film-features: done')
