// Takes people whose browser prefers German from an English page to its German one, until they
// choose a language with the link in the page. Loaded in the head, so nobody sees both.
// Nothing leads away from a German page: whoever opens one was sent there or chose it.
(() => {
  const KEY = 'language'
  let chosen = null
  try {
    chosen = localStorage.getItem(KEY)
  } catch {
    /* storage is blocked: go by the browser's languages */
  }

  addEventListener('click', event => {
    const link = event.target.closest('a[hreflang]')
    if (!link) return
    try {
      localStorage.setItem(KEY, link.hreflang)
    } catch {
      /* see above */
    }
  })

  const known = (navigator.languages || [navigator.language]).map(tag => tag.slice(0, 2).toLowerCase())
  const wanted = chosen || known.find(language => language === 'de' || language === 'en')
  const german = document.querySelector('link[rel=alternate][hreflang=de]')
  if (document.documentElement.lang === 'en' && wanted === 'de' && german) {
    location.replace(new URL(german.href).pathname + location.search + location.hash)
  }
})()
