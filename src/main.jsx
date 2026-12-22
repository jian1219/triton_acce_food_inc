import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App, { routeReady } from './App.jsx'

// Keep the browser's "install this app" offer so a screen can show its own Install button later
// (InstallAppBanner after a QR sign-in). The browser's own prompt still works as before.
window.addEventListener('beforeinstallprompt', (event) => {
  window.__tritonInstallPrompt = event
  window.dispatchEvent(new Event('triton-installable'))
})

const render = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// A signed-in laptop dashboard shows its frame from index.html (ws-boot) until React draws the
// page. Wait for the page's code first (at most 4 s), so React does not draw an empty loading
// screen over that frame in between: on a refresh the dashboard simply appears.
if (document.documentElement.classList.contains('ws-boot')) {
  Promise.race([routeReady, new Promise((resolve) => window.setTimeout(resolve, 4000))]).then(render)
} else {
  render()
}
