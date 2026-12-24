<template>
  <f7-page name="settings-server" @page:beforein="onPageIn" @page:beforeout="onPageOut">
    <f7-navbar>
      <f7-nav-left>
        <BackLink />
      </f7-nav-left>
      <f7-nav-title>{{ $t('settings.server.title') }}</f7-nav-title>
    </f7-navbar>

    <template v-if="!$store.serverConnected">
      <f7-block-header>{{
        $t(isWebApp ? 'settings.server.hintWeb' : 'settings.server.hint')
      }}</f7-block-header>

      <f7-list strong inset dividers form class="server-form" @submit.prevent="signIn">
        <f7-list-input
          v-if="!isWebApp"
          type="url"
          outline
          floating-label
          :label="$t('settings.server.baseUrl')"
          :placeholder="$t('settings.server.baseUrlPlaceholder')"
          :value="baseUrl"
          inputmode="url"
          autocapitalize="off"
          autocorrect="off"
          @input="baseUrl = $event.target.value"
        ></f7-list-input>
        <f7-list-input
          type="email"
          name="email"
          outline
          floating-label
          :label="$t('settings.server.email')"
          :value="email"
          autocomplete="username"
          autocapitalize="off"
          autocorrect="off"
          @input="email = $event.target.value"
        ></f7-list-input>
        <SecretInput
          :label="$t('settings.server.password')"
          :value="password"
          @input="password = $event"
        ></SecretInput>
        <template #after-list>
          <!-- Without a submit button of its own, a form with several fields ignores Enter. -->
          <input type="submit" hidden />
        </template>
      </f7-list>

      <f7-block-footer v-if="notice" class="server-notice" role="status">{{ notice }}</f7-block-footer>

      <f7-block class="sync-actions">
        <f7-button fill large :disabled="busy || !complete" @click="signIn">
          <f7-preloader v-if="busy" color="white" size="20"></f7-preloader>
          <span v-else>{{ $t('settings.server.signIn') }}</span>
        </f7-button>
        <f7-button outline large :disabled="busy || !complete" @click="signUp">
          {{ $t('settings.server.signUp') }}
        </f7-button>
        <f7-button
          class="sync-actions__wide"
          large
          :disabled="busy || !email || !normalizedUrl"
          @click="forgotPassword"
        >
          {{ $t('settings.server.forgot') }}
        </f7-button>
      </f7-block>
    </template>

    <template v-else>
      <f7-list strong inset dividers>
        <f7-list-item :title="$t('settings.server.account')" :after="server.email"></f7-list-item>
        <f7-list-item :title="$t('settings.server.address')" :after="host"></f7-list-item>
        <f7-list-item
          v-if="server.approved"
          :title="$t('settings.server.lastSync')"
          :after="lastSyncLabel"
        ></f7-list-item>
        <f7-list-item v-if="server.approved && server.ai" :title="$t('settings.server.useAi')">
          <template #after>
            <f7-toggle :checked="usesServerAi" @change="setServerAi($event.target.checked)"></f7-toggle>
          </template>
        </f7-list-item>
      </f7-list>
      <f7-block-footer>
        {{ $t(server.approved ? 'settings.server.connectedHint' : 'settings.server.waiting') }}
      </f7-block-footer>

      <f7-block class="sync-actions">
        <f7-button v-if="server.approved" fill large :disabled="busy" @click="syncNow">
          <f7-preloader v-if="busy" color="white" size="20"></f7-preloader>
          <span v-else>{{ $t('settings.server.syncNow') }}</span>
        </f7-button>
        <f7-button v-else fill large :disabled="busy" @click="checkAgain">
          {{ $t('settings.server.checkAgain') }}
        </f7-button>
        <f7-button outline large :disabled="busy" @click="signOut">
          {{ $t('settings.server.signOut') }}
        </f7-button>
      </f7-block>
    </template>
  </f7-page>
</template>

