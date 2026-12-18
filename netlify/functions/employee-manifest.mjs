// The employee app's install manifest with a one-time QR sign-in code in its start_url.
// iPhone apps added to the Home Screen do not share Safari's sign-in, so the QR page
// (src/Pages/Employee_Account/Employee_QR_Sign_In.jsx) links this manifest: the added app then
// opens /employee?c=<code> and signs in there. The code itself is checked by the database.
const BASE = {
  id: '/employee',
  name: 'Triton Employee',
  short_name: 'Triton Employee',
  description: 'Your profile, payslip, cash advance and leave at Triton ACCE Food Inc.',
  scope: '/employee',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#020617',
  theme_color: '#020617',
  icons: [
    { src: '/tafi-attendance-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/tafi-attendance-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
}

export default async function employeeManifest(request) {
  const code = new URL(request.url).searchParams.get('c') ?? ''
  const startUrl = /^[A-Za-z0-9_-]{20,100}$/.test(code) ? `/employee?c=${code}` : '/employee'
  return new Response(JSON.stringify({ ...BASE, start_url: startUrl }), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
