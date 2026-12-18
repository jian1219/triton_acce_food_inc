import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Keep the browser's "install this app" offer so a screen can show its own Install button later
// (InstallAppBanner after a QR sign-in). The browser's own prompt still works as before.
window.addEventListener('beforeinstallprompt', (event) => {
  window.__tritonInstallPrompt = event
  window.dispatchEvent(new Event('triton-installable'))
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
