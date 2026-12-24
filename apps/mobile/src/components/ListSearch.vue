<template>
  <div v-if="visible" class="list-search">
    <label class="list-search__field">
      <AppIcon name="search-outline" />
      <input
        ref="input"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        :value="modelValue"
        :placeholder="placeholder"
        :aria-label="placeholder"
        @input="$emit('update:modelValue', $event.target.value)"
        @keydown.enter="$event.target.blur()"
      />
      <button
        v-if="modelValue"
        type="button"
        class="list-search__clear"
        @click="$emit('update:modelValue', '')"
      >
        <AppIcon name="close-outline" :label="$t('list.clearSearch')" />
      </button>
    </label>
  </div>
</template>

<script>
import { isMaterial } from '../utils/platform.js'
import { listSearch } from '../utils/listSearch.js'

export default {
  name: 'ListSearch',

  props: {
    modelValue: { type: String, default: '' },
    placeholder: { type: String, default: '' },
  },

  emits: ['update:modelValue'],

  data() {
    return { material: isMaterial() }
  },

  computed: {
    visible() {
      return this.material || listSearch.open
    },
  },

  watch: {
    // Both list pages stay mounted, one per tab. Only the one on screen may take focus.
    visible(visible) {
      if (!visible) {
        this.$emit('update:modelValue', '')
        return
      }
      this.$nextTick(() => {
        if (this.$el?.closest?.('.tab-active')) this.$refs.input?.focus()
      })
    },
  },
}
</script>
