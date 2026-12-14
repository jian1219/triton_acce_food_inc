// Import a TAFI data export (part_001.sql ... part_NNN.sql) into the Triton database.
// Old IDs are mapped onto records that already exist in Triton (same branch / same email).
//   node --env-file=.env scripts/import-data.mjs <folder>          dry run (everything rolled back)
//   node --env-file=.env scripts/import-data.mjs <folder> --yes    import for real (one transaction)
//   add --keep-existing when the export overlaps data that is already imported
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const dir = process.argv[2]
const commit = process.argv.includes('--yes')
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })

// old id -> existing Triton id
const idMap = {
  'ea4d052d-e99e-4b8c-915e-c36d0825dcd5': '57a3b0d7-dd8f-4a13-91d7-69b82be02a4e', // branch Bancasi
  '032bc932-9d38-4099-8c1e-3f00645787f4': 'e6b46f33-b97d-4ef4-9f02-e72b564855ab', // branch Gingoog
  'b12656a5-3397-40d6-895b-d876dafafd82': '59ade17b-b1ed-49f5-9831-7ff736c5a208', // branch admin trbancasi
  '373e41fb-b602-40b4-8213-9bd1700db12f': 'f7327fc9-8d38-423a-8676-a915b9753980', // branch admin trgingoog
  'f007e283-682f-4d0c-9f14-4f26d9a9babc': '1b7a2b38-3493-4844-92ea-6b40b68fbc52', // TAFI admin Relyn
}
// rows for these tables may already exist: keep the existing ones
// guards meant for people editing live data; off only while this import runs (same transaction)
// plus triggers that auto-create rows the export already contains (with the IDs other rows point to)
const importGuards = [
  ['employee_attendance', 'employee_attendance_period_lock_guard'],
  ['inventory_information', 'inventory_information_create_tafi_stock'],
  ['tafi_stock_inventory', 'tafi_stock_inventory_create_branch_rows'],
  ['branch', 'branch_create_inventory_rows'],
  // HOITF numbers are assigned later, when the TAFI Admin opens the transfer (after setting the next number)
  ['tafi_stock_request_preparations', 'tafi_admin_hoitf_number_on_preparation'],
]
// --keep-existing: every row already in Triton (same id / same unique key) is left untouched (later exports overlap earlier ones)
const keepAll = process.argv.includes('--keep-existing')
const keepExisting = ['branch', 'branch_admin', 'tafi_admin']
// rows a database trigger already created from other imported rows: take the exported values
const upsert = {
  targets: ' ON CONFLICT (branch_id, date) DO UPDATE SET target_sales = excluded.target_sales, created_at = excluded.created_at',
}

const files = fs.readdirSync(dir).filter((f) => /^part_\d+\.sql$/.test(f)).sort()
let sql = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
for (const [from, to] of Object.entries(idMap)) sql = sql.split(from).join(to)
sql = sql.replace(/^BEGIN;\s*$/gm, '').replace(/^COMMIT;\s*$/gm, '')

// columns that exist only in the old database (not used by the app; empty or zero in the export)
const dropColumns = { tafi_stock_inventory: ['stock_count_adjustment'], tafi_stock_request_preparations: ['submitted_at'] }
function stripColumns(table, stmt) {
  for (const c of dropColumns[table] || []) {
    stmt = stmt.split(', imported_row."' + c + '"').join('').split(', "' + c + '"').join('')
  }
  return stmt
}

// split into statements: each INSERT ends with "AS imported_row;"
const statements = sql.split(/AS imported_row;/).map((s) => s.trim()).filter((s) => /INSERT INTO/.test(s))
await db.connect()
await db.query('begin')
for (const [t, g] of importGuards) await db.query(`alter table public.${t} disable trigger ${g}`)
const counts = {}
try {
  // the export is not always in dependency order: statements that hit a missing parent row are retried later
  let pending = statements
  while (pending.length) {
    const retry = []
    let lastError
    for (const raw of pending) {
      const body = raw.slice(raw.indexOf('INSERT INTO'))
      const table = body.match(/INSERT INTO public\."([^"]+)"/)[1]
      const stmt = stripColumns(table, body) + ' AS imported_row' + (upsert[table] || ((keepAll || keepExisting.includes(table)) ? ' ON CONFLICT DO NOTHING' : ''))
      await db.query('savepoint s')
      try {
        const r = await db.query(stmt)
        await db.query('release savepoint s')
        counts[table] = (counts[table] || 0) + r.rowCount
      } catch (e) {
        await db.query('rollback to savepoint s')
        if (e.code !== '23503') throw e
        retry.push(raw); lastError = e
      }
    }
    if (retry.length === pending.length) throw lastError
    pending = retry
  }
  // imported rows carry their own numeric ids: move each id counter past them so new rows don't collide
  for (const t of Object.keys(counts)) {
    const { rows } = await db.query(
      `select a.attname col, pg_get_serial_sequence('public.' || quote_ident($1), a.attname) seq
         from pg_attribute a where a.attrelid = ('public.' || quote_ident($1))::regclass and a.attnum > 0 and not a.attisdropped`, [t])
    for (const { col, seq } of rows.filter((r) => r.seq)) {
      await db.query(`select setval($1, greatest((select coalesce(max("${col}"), 0) from public."${t}"), 1))`, [seq])
    }
  }
  for (const [t, g] of importGuards) await db.query(`alter table public.${t} enable trigger ${g}`)
  console.table(counts)
  await db.query(commit ? 'commit' : 'rollback')
  console.log(commit ? 'COMMITTED' : 'DRY RUN OK - rolled back, nothing saved')
} catch (e) {
  await db.query('rollback')
  console.error('FAILED - rolled back, nothing saved:', e.message, e.detail || '', e.where || '')
  process.exitCode = 1
}
await db.end()
