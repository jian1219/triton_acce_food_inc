import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Every build gets its own id. The app compares it with /version.json to notice a new deploy
// (see src/components/AppUpdater.jsx). Netlify gives the commit; local builds use the time.
const buildId = process.env.COMMIT_REF || `local-${Date.now()}`

function versionFile() {
  return {
    name: 'tafi-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: buildId }) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  // Phones with a browser from before 2023 do not know Tailwind's oklch() colours: greys, greens and
  // reds vanished (white menu text, no calendar colours). This writes plain colours for them too.
  build: { cssMinify: 'lightningcss', cssTarget: ['chrome99', 'safari15.4', 'firefox97'] },
  define: { __APP_BUILD__: JSON.stringify(buildId) },
  // Libraries the pages load only when needed (PDF, Excel, QR codes). Pre-bundling them when the
  // dev server starts stops "Failed to fetch dynamically imported module .vite/deps/..." errors
  // that happen when Vite finds them mid-session and rebuilds its cache. Dev server only.
  optimizeDeps: {
    include: ['@zxing/browser', 'dompurify', 'exceljs', 'fflate', 'jspdf', 'jsbarcode', 'mammoth', 'pdfjs-dist', 'qrcode'],
  },
})
