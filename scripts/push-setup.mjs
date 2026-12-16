// Tells the database where to send phone notifications (run once, after the push migration).
// Stores the send-push function URL and PUSH_SECRET (from .env) in Supabase Vault.
//
//   npm run push-setup -- https://your-site.netlify.app

import pg from 'pg'

const site = (process.argv[2] ?? '').replace(/\/+$/, '')
if (!/^https:\/\/[^/]+$/.test(site)) {
  console.error('Give the live site address, e.g. npm run push-setup -- https://your-site.netlify.app')
  process.exit(1)
}
const secret = process.env.PUSH_SECRET
if (!secret || !process.env.SUPABASE_DB_URL) {
  console.error('PUSH_SECRET and SUPABASE_DB_URL must be in .env')
  process.exit(1)
}

const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
await client.connect()
try {
  for (const [name, value] of [['push_function_url', `${site}/.netlify/functions/send-push`], ['push_secret', secret]]) {
    const { rows } = await client.query('select id from vault.secrets where name = $1', [name])
    if (rows[0]) await client.query('select vault.update_secret($1, $2)', [rows[0].id, value])
    else await client.query('select vault.create_secret($1, $2)', [value, name])
  }
  console.log(`Phone notifications will be sent through ${site}/.netlify/functions/send-push`)
} finally {
  await client.end()
}
