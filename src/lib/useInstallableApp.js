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
    // Behave like a native app: no pinch or tap-to-zoom (iOS zooms into small text boxes and stays
    // zoomed), no double-tap zoom on quick taps, no sideways sliding, and room for the notch.
    const viewport = document.querySelector('meta[name="viewport"]')
    const previousViewport = viewport?.getAttribute('content')
    viewport?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    const rootStyle = document.documentElement.style
    const previousTouchAction = rootStyle.touchAction
    const previousOverflowX = rootStyle.overflowX
    rootStyle.touchAction = 'manipulation'
    rootStyle.overflowX = 'clip'
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((error) => console.error('Service worker registration failed.', error))
    }
    return () => {
      document.title = previousTitle
      link.remove()
      meta.remove()
      appleCapable.remove()
      appleIcon.remove()
      if (viewport && previousViewport != null) viewport.setAttribute('content', previousViewport)
      rootStyle.touchAction = previousTouchAction
      rootStyle.overflowX = previousOverflowX
    }
  }, [manifestHref, themeColor, appTitle])
}
