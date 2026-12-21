import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'

const excluded = new Set(['photos', 'earth', 'data/links', 'preview.png'])
const html = await readFile('dist/index.html', 'utf8').catch((error) => {
  throw new Error('Cannot read dist/index.html. Run npm run build first.', { cause: error })
})
const headers = await readFile('public/_headers', 'utf8')
const policy = headers
  .match(/Content-Security-Policy: (.+)/i)[1]
  .replace(/frame-ancestors [^;]+; */, '')
await rm('dist-app', { recursive: true, force: true })
await cp('dist', 'dist-app', {
  recursive: true,
  filter: (path) => !excluded.has(relative('dist', path).replaceAll('\\', '/')),
})
await writeFile(
  'dist-app/index.html',
  html.replace(
    '<head>',
    `<head>\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`,
  ),
)
