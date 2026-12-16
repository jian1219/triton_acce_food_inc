// Delivers phone notifications. The database (see migration 20261218170000_push_notifications)
// posts { subscriptions, title, body, tag } here with the shared x-push-secret header.
//
// Netlify environment variables: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SECRET, and the
// VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY the site build already uses.
import webpush from 'web-push'

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

// Phones that unsubscribed or were reset: the database forgets them.
async function forget(endpoints) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!endpoints.length || !url || !key) return
  await fetch(`${url}/rest/v1/rpc/push_forget_subscriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ p_secret: process.env.PUSH_SECRET, p_endpoints: endpoints }),
  }).catch(() => {})
}

export default async function sendPush(request) {
  if (request.method !== 'POST') return json(405, { error: 'POST only' })
  const secret = process.env.PUSH_SECRET
  if (!secret || request.headers.get('x-push-secret') !== secret) return json(401, { error: 'Not allowed' })
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return json(500, { error: 'Push keys are not set' })

  let message
  try {
    message = await request.json()
  } catch {
    return json(400, { error: 'Invalid JSON' })
  }
  const subscriptions = Array.isArray(message.subscriptions) ? message.subscriptions.slice(0, 200) : []

  webpush.setVapidDetails(process.env.URL || 'https://example.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)

  const gone = []
  const results = await Promise.allSettled(subscriptions.map((subscription) => webpush.sendNotification(
    { endpoint: subscription.endpoint, keys: subscription.keys },
    JSON.stringify({
      title: String(message.title ?? 'Triton ACCE'),
      body: String(message.body ?? ''),
      tag: String(message.tag ?? ''),
      url: String(subscription.url ?? '/'),
    }),
    { TTL: 24 * 60 * 60, urgency: 'high' },
  ).catch((error) => {
    if (error?.statusCode === 404 || error?.statusCode === 410) gone.push(subscription.endpoint)
    throw error
  })))
  await forget(gone)

  const sent = results.filter((result) => result.status === 'fulfilled').length
  return json(200, { sent, failed: results.length - sent, removed: gone.length })
}
