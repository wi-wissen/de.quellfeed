import { f7 } from 'framework7-vue'

/**
 * Archives or restores an article and offers to take it back. The card vanishes from the
 * list the moment it is tapped, so a slip of the thumb needs a way home right there.
 */
export async function toggleArchiveWithUndo(store, t, article) {
  const { id, isArchived, isSaved } = article

  if (isArchived) await store.unarchiveArticle(id)
  else await store.archiveArticle(id)

  f7.toast
    .create({
      text: t(isArchived ? 'archive.restored' : 'archive.archived'),
      closeButton: true,
      closeButtonText: t('common.undo'),
      closeTimeout: 5000,
      destroyOnClose: true,
      on: {
        closeButtonClick: async () => {
          if (isArchived) {
            await store.archiveArticle(id)
            return
          }
          await store.unarchiveArticle(id)
          // Archiving a feed article also saves it — undo has to give that back too.
          if (!isSaved) await store.toggleSave(id)
        },
      },
    })
    .open()
}
