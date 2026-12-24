import { resolveReadingPrefs } from './fonts.js'

/**
 * One palette per theme, and every palette defines the SAME keys — tests/theme.test.js
 * enforces that, because a key missing from one palette does not fall back to a sane
 * default: it falls back to whatever the previous theme left on the root element, or to
 * a hardcoded Framework7 colour.
 *
 * `q-accent` is the app's ONE primary colour. Everything that says "this is active,
 * interactive or ours" is painted from it: the tab bar's active tab
 * (--f7-tabbar-link-active-color), focused inputs, links in the reading view, the saved
 * marker, the summary. It is therefore the one token that must never be a shade of
 * `q-text` — an active tab painted in the text colour is not readable as active at all.
 *
 * Sepia once had a brown accent sitting between q-text and q-text-muted, and its selected
 * tab looked like plain label text. So sepia carries the light theme's accent — it tints
 * the *paper*, not the primary. Dark and slate use a light tint of the same hue purely for
 * contrast, which is why text ON the accent is a token of its own, `q-on-accent`.
 *
 * `q-fill` is ink, the colour of the text: the few solid buttons (archive, add, play). They
 * are recognisable by being solid, so they need no colour of their own — and the accent
 * stays rare enough to mean something. Text on them is `q-on-fill`.
 *
 * `q-surface` is the quiet fill (grouped lists, chips, search field), `q-surface-elevated`
 * what floats above the page (sheets, bars, the active half of a switch).
 *
 * `q-accent-rgb` is the accent's channels for --f7-theme-color-rgb, which Framework7 uses
 * wherever it needs the theme colour at partial alpha (ripples, highlights). It used to be
 * a hardcoded colour in app.css and stayed the same in every theme.
 */
const THEME_PALETTES = {
  light: {
    'q-accent': '#1f4f8f',
    'q-accent-rgb': '31, 79, 143',
    'q-on-accent': '#ffffff',
    'q-fill': '#17181a',
    'q-on-fill': '#ffffff',
    'q-text': '#101113',
    'q-text-muted': '#63656b',
    'q-bg': '#fdfcf9',
    'q-surface': '#f3f1ec',
    'q-surface-elevated': '#ffffff',
    'q-border': '#e9e6df',
    'q-bar-bg': '#fdfcf9',
    'q-bar-border': '#e9e6df',
    'q-input-bg': '#f3f1ec',
    'q-shadow': '0 18px 40px rgba(23, 32, 51, 0.05)',
    'q-danger': '#b42318',
    'q-warning': '#d97706',
    'q-success': '#11795a',
    'color-scheme': 'light',
  },
  dark: {
    'q-accent': '#8db8f5',
    'q-accent-rgb': '141, 184, 245',
    'q-on-accent': '#101318',
    'q-fill': '#f3f3f5',
    'q-on-fill': '#17181a',
    'q-text': '#f3f3f5',
    'q-text-muted': '#9b9da4',
    'q-bg': '#000000',
    'q-surface': '#17181a',
    'q-surface-elevated': '#17181a',
    'q-border': '#232428',
    'q-bar-bg': '#000000',
    'q-bar-border': '#232428',
    'q-input-bg': '#17181a',
    'q-shadow': '0 16px 36px rgba(0, 0, 0, 0.58)',
    'q-danger': '#ff8f7a',
    'q-warning': '#f5a524',
    'q-success': '#67d6b3',
    'color-scheme': 'dark',
  },
  sepia: {
    'q-accent': '#1f4f8f',
    'q-accent-rgb': '31, 79, 143',
    'q-on-accent': '#ffffff',
    'q-fill': '#3b2b1e',
    'q-on-fill': '#fffaf0',
    'q-text': '#3b2b1e',
    'q-text-muted': '#735c49',
    'q-bg': '#f8f1e3',
    'q-surface': '#efe4cf',
    'q-surface-elevated': '#fffaf0',
    'q-border': '#e4d6bd',
    'q-bar-bg': '#f8f1e3',
    'q-bar-border': '#e4d6bd',
    'q-input-bg': '#efe4cf',
    'q-shadow': '0 24px 58px rgba(122, 94, 61, 0.12)',
    'q-danger': '#b14a2e',
    'q-warning': '#b45309',
    'q-success': '#6c7a2a',
    'color-scheme': 'light',
  },
  slate: {
    'q-accent': '#8db8f5',
    'q-accent-rgb': '141, 184, 245',
    'q-on-accent': '#101318',
    'q-fill': '#f3f3f5',
    'q-on-fill': '#17181a',
    'q-text': '#f1f1f3',
    'q-text-muted': '#a9abb2',
    'q-bg': '#1b1c1f',
    'q-surface': '#2a2c30',
    'q-surface-elevated': '#2a2c30',
    'q-border': '#33353a',
    'q-bar-bg': '#1b1c1f',
    'q-bar-border': '#33353a',
    'q-input-bg': '#2a2c30',
    'q-shadow': '0 24px 60px rgba(0, 0, 0, 0.36)',
    'q-danger': '#ff9b7c',
    'q-warning': '#f0b357',
    'q-success': '#76d8b0',
    'color-scheme': 'dark',
  },
}

