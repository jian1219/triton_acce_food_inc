import { createContext, useContext } from 'react'

// The Owner dashboard shows the TAFI Admin's pages for viewing only. The real lock is in the database:
// the Owner's session may only call functions that read (migration 20270102120000_owner_view_only).
// Here the controls that would change something are taken off the screen: everything marked with
// data-write disappears inside <ViewOnly>. Use useViewOnly() where a value must stay readable.
const ViewOnlyContext = createContext(false)

export function ViewOnly({ children }) {
  return (
    <ViewOnlyContext.Provider value={true}>
      <style>{'[data-write]{display:none!important}'}</style>
      {children}
    </ViewOnlyContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useViewOnly = () => useContext(ViewOnlyContext)
