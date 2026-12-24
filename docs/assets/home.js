// Points the cards straight at the newest files. If GitHub does not answer, they keep their
// /releases/latest links: this only ever adds detail, it cannot break the download.
(async () => {
  const TEXTS = {
    en: { apk: 'Signed APK,', release: 'Latest release:', locale: 'en-GB' },
    de: { apk: 'Signierte APK,', release: 'Neueste Version:', locale: 'de-DE' },
  }
  const text = TEXTS[document.documentElement.lang]
  try {
    const res = await fetch('https://api.github.com/repos/wi-wissen/quell-feed/releases/latest')
    if (!res.ok) return
    const { assets = [], tag_name, published_at } = await res.json()
    const file = end => assets.find(a => a.name.endsWith(end))
    const apk = file('.apk')
    const ipa = file('.ipa')
    const xpi = file('.xpi')
    if (apk) {
      const size = (apk.size / 1048576).toLocaleString(text.locale, { maximumFractionDigits: 1 })
      document.getElementById('android').href = apk.browser_download_url
      document.getElementById('android-meta').textContent = `${text.apk} ${size} MB`
    }
    if (ipa) document.getElementById('ios').href = ipa.browser_download_url
    // Hidden until there is a release that has it.
    if (xpi) {
      const card = document.getElementById('firefox')
      card.href = xpi.browser_download_url
      card.hidden = false
    }
    const date = new Date(published_at).toLocaleDateString(text.locale, { year: 'numeric', month: 'long', day: 'numeric' })
    document.getElementById('release').textContent = `${text.release} ${tag_name}, ${date}.`
  } catch {
    /* the static links stay */
  }
})()
