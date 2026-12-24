<template>
  <f7-page name="settings">
    <f7-navbar class="root-navbar" inner-class="navbar-inner-left-title">
      <f7-nav-title>{{ $t('settings.title') }}</f7-nav-title>
    </f7-navbar>

    <f7-list v-for="(group, index) in groups" :key="index" strong inset dividers-ios class="settings-index">
      <f7-list-item
        v-for="section in group"
        :key="section.route"
        :link="section.route"
        :title="$t(`settings.sections.${section.id}.title`)"
        :footer="$t(`settings.sections.${section.id}.subtitle`)"
      >
        <template #media>
          <AppIcon :name="section.icon" class="color-accent" />
        </template>
      </f7-list-item>
    </f7-list>

    <f7-block-footer class="settings-about">
      <strong>Quell Feed</strong> · {{ appVersion }}<br />
      {{ $t('settings.tagline') }}
    </f7-block-footer>
  </f7-page>
</template>

<script>
export default {
  name: 'SettingsPage',

  data() {
    return {
      appVersion: __APP_VERSION__,
      groups: [
        [
          { id: 'ai', route: '/settings/ai/', icon: 'sparkles-outline' },
          { id: 'appearance', route: '/settings/appearance/', icon: 'text-outline' },
          { id: 'feeds', route: '/settings/feeds/', icon: 'logo-rss' },
        ],
        [
          { id: 'sync', route: '/settings/sync/', icon: 'cloud-outline' },
          { id: 'paywall', route: '/settings/paywall/', icon: 'lock-open-outline' },
          { id: 'data', route: '/settings/data/', icon: 'swap-vertical-outline' },
          { id: 'advanced', route: '/settings/advanced/', icon: 'construct-outline' },
        ],
      ],
    }
  },
}
</script>
