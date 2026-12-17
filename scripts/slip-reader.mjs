// Order slip reader helper for the scheduled Claude task (see scripts/slip-reader.md).
//
//   node scripts/slip-reader.mjs pull [limit]              saves waiting photos to .slip-reader/
//   node scripts/slip-reader.mjs save <photo_id> <file>    saves Claude's reading (JSON file)
//   node scripts/slip-reader.mjs fail <photo_id> <reason>  marks a photo as not readable
//
// Needs VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SLIP_READER_SECRET, from the
// environment or from .env. The secret only allows these three reader calls.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^"|"$/g, '')
  }
}

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const secret = process.env.SLIP_READER_SECRET
if (!url || !key || !secret) {
  console.error('Missing VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY or SLIP_READER_SECRET.')
  process.exit(1)
}

async function rpc(name, args) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ p_secret: secret, ...args }),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${name} failed (${response.status}): ${text}`)
  return text ? JSON.parse(text) : null
}

const [command, ...rest] = process.argv.slice(2)
const folder = '.slip-reader'

if (command === 'pull') {
  const photos = await rpc('slip_reader_pending', { p_limit: Number(rest[0]) || 10 })
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  for (const photo of photos) {
    const extension = photo.content_type === 'image/png' ? 'png' : photo.content_type === 'image/webp' ? 'webp' : 'jpg'
    const file = `${folder}/${photo.photo_id}.${extension}`
    writeFileSync(file, Buffer.from(photo.file_base64, 'base64'))
    console.log(JSON.stringify({ photo_id: photo.photo_id, branch: photo.branch_name, slip_date: photo.slip_date, file }))
  }
  console.log(photos.length ? `${photos.length} photo(s) to read.` : 'No photos are waiting.')
} else if (command === 'save') {
  const [photoId, file] = rest
  const answer = JSON.parse(readFileSync(file, 'utf8'))
  const slips = await rpc('slip_reader_save', { p_photo_id: photoId, p_answer: answer })
  console.log(`Saved ${slips} slip(s) for ${photoId}.`)
} else if (command === 'fail') {
  const [photoId, ...reason] = rest
  await rpc('slip_reader_fail', { p_photo_id: photoId, p_reason: reason.join(' ') })
  console.log(`Marked ${photoId} as not readable.`)
} else {
  console.error('Usage: node scripts/slip-reader.mjs pull [limit] | save <photo_id> <file> | fail <photo_id> <reason>')
  process.exit(1)
}
