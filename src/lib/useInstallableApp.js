import { useEffect } from 'react'

// Lets the current page be installed as its own app (home-screen icon) on phones, tablets and PCs.
// appTitle names the window / app switcher entry while this app is open.
export default function useInstallableApp(manifestHref, themeColor = '#020617', appTitle) {
  useEffect(() => {
    const previousTitle = document.title
    if (appTitle) document.title = appTitle
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = manifestHref
    document.head.appendChild(link)
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = themeColor
    document.head.appendChild(meta)
    const appleCapable = document.createElement('meta')
    appleCapable.name = 'apple-mobile-web-app-capable'
    appleCapable.content = 'yes'
    document.head.appendChild(appleCapable)
    const appleIcon = document.createElement('link')
    appleIcon.rel = 'apple-touch-icon'
    appleIcon.href = '/tafi-attendance-icon-192.png'
    document.head.appendChild(appleIcon)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((error) => console.error('Service worker registration failed.', error))
    }
    return () => {
      document.title = previousTitle
      link.remove()
      meta.remove()
      appleCapable.remove()
      appleIcon.remove()
    }
  }, [manifestHref, themeColor, appTitle])
}
