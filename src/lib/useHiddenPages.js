import { useEffect, useState } from 'react'
import { supabase } from './client'

// The sidebar pages the Super Admin has hidden from the signed-in user's workspace
// (Super Admin > Workspace pages). Kept for the tab so the sidebar does not flash on reload.
const CACHE_KEY = 'triton-hidden-pages'

const readCache = () => {
  try {
    return JSON.parse(window.sessionStorage.getItem(CACHE_KEY) || '[]')
  } catch {
    return []
  }
}

export default function useHiddenPages() {
  const [hidden, setHidden] = useState(readCache)

  useEffect(() => {
    let isCurrent = true
    supabase.rpc('my_hidden_workspace_pages').then(({ data, error }) => {
      if (!isCurrent || error) return
      const names = Array.isArray(data) ? data : []
      setHidden(names)
      try {
        window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(names))
      } catch {
        // storage full or blocked: the list still works for this page view
      }
    })
    return () => {
      isCurrent = false
    }
  }, [])

  return hidden
}
