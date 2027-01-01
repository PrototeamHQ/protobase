import { Bookmark, BookmarkCheck, BookmarkPlus, RefreshCw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { ResourceModel, SaveSearchModel, ViewModel } from '@protobase/schema'
import { SignInPrompt } from '../../auth/sign-in-prompt'
import type { FilterChip } from '../../filter-panel'
import type { ListAction } from '../list-action-button'
import { SearchNameDialog } from './search-name-dialog'
import { UpdateSearchDialog } from './update-search-dialog'
import { useSaveSearch } from './use-save-search'
import { text } from './messages'

type SaveSearchInput = {
  /** The list's resource and view. */
  model: ResourceModel
  view: ViewModel | undefined
  /** None when the list cannot be saved as a search, such as one without a filter. */
  search: SaveSearchModel | undefined
  /** The list's filter, as its address has it. */
  filter: string
  /** What the filter filters on, as the list's chips name it. */
  chips: readonly FilterChip[]
}

/**
 * "Save search" on a filtered list: asks for an optional name and saves its filter as one of the signed-in user's
 * searches, checked while it is saved, or, for a visitor, opens the sign-in prompt of the saved searches' resource. On a
 * list opened from a saved search whose filter it no longer has, "Update <search>" asks before giving the search the
 * list's filter, beside "Save as new search". `dialogs` is what they ask, drawn wherever the actions are.
 */
export const useSaveSearchActions = ({ model, view, search, filter, chips }: SaveSearchInput): { actions: ListAction[]; dialogs?: ReactNode } => {
  const state = useSaveSearch(search, filter)
  // What is asked, about the filter it was asked for; another filter drops it, so going back does not ask again
  const [asking, setAsking] = useState<{ filter: string } & ({ kind: 'sign-in' | 'update' } | { kind: 'name'; title: string })>()
  const close = () => setAsking(undefined)
  if (asking && asking.filter !== filter) close()
  if (!search || !state.mode) return { actions: [] }
  const label = search.label ?? text('saveSearch')
  if (state.mode === 'sign-in') {
    return {
      actions: [{ id: 'save-search', name: label, icon: Bookmark, opensDialog: true, onRun: () => setAsking({ kind: 'sign-in', filter }) }],
      dialogs: <SignInPrompt as="dialog" prompt={state.prompt!} open={asking?.kind === 'sign-in'} onClose={close} />,
    }
  }

  // A new search is named in a dialog titled `title`, or saved at once when searches have no name
  const saveNew = (title: string) => {
    if (state.naming) return setAsking({ kind: 'name', title, filter })
    close()
    state.saveNew(null)
  }
  const nameDialog = asking?.kind === 'name' && state.naming && (
    <SearchNameDialog
      title={asking.title}
      chips={chips}
      label={state.naming.label}
      required={state.naming.required}
      busy={state.creating}
      onSave={(name) => state.saveNew(name, { onSuccess: close })}
      onClose={close}
    />
  )
  const running = !state.ready

  const opened = state.opened
  if (opened) {
    const saveNewLabel = text('saveAsNew', { noun: state.noun })
    return {
      actions: [
        { id: 'update-search', name: text('updateName', { name: opened.name ?? state.noun }), icon: RefreshCw, truncated: true, opensDialog: true, running, onRun: () => setAsking({ kind: 'update', filter }) },
        { id: 'save-as-new', name: saveNewLabel, icon: BookmarkPlus, opensDialog: state.naming !== undefined, running, onRun: () => saveNew(saveNewLabel) },
      ],
      dialogs: (
        <>
          {asking?.kind === 'update' && (
            <UpdateSearchDialog
              model={model}
              view={view}
              title={opened.name ? text('updateNameQuestion', { name: opened.name }) : text('updateNounQuestion', { noun: state.noun })}
              before={opened.filter}
              after={filter}
              saveNewLabel={saveNewLabel}
              updating={state.updating}
              creating={state.creating}
              onUpdate={() => state.update({ onSuccess: close })}
              onSaveNew={() => saveNew(saveNewLabel)}
              onCancel={close}
            />
          )}
          {nameDialog}
        </>
      ),
    }
  }

  return {
    actions: [
      {
        id: 'save-search',
        name: label,
        icon: state.saved ? BookmarkCheck : Bookmark,
        checked: state.saved,
        opensDialog: !state.saved && state.naming !== undefined,
        running,
        onRun: () => (state.saved ? state.remove() : saveNew(label)),
      },
    ],
    dialogs: nameDialog,
  }
}
