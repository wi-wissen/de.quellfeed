<template>
  <f7-page name="feed" class="article-list" :ptr="!isOffline" @ptr:refresh="onPullRefresh">
    <f7-navbar v-if="!material" class="root-navbar" inner-class="navbar-inner-left-title">
      <f7-nav-title>{{ $t('nav.feed') }}</f7-nav-title>
      <f7-nav-right>
        <AddButton tab="feed" :f7router="f7router" />
      </f7-nav-right>
    </f7-navbar>

    <div class="list-head">
      <ListSearch v-model="query" :placeholder="$t('list.searchFeeds')" />
      <div v-if="$store.feeds.length > 1" class="list-chips" role="group" :aria-label="$t('nav.feed')">
        <button type="button" :aria-pressed="activeFeedId === null" @click="feedId = null">
          {{ $t('list.all') }}
        </button>
        <button
          v-for="feed in $store.feeds"
          :key="feed.id"
          type="button"
          :aria-pressed="activeFeedId === feed.id"
          @click="feedId = feed.id"
        >
          {{ feed.title }}
        </button>
      </div>
    </div>

    <div v-if="articles.length === 0 && !$store.refreshing" class="empty-state">
      <div class="empty-state__icon">
        <AppIcon :name="$store.feeds.length ? 'newspaper-outline' : 'logo-rss'" size="xl" />
      </div>
      <p class="empty-state__text">{{ emptyText }}</p>
    </div>

    <f7-list v-else media-list no-hairlines class="no-margin-top">
      <ArticleCard
        v-for="article in articles"
        :key="article.id"
        :article="article"
        :source-label="$store.getSourceLabel(article)"
        :quelled="Boolean(article.isQuelled)"
        @tap="openArticle"
        @toggle-save="toggleSave"
        @toggle-read="toggleRead"
        @remove="removeArticle"
        @unquell="unquellArticle"
      />
    </f7-list>

    <!-- The filter hides articles, so the list says that it did — and lets you look. -->
    <p v-if="$store.quelledCount > 0" class="quelled-note">
      {{ $t('feed.quelledCount', $store.quelledCount) }}
      <button type="button" @click="$store.setShowQuelled(!$store.settings.showQuelled)">
        {{ $t($store.settings.showQuelled ? 'feed.hideQuelled' : 'feed.showQuelled') }}
      </button>
    </p>

    <template #fixed>
      <AddButton v-if="material" fab tab="feed" :f7router="f7router" />
    </template>
  </f7-page>
</template>

<script>
import { f7 } from 'framework7-vue'
import ArticleCard from '../components/ArticleCard.vue'
import AddButton from '../components/AddButton.vue'
import ListSearch from '../components/ListSearch.vue'
import { isMaterial } from '../utils/platform.js'
import { matchesQuery } from '../utils/listSearch.js'

export default {
  name: 'FeedPage',

  components: { ArticleCard, AddButton, ListSearch },

  props: {
    f7router: Object,
    f7route: Object,
  },

  data() {
    return {
      isOffline: !navigator.onLine,
      material: isMaterial(),
      query: '',
      // The feed the list is narrowed to; null shows all of them.
      feedId: null,
    }
  },

  computed: {
    // A feed can be unsubscribed while it is selected — then the list shows all again.
    activeFeedId() {
      return this.$store.feeds.some(feed => feed.id === this.feedId) ? this.feedId : null
    },
    articles() {
      return this.$store.feedArticles.filter(
        a =>
          (this.activeFeedId === null || a.feedId === this.activeFeedId) &&
          matchesQuery(a, this.$store.getSourceLabel(a), this.query),
      )
    },
    emptyText() {
      if (this.query) return this.$t('list.noResults')
      if (this.$store.feeds.length) return this.$t('feed.noArticles')
      return this.$t('feed.empty', { plus: '+' })
    },
  },

  mounted() {
    window.addEventListener('online', this.updateOnlineStatus)
    window.addEventListener('offline', this.updateOnlineStatus)
  },

  beforeUnmount() {
    window.removeEventListener('online', this.updateOnlineStatus)
    window.removeEventListener('offline', this.updateOnlineStatus)
  },

  methods: {
    async onPullRefresh(done) {
      if (this.isOffline) {
        f7.toast.show({ text: this.$t('refresh.offline'), closeTimeout: 2000 })
        done()
        return
      }
      try {
        await this.$store.refreshAll()
      } catch {
        f7.toast.show({ text: this.$t('refresh.error'), closeTimeout: 2000 })
      } finally {
        done()
      }
    },
    openArticle(article) {
      this.f7router.navigate('/article/', { props: { articleId: article.id } })
    },
    async toggleSave(articleId) {
      await this.$store.toggleSave(articleId)
    },
    async toggleRead(articleId) {
      const article = this.$store.getArticleById(articleId)
      if (!article) return
      if (article.isRead) await this.$store.markUnread(articleId)
      else await this.$store.markRead(articleId)
    },
    async removeArticle(articleId) {
      await this.$store.removeArticle(articleId)
    },
    async unquellArticle(articleId) {
      await this.$store.unquellArticle(articleId)
    },
    updateOnlineStatus() {
      this.isOffline = !navigator.onLine
    },
  },
}
</script>
