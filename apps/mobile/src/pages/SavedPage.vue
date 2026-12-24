<template>
  <f7-page name="saved" class="article-list" :class="segment === 'archive' ? 'archive-list' : 'saved-list'">
    <f7-navbar v-if="!material" class="root-navbar" inner-class="navbar-inner-left-title">
      <f7-nav-title>{{ $t('nav.saved') }}</f7-nav-title>
      <f7-nav-right>
        <AddButton tab="saved" :f7router="f7router" />
      </f7-nav-right>
    </f7-navbar>

    <div class="list-head">
      <ListSearch v-model="query" :placeholder="$t('list.searchSaved')" />
      <div class="list-switch" role="group" :aria-label="$t('nav.saved')">
        <button
          v-for="id in ['open', 'archive']"
          :key="id"
          type="button"
          :aria-pressed="segment === id"
          @click="segment = id"
        >
          {{ $t(`list.${id}`) }}
        </button>
      </div>
    </div>

    <div v-if="articles.length === 0" class="empty-state">
      <div class="empty-state__icon">
        <AppIcon :name="emptyIcon" size="xl" />
      </div>
      <p class="empty-state__text">{{ emptyText }}</p>
    </div>

    <f7-list v-else media-list no-hairlines class="no-margin-top">
      <ArticleCard
        v-for="article in articles"
        :key="article.id"
        :article="article"
        :source-label="$store.getSourceLabel(article)"
        :context="segment === 'archive' ? 'archive' : 'saved'"
        @tap="openArticle"
        @toggle-save="toggleSave"
        @toggle-read="toggleRead"
        @remove="removeArticle"
      />
    </f7-list>

    <template #fixed>
      <AddButton v-if="material" fab tab="saved" :f7router="f7router" />
    </template>
  </f7-page>
</template>

<script>
import ArticleCard from '../components/ArticleCard.vue'
import AddButton from '../components/AddButton.vue'
import ListSearch from '../components/ListSearch.vue'
import { isMaterial } from '../utils/platform.js'
import { matchesQuery } from '../utils/listSearch.js'

export default {
  name: 'SavedPage',

  components: { ArticleCard, AddButton, ListSearch },

  props: {
    f7router: Object,
    f7route: Object,
  },

  data() {
    return {
      material: isMaterial(),
      // 'open' is the reading list, 'archive' what was filed away from it.
      segment: 'open',
      query: '',
    }
  },

  computed: {
    shelf() {
      return this.segment === 'archive' ? this.$store.archivedArticles : this.$store.savedArticles
    },
    articles() {
      return this.shelf.filter(a => matchesQuery(a, this.$store.getSourceLabel(a), this.query))
    },
    emptyIcon() {
      if (this.query) return 'search-outline'
      return this.segment === 'archive' ? 'archive-outline' : 'bookmark-outline'
    },
    emptyText() {
      if (this.query) return this.$t('list.noResults')
      return this.$t(this.segment === 'archive' ? 'archive.empty' : 'saved.empty')
    },
  },

  methods: {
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
  },
}
</script>