export const THEME_IDS = Object.keys(THEME_PALETTES)

export function getThemePalette(theme) {
  return THEME_PALETTES[theme] || null
}

export function resolveThemeChoice(choice = 'system') {
  if (choice && choice !== 'system') return choice
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

// The accent the phone's owner has chosen for the whole system, as { light, dark } hex
// colours, or null for our own. See systemColor.js.
let systemAccent = null

export function setSystemAccent(accent) {
  systemAccent = accent || null
}

function withSystemAccent(palette) {
  const accent = systemAccent?.[palette['color-scheme']]
  if (!/^#[0-9a-f]{6}$/i.test(accent || '')) return palette
  const rgb = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16)).join(', ')
  return { ...palette, 'q-accent': accent, 'q-accent-rgb': rgb }
}

export function getThemeState(choice = 'system') {
  const resolved = resolveThemeChoice(choice)
  return {
    choice,
    resolved,
    palette: withSystemAccent(THEME_PALETTES[resolved] || THEME_PALETTES.light),
  }
}

export function applyTheme(choice = 'system', root = document.documentElement) {
  const state = getThemeState(choice)

  root.dataset.themeChoice = choice
  root.dataset.theme = state.resolved

  // Framework7 does not read our data-theme. It switches its own dark variants on a
  // plain `.dark` class (bundle: 4544-4546 for segmented, and dozens of others), and
  // for the components where it hardcodes #000/#fff — segmented, sheets, pickers —
  // that class is the ONLY way in. Without it they stay light in a dark theme.
  root.classList.toggle('dark', state.palette['color-scheme'] === 'dark')

  Object.entries(state.palette).forEach(([token, value]) => {
    if (token === 'color-scheme') {
      root.style.colorScheme = value
      return
    }
    root.style.setProperty(`--${token}`, value)
  })

  // For the NEXT cold start: index.html paints this synchronously before the bundle
  // even loads. localStorage, not our async storage — this must be readable in the
  // first milliseconds, which is the whole point.
  try {
    window.localStorage?.setItem('quell:lastBg', state.palette['q-bg'])
  } catch {
    // Storage full or blocked — the prefers-color-scheme fallback in index.html holds.
  }

  return state
}

/**
 * CSS for the reading view iframe: color tokens plus the chosen font.
 *
 * `readingPrefs` is optional — without it the defaults from fonts.js apply
 * (system font, factor 1), so existing callers keep working unchanged. The
 * `@font-face` rules must be emitted here too, because the iframe is a
 * `srcdoc` with no stylesheet link and does not inherit the app's fonts.
 *
 * `--q-reading-font-size` is deliberately an `em` value, not a px number: this
 * way the reading view follows the device's system font size. The value
 * already includes the font's `sizeFactor` (user factor × sizeFactor).
 *
 * `--q-reading-width` is a `ch` value for the same reason: the column is
 * measured in *characters*, not pixels, and therefore grows automatically
 * with font and font size.
 */
export function buildReadingThemeCss(choice = 'system', readingPrefs = {}) {
  const { palette } = getThemeState(choice)
  const reading = resolveReadingPrefs(readingPrefs)

  return `
    ${reading.faces}
    :root {
      --q-accent: ${palette['q-accent']};
      --q-text: ${palette['q-text']};
      --q-text-muted: ${palette['q-text-muted']};
      --q-bg: ${palette['q-bg']};
      --q-surface: ${palette['q-surface']};
      --q-border: ${palette['q-border']};
      --q-reading-font: ${reading.stack};
      --q-reading-font-size: ${reading.fontSizeEm}em;
      --q-reading-width: ${reading.widthValue};
      color-scheme: ${palette['color-scheme']};
    }
  `
}
