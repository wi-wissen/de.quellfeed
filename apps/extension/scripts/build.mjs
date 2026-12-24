// Puts the extension together: the app (built before, see package.json), the background
// script, the page script and one manifest per browser.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...parts) => path.join(root, ...parts)
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

const RELEASES = 'https://github.com/wi-wissen/quell-feed/releases'
const { version } = readJson(at('package.json'))
const common = { ...readJson(at('src/manifest.json')), version }
const icons = name => Object.fromEntries([16, 32, 64].map(size => [size, `icons/${name}-${size}.png`]))
const appIcons = { 32: 'icons/app-32.png', 48: 'icons/app-48.png', 128: 'icons/app-128.png' }

const manifests = {
  firefox: {
    ...common,
    icons: appIcons,
    background: { scripts: ['background.js'] },
    // In the address bar, on every page: outline or filled, like the bookmark star.
    page_action: {
      default_icon: 'icons/unsaved.svg',
      default_title: '__MSG_save__',
      show_matches: ['http://*/*', 'https://*/*'],
    },
    action: { default_icon: appIcons, default_title: '__MSG_open__' },
    browser_specific_settings: {
      gecko: {
        id: 'quell-feed@quellfeed.de',
        strict_min_version: '140.0',
        // We host it ourselves, so Firefox asks us for updates. Every release has this file,
        // see sign.mjs.
        update_url: `${RELEASES}/latest/download/firefox-updates.json`,
        // Nothing goes to us. Pages only go to a server its user has signed in to.
        data_collection_permissions: { required: ['none'] },
      },
    },
  },
  chrome: {
    ...common,
    icons: appIcons,
    minimum_chrome_version: '120',
    background: { service_worker: 'background.js' },
    action: { default_icon: icons('unsaved'), default_title: '__MSG_save__' },
  },
}

async function bundle(name) {
  await build({
    configFile: false,
    logLevel: 'warn',
    root,
    publicDir: false,
    build: {
      outDir: at('.build/scripts'),
      emptyOutDir: false,
      // Readable on purpose: the stores review this code.
      minify: false,
      lib: {
        entry: at(`src/${name}.js`),
        formats: ['iife'],
        name: 'quellFeed',
        fileName: () => `${name}.js`,
      },
    },
  })
}

if (!fs.existsSync(at('.build/app/index.html'))) throw new Error('Build the app first: npm run build')
await bundle('background')
await bundle('capture')

for (const [browser, manifest] of Object.entries(manifests)) {
  const out = at('dist', browser)
  fs.rmSync(out, { recursive: true, force: true })
  fs.cpSync(at('.build/app'), out, { recursive: true })
  fs.cpSync(at('.build/scripts'), out, { recursive: true })
  fs.cpSync(at('src/_locales'), path.join(out, '_locales'), { recursive: true })
  fs.cpSync(at('src/icons'), path.join(out, 'icons'), { recursive: true })
  fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}
console.log('dist/firefox and dist/chrome are ready')
