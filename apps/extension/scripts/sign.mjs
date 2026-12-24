// Has Mozilla sign the Firefox build and writes what a release needs to `out/`: the signed
// .xpi and the list Firefox reads to find updates.
//
//   AMO_JWT_ISSUER=… AMO_JWT_SECRET=… node scripts/sign.mjs v0.3.0
//
// "unlisted" means signed for hosting it ourselves; it does not appear in Mozilla's store.
// Firefox installs nothing without this signature, wherever it comes from.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const WEB_EXT = 'web-ext@10.10.0'
const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'out')
const tag = process.argv[2]
const { AMO_JWT_ISSUER, AMO_JWT_SECRET } = process.env
if (!tag) throw new Error('Which release? node scripts/sign.mjs v0.3.0')
if (!AMO_JWT_ISSUER || !AMO_JWT_SECRET) throw new Error('AMO_JWT_ISSUER and AMO_JWT_SECRET are not set')

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/firefox/manifest.json'), 'utf8'))
const { id, strict_min_version } = manifest.browser_specific_settings.gecko
const xpi = `quell-feed-${tag}.xpi`

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'signed'), { recursive: true })

// The app in it is bundled, so Mozilla wants the source and how to build it.
const source = path.join(out, 'source.zip')
execFileSync('git', ['archive', '--format=zip', '-o', source, 'HEAD'], { cwd: path.join(root, '../..') })
const metadata = path.join(out, 'metadata.json')
const notes =
  'To build it: npm ci && npm run build:extension (Node 22). The result is in apps/extension/dist/firefox.'
fs.writeFileSync(metadata, JSON.stringify({ version: { approval_notes: notes } }))

execFileSync(
  'npx',
  [
    '--yes',
    WEB_EXT,
    'sign',
    '--no-input',
    '--channel=unlisted',
    `--source-dir=${path.join(root, 'dist/firefox')}`,
    `--artifacts-dir=${path.join(out, 'signed')}`,
    `--upload-source-code=${source}`,
    `--amo-metadata=${metadata}`,
    `--approval-timeout=${15 * 60 * 1000}`,
  ],
  {
    stdio: 'inherit',
    // By environment, because arguments show up in process lists and logs.
    env: { ...process.env, WEB_EXT_API_KEY: AMO_JWT_ISSUER, WEB_EXT_API_SECRET: AMO_JWT_SECRET },
  },
)

const signed = fs.readdirSync(path.join(out, 'signed')).filter(file => file.endsWith('.xpi'))
if (signed.length !== 1) throw new Error(`Expected one signed file, got ${signed.length}`)
fs.renameSync(path.join(out, 'signed', signed[0]), path.join(out, xpi))

const update = {
  version: manifest.version,
  update_link: `https://github.com/wi-wissen/quell-feed/releases/download/${tag}/${xpi}`,
  applications: { gecko: { strict_min_version } },
}
fs.writeFileSync(
  path.join(out, 'firefox-updates.json'),
  `${JSON.stringify({ addons: { [id]: { updates: [update] } } }, null, 2)}\n`,
)
