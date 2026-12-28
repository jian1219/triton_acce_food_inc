import { createContext, useContext, useMemo } from 'react'
import { isSectionKey, shownTab } from './workspaceSections'

// The tabs and boxes the Super Admin hid from this workspace (Super Admin > Workspace pages).
// Only WorkspaceShell provides them, so the same pages in the Super Admin's own menus and in the
// phone apps always show everything.
const HiddenSectionsContext = createContext(null)

export function HiddenSectionsProvider({ workspace, hiddenNames, children }) {
  const value = useMemo(
    () => (workspace ? { workspace, hidden: new Set(hiddenNames.filter(isSectionKey)) } : null),
    [workspace, hiddenNames],
  )
  const css = value?.hidden.size
    ? [...value.hidden].map((key) => `[data-part=${JSON.stringify(key)}]`).join(',') + '{display:none!important}'
    : ''
  return (
    <HiddenSectionsContext.Provider value={value}>
      {css && <style>{css}</style>}
      {children}
    </HiddenSectionsContext.Provider>
  )
}

// Wraps a page's tab state: const [tab, setTab] = useShownTab('stock-inventory', useState('overview'))
// eslint-disable-next-line react-refresh/only-export-components
export function useShownTab(tabsId, [chosen, setChosen]) {
  const context = useContext(HiddenSectionsContext)
  return [context ? shownTab(context.workspace, tabsId, chosen, context.hidden) : chosen, setChosen]
}
