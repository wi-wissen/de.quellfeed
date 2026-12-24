<template>
  <f7-sheet
    class="display-sheet"
    :opened="opened"
    backdrop
    swipe-to-close
    style="height: auto"
    @sheet:closed="$emit('update:opened', false)"
  >
    <div class="display-sheet__content" role="group" :aria-label="$t('settings.appearance')">
      <div class="display-sheet__handle" aria-hidden="true"></div>

      <div class="display-sheet__size">
        <button
          type="button"
          :disabled="scaleIndex <= 0"
          :aria-label="$t('settings.fontSmaller')"
          @click="stepScale(-1)"
        >
          A
        </button>
        <div class="display-sheet__dots" role="img" :aria-label="`${scales[scaleIndex]?.percent} %`">
          <span v-for="(step, i) in scales" :key="step.value" :class="i === scaleIndex && 'is-active'"></span>
        </div>
        <button
          type="button"
          :disabled="scaleIndex >= scales.length - 1"
          :aria-label="$t('settings.fontLarger')"
          @click="stepScale(1)"
        >
          A
        </button>
      </div>

      <div class="display-sheet__row display-sheet__row--scroll">
        <button
          v-for="font in fonts"
          :key="font.id"
          type="button"
          :aria-pressed="prefs.font === font.id"
          :style="{ fontFamily: font.stack }"
          @click="$store.setReadingFont(font.id)"
        >
          {{ font.label }}
        </button>
      </div>

      <div class="display-sheet__row">
        <button
          v-for="width in widths"
          :key="width.id"
          type="button"
          :aria-pressed="prefs.width === width.id"
          @click="$store.setReadingWidth(width.id)"
        >
          {{ $t(`settings.readingWidths.${width.id}`) }}
        </button>
      </div>

      <div class="display-sheet__row display-sheet__row--themes">
        <button
          v-for="theme in themes"
          :key="theme.id"
          type="button"
          :aria-pressed="$store.resolvedTheme === theme.id"
          :style="theme.style"
          @click="$store.setTheme(theme.id)"
        >
          {{ $t(`settings.themeOptions.${theme.id}`) }}
        </button>
      </div>
    </div>
  </f7-sheet>
</template>

<script>
import { READING_FONTS, READING_FONT_SCALES, READING_WIDTHS } from '../utils/fonts.js'
import { getThemePalette } from '../utils/theme.js'

export default {
  name: 'ReadingDisplaySheet',

  props: {
    opened: { type: Boolean, default: false },
  },

  emits: ['update:opened'],

  data() {
    return {
      fonts: READING_FONTS,
      scales: READING_FONT_SCALES,
      widths: READING_WIDTHS,
      themes: ['light', 'sepia', 'slate', 'dark'].map(id => {
        const palette = getThemePalette(id)
        return { id, style: { background: palette['q-bg'], color: palette['q-text'] } }
      }),
    }
  },

  computed: {
    prefs() {
      return this.$store.readingPrefs
    },
    scaleIndex() {
      return this.scales.findIndex(step => step.value === this.prefs.fontScale)
    },
  },

  methods: {
    stepScale(direction) {
      const step = this.scales[this.scaleIndex + direction]
      if (step) this.$store.setReadingFontSize(step.value)
    },
  },
}
</script>
