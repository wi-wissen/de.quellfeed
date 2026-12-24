# Quell Feed for the browser

Saves the page you are looking at, with one click. In Firefox the icon sits in the address
bar like the bookmark star: outlined when the page is not on your list, filled when it is.
Chrome has no such place, there it is the button of the extension. The whole app opens in a
tab: in Firefox with the button in the toolbar, in Chrome with a right click on it.

It works alone. Signed in to a [Quell Feed server](../server/README.md) (in the app: Settings
→ Sync), saved pages are on the phone moments later.

It saves what **you** see, so articles behind your own login can be read later on. Scripts and
form fields are left out.

## Build and try

```bash
npm run build:extension
```

- **Firefox:** `about:debugging` → This Firefox → Load Temporary Add-on →
  `apps/extension/dist/firefox/manifest.json`
- **Chrome:** `chrome://extensions` → Developer mode → Load unpacked →
  `apps/extension/dist/chrome`

## Releases

Every release (see the main README) comes with:

- **`quell-feed-<tag>.xpi`** for Firefox. Mozilla signs it, we host it: a click on it in
  Firefox installs it, and Firefox finds newer versions by itself through
  `firefox-updates.json` in the latest release. It does not appear in Mozilla's store.
- **`quell-feed-<tag>-chrome.zip`** for the
  [Chrome Web Store](https://chrome.google.com/webstore/devconsole). Chrome does not install
  extensions from elsewhere.

### One-time setup: signing for Firefox

1. Sign in at [addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/) and
   create an API key. The page shows a *JWT issuer* and a *JWT secret*, the secret only once.
2. In the GitHub repository, under Settings → Secrets and variables → Actions, add two
   repository secrets:

| Secret | Value |
|---|---|
| `AMO_JWT_ISSUER` | the JWT issuer (`user:…`) |
| `AMO_JWT_SECRET` | the JWT secret |

The first signed release ties the extension's ID to this Mozilla account, so stay with it.
Mozilla signs each version number once: if a release fails after signing, use a new tag.
Signing usually takes minutes. Should Mozilla want to look at it by hand, the job stops after
15 minutes.

Why each permission is there, should a store ask:

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | read the page when its user clicks the icon |
| `tabs` | know the address of a tab, to draw the icon outlined or filled |
| `storage`, `unlimitedStorage` | keep saved pages |
| `alarms` | ask the user's server every 30 minutes what was saved elsewhere |
| `contextMenus` | "Open Quell Feed" in the menu of the button |
| all websites (asked for when needed) | fetch the feeds and links its user adds |

The manifest says that no data is collected, because nothing goes to us. Pages do go to the
server a user signs in to. Decide when submitting whether you want to declare that.

## How it is made

`src/background.js` draws the icon and saves; `src/capture.js` reads the page; everything
else is the app from `apps/mobile`, built for this place. How app and background talk is
described in [`extensionBridge.js`](../mobile/src/utils/extensionBridge.js).

```bash
npm run test:extension
```

runs the built extension in Chromium and Firefox against a real server. It needs what the
server tests need, plus Firefox and `geckodriver`.
