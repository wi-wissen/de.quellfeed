# Quell Feed – Branding ("Zeile im Ring")

The mark is a Q: rings on water, cut open where the tail lies in them as a line of text.
These SVGs are the masters; every other icon in the repository is exported from them.

| File | Purpose |
| --- | --- |
| `quellfeed-icon.svg` | App icon, square — iOS and `apple-touch-icon` round it themselves |
| `quellfeed-icon-rounded.svg` | The same with rounded corners, for the web |
| `quellfeed-icon-dark.svg` | App icon on a dark background |
| `quellfeed-glyph.svg` | The bare Q in `currentColor` ("saved" in the browser extension) |
| `quellfeed-glyph-outline.svg` | Its outline on a 16 px grid ("not saved") |
| `quellfeed-favicon.svg` | The bare Q, follows `prefers-color-scheme` |

Colours: blue `#1F4F8F` (rings `#2C5EA1`), on dark `#8DB8F5`, ink `#17181A`, paper `#FDFCF9`.

On Android the mark lives as vectors in `res/drawable/` (`ic_launcher_*`, `quell_glyph`):
same paths, scaled to two thirds because the launcher only shows the inner 72 of 108 dp.
