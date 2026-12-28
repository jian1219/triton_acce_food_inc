// The phone apps from Google Play and the App Store (folder "Triton Employee App", built with
// Capacitor) open this website inside the app. There, Capacitor adds window.Capacitor, and the app
// adds "TritonEmployeeApp" to the browser's user agent.

export const isNativeApp = () => typeof window !== 'undefined'
  && (Boolean(window.Capacitor?.isNativePlatform?.()) || /TritonEmployeeApp/.test(window.navigator?.userAgent ?? ''))

// Installed: the store app, or the website added to the Home Screen.
export const isInstalledApp = () => typeof window !== 'undefined'
  && (isNativeApp() || window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

// Save a file to the phone. In the store app a download does nothing, so the file is written to the
// app's cache and the phone's share sheet opens (Save to Files / Downloads, or send it). Elsewhere
// the browser downloads it.
export async function saveBlob(blob, fileName) {
  const plugins = window.Capacitor?.Plugins
  if (isNativeApp() && plugins?.Filesystem && plugins?.Share) {
    const name = String(fileName || 'file').replace(/[\\/:*?"<>|]+/g, '-')
    const { uri } = await plugins.Filesystem.writeFile({ path: name, data: await blobToBase64(blob), directory: 'CACHE' })
    try {
      await plugins.Share.share({ title: name, files: [uri] })
    } catch (error) {
      if (!/cancel/i.test(error?.message ?? '')) throw error
    }
    return
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// For a file already held as an object or data URL.
export async function saveUrl(url, fileName) {
  if (!isNativeApp()) {
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    return
  }
  const blob = await (await fetch(url)).blob()
  await saveBlob(blob, fileName)
}
