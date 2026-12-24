// Adult silent reading of non-fiction averages about 240 words a minute.
const WORDS_PER_MINUTE = 240

/**
 * Minutes to read an article, or 0 when its text is not on the device. A feed teaser says
 * nothing about the length of the article, so without the full text there is no estimate.
 */
export function readingMinutes(html) {
  if (!html) return 0
  const words = String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return words ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0
}
