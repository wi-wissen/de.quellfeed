// Everything below runs locally. The settings are serialized as base64url JSON into a
// URL FRAGMENT — the part after # that a browser never sends to any server — first as
// an https link (because every camera app opens those), whose page (this one) then
// hands the fragment to the app scheme on a tap.
(() => {
  const els = {
    preset: document.getElementById('preset'),
    customFields: document.getElementById('custom-fields'),
    baseUrl: document.getElementById('baseUrl'),
    model: document.getElementById('model'),
    apiKey: document.getElementById('apiKey'),
    qr: document.getElementById('qr'),
    qrEmpty: document.getElementById('qr-empty'),
    qrHint: document.getElementById('qr-hint'),
  }

  // Mirrors AI_PRESETS in the app (packages/core/src/ai.js) — keep in step.
  const PRESETS = {
    'openrouter-deepseek': { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' },
    'openrouter-free': { provider: 'openrouter', model: 'openrouter/free' },
    'openai-nano': { provider: 'openai', model: 'gpt-5.4-nano' },
    custom: { provider: 'custom', model: '' },
  }

  function encodePayload(payload) {
    const bytes = new TextEncoder().encode(JSON.stringify(payload))
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  function currentConfig() {
    const preset = PRESETS[els.preset.value]
    const custom = els.preset.value === 'custom'
    const apiKey = els.apiKey.value.trim()
    if (!apiKey) return null

    const ai = {
      provider: preset.provider,
      baseUrl: custom ? els.baseUrl.value.trim() : '',
      apiKey,
      model: custom ? els.model.value.trim() : preset.model,
    }
    if (custom && (!/^https?:\/\/\S+$/i.test(ai.baseUrl) || !ai.model)) return null
    return ai
  }

  function render() {
    els.customFields.hidden = els.preset.value !== 'custom'

    const ai = currentConfig()
    const ready = Boolean(ai)
    els.qr.hidden = !ready
    els.qrHint.hidden = !ready
    els.qrEmpty.style.display = ready ? 'none' : 'grid'
    if (!ai) return

    const fragment = encodePayload({ v: 1, ai })
    // The QR carries the app scheme DIRECTLY. The https detour (camera -> browser ->
    // tap-through) was tried first and failed in the field: the browser does not
    // reliably forward to the app. Camera apps do offer custom-scheme links.
    QRCode.toCanvas(els.qr, `de.quellfeed://setup#${fragment}`, { width: 232, margin: 1 }, () => {})
  }

  for (const el of [els.preset, els.baseUrl, els.model, els.apiKey]) {
    el.addEventListener('input', render)
    el.addEventListener('change', render)
  }

  // The reveal eye, masked by default — same behaviour as the key fields in the app.
  const toggle = document.getElementById('key-toggle')
  toggle.addEventListener('click', () => {
    const show = els.apiKey.type === 'password'
    els.apiKey.type = show ? 'text' : 'password'
    toggle.setAttribute('aria-pressed', String(show))
    toggle.setAttribute('aria-label', show ? toggle.dataset.hide : toggle.dataset.show)
    document.getElementById('key-eye').hidden = show
    document.getElementById('key-eye-off').hidden = !show
  })

  render()
})()
