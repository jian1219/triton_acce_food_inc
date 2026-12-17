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
  define: { __APP_BUILD__: JSON.stringify(buildId) },
})