<script>
import { hidesTabbar } from '../../utils/tabbar.js'
import { askForWebAccess, isWebApp } from '../../utils/target.js'
import { getServerInfo, normalizeServerUrl, register, requestPasswordReset } from '@quell-feed/core/server.js'
import { DEFAULT_AI_SETTINGS, SERVER_AI_PRESET } from '@quell-feed/core/ai.js'
import { SERVER_ERROR_KEYS } from '@quell-feed/core/syncErrors.js'

export default {
  name: 'ServerSettings',

  mixins: [hidesTabbar],

  data() {
    const { baseUrl, email } = this.$store.settings.server
    return {
      isWebApp,
      baseUrl: isWebApp ? window.location.origin : baseUrl,
      email,
      // Only here, never in the settings: what stays on the device is a token.
      password: '',
      notice: '',
      busy: false,
    }
  },

  computed: {
    server() {
      return this.$store.settings.server
    },
    normalizedUrl() {
      return normalizeServerUrl(this.baseUrl)
    },
    complete() {
      return Boolean(this.normalizedUrl && this.email.trim() && this.password)
    },
    host() {
      return this.server.baseUrl.replace(/^https?:\/\//, '')
    },
    usesServerAi() {
      return this.$store.settings.ai.provider === 'server'
    },
    lastSyncLabel() {
      if (!this.server.lastSync) return this.$t('settings.server.never')
      return new Date(this.server.lastSync).toLocaleString(undefined, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    },
  },

  methods: {
    /** Runs one action at a time and says what went wrong. */
    async run(action) {
      if (this.busy) return
      this.busy = true
      this.notice = ''
      try {
        await action()
      } catch (err) {
        console.error('[Server] failed:', err.message)
        this.notice = this.$t(`settings.server.errors.${SERVER_ERROR_KEYS[err.message] || 'serverError'}`)
        this.toast(this.notice)
      } finally {
        this.busy = false
      }
    },

    async signIn() {
      if (!this.complete) return
      await askForWebAccess()
      await this.run(async () => {
        await getServerInfo(this.normalizedUrl)
        const me = await this.$store.connectServer(this.normalizedUrl, this.email.trim(), this.password)
        this.password = ''
        // Nobody who has no AI yet should have to find the switch first.
        if (me.approved && me.ai && !this.$store.aiReady) await this.setServerAi(true)
        this.toast(this.$t(me.approved ? 'settings.server.signedIn' : 'settings.server.waitingShort'))
      })
    },

    async signUp() {
      await askForWebAccess()
      await this.run(async () => {
        const { signup } = await getServerInfo(this.normalizedUrl)
        if (signup === 'closed') {
          this.notice = this.$t('settings.server.closed')
          return
        }
        await register(this.normalizedUrl, this.email.trim(), this.password)
        this.notice = this.$t('settings.server.confirmMail')
      })
    },

    async forgotPassword() {
      await askForWebAccess()
      await this.run(async () => {
        await requestPasswordReset(this.normalizedUrl, this.email.trim())
        this.notice = this.$t('settings.server.resetMail')
      })
    },

    async syncNow() {
      await this.run(async () => {
        const { pushed, pulled } = await this.$store.syncWithServer()
        this.toast(this.$t('settings.server.done', { pushed, pulled }))
      })
    },

    async checkAgain() {
      await this.run(async () => {
        const { approved } = await this.$store.checkServer()
        this.toast(this.$t(approved ? 'settings.server.signedIn' : 'settings.server.waitingShort'))
        if (approved) await this.$store.syncWithServer()
      })
    },

    async signOut() {
      await this.run(() => this.$store.disconnectServer())
    },

    async setServerAi(on) {
      // Provider and model only: a key of one's own stays where it is.
      const { provider, model } = on ? SERVER_AI_PRESET : DEFAULT_AI_SETTINGS
      await this.$store.setAiSettings({ provider, model })
    },

    toast(text) {
      this.$f7.toast.show({ text, closeTimeout: 3000 })
    },
  },
}
</script>
