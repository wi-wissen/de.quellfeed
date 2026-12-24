<template>
  <f7-link back class="nav-icon-link">
    <AppIcon :name="material ? 'arrow-back-outline' : 'chevron-back-outline'" :label="$t('common.back')" />
  </f7-link>
</template>

<script>
import { isMaterial } from '../utils/platform.js'

export default {
  name: 'BackLink',

  data() {
    return { material: isMaterial() }
  },
}
</script>
