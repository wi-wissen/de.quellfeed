// A file of its own because the browser extension and the web app forbid inline scripts.
try {
  const background = localStorage.getItem('quell:lastBg')
  if (background) document.documentElement.style.background = background
} catch {
  // Storage blocked: the colour from index.html stays.
}
