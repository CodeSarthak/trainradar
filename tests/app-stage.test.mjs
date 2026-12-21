import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'

test('stage only local app files and adapt the site policy without changing dist', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'trainradar-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const stage = () =>
    execFileSync(process.execPath, [resolve('scripts/stage-app.mjs')], { cwd, stdio: 'pipe' })
  assert.throws(stage, /Run npm run build/)
  const excluded = ['photos/a', 'earth/b', 'data/links/c', 'preview.png']
  for (const file of [...excluded, 'index.html', 'data/map/start.bin']) {
    const path = join(cwd, 'dist', file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '<head>')
  }
  mkdirSync(join(cwd, 'public'))
  writeFileSync(join(cwd, 'public/_headers'), readFileSync('public/_headers'))
  mkdirSync(join(cwd, 'dist-app'))
  writeFileSync(join(cwd, 'dist-app/old'), '')
  stage()
  for (const file of [...excluded, 'old']) assert.ok(!existsSync(join(cwd, 'dist-app', file)))
  assert.ok(existsSync(join(cwd, 'dist-app/data/map/start.bin')))
  assert.equal(readFileSync(join(cwd, 'dist/index.html'), 'utf8'), '<head>')
  const html = readFileSync(join(cwd, 'dist-app/index.html'), 'utf8')
  assert.match(html, /Content-Security-Policy/)
  assert.doesNotMatch(html, /frame-ancestors/)
})
