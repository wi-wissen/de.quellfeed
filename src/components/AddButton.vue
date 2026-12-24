<template>
  <!-- Material puts the primary action of a screen into a floating button, iOS into the
       navbar. Same button, same two gestures: tap adds what this tab is about, hold
       offers both ways in. -->
  <f7-fab v-if="fab" ref="button" position="right-bottom" class="add-fab" @click="onAdd">
    <AppIcon name="add-outline" :label="$t('add.title')" />
  </f7-fab>
  <f7-link v-else ref="button" class="nav-icon-link" @click="onAdd">
    <AppIcon name="add-outline" :label="$t('add.title')" />
  </f7-link>
</template>

<script>
import { addForTab, openAddMenu, bindLongPress } from '../utils/addMenu.js'

export default {
  name: 'AddButton',

  props: {
    // 'feed' or 'saved' — see addMenu.js.
    tab: { type: String, required: true },
    f7router: { type: Object, default: null },
    fab: { type: Boolean, default: false },
  },

  created() {
    this.unbindLongPress = null
  },

  mounted() {
    // f7-link and f7-fab are components: the element to listen on is their root.
    const ref = this.$refs.button
    this.unbindLongPress = bindLongPress(ref?.$el || ref || null, () =>
      openAddMenu(this.f7router, this.$t.bind(this), this.tab),
    )
  },

  beforeUnmount() {
    this.unbindLongPress?.()
  },

  methods: {
    onAdd() {
      addForTab(this.f7router, this.tab)
    },
  },
}
</script>
