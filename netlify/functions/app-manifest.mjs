// An app's install manifest with a QR sign-in code in its start_url: /.netlify/functions/app-manifest?app=<role>&c=<code>.
// iPhone apps added to the Home Screen do not share Safari's sign-in, so the QR page
// (src/components/QrSignIn.jsx) links this manifest: the added app then opens <app path>?c=<code> and
// signs in there. The code itself is checked by the database. The rest comes from the app's own
// manifest in public/.
const APPS = {
  employee: { manifest: '/employee.webmanifest', path: '/employee' },
  branch_admin: { manifest: '/branch-admin.webmanifest', path: '/branch-app' },
  store_manager: { manifest: '/store-manager.webmanifest', path: '/store-manager' },
  tafi_admin: { manifest: '/tafi-app.webmanifest', path: '/tafi-app' },
  accountant: { manifest: '/accountant-app.webmanifest', path: '/accountant-app' },
  attendance_device: { manifest: '/attendance.webmanifest', path: '/attendance' },
}

export default async function appManifest(request) {
  const url = new URL(request.url)
  const app = APPS[url.searchParams.get('app') ?? 'employee']
  if (!app) return new Response('Unknown app', { status: 404 })
  const response = await fetch(new URL(app.manifest, url.origin))
  if (!response.ok) return new Response('Manifest not found', { status: 502 })
  const manifest = await response.json()
  const code = url.searchParams.get('c') ?? ''
  const startUrl = /^[A-Za-z0-9_-]{20,100}$/.test(code) ? `${app.path}?c=${code}` : app.path
  return new Response(JSON.stringify({ ...manifest, start_url: startUrl }), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
