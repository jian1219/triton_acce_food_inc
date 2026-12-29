import { supabase } from '../../lib/client'

// HR Files data (supabase/migrations/20261229140000_hr_files.sql). The database decides what the
// signed-in account may see and change.
const BUCKET = 'hr-files'

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

// '2026-12' or '2026' as [first day, first day after it].
function periodDates(period) {
  if (!period) return [null, null]
  const [year, month] = period.split('-').map(Number)
  const next = month ? new Date(Date.UTC(year, month, 1)) : new Date(Date.UTC(year + 1, 0, 1))
  return [`${period}${month ? '' : '-01'}-01`, next.toISOString().slice(0, 10)]
}

export const hrApi = {
  overview: () => call('hr_overview'),
  list: ({ branchId = null, folder = null, search = '', type = null, month = null, recent = false, limit = 50, offset = 0 }) =>
    call('hr_list_files', {
      p_branch_id: branchId, p_folder: folder, p_search: search, p_type: type, p_from: periodDates(month)[0], p_before: periodDates(month)[1],
      p_recent: recent, p_limit: limit, p_offset: offset,
    }),
  async add({ branchId, folder, type, title, date, notes, file, fileName }) {
    const id = crypto.randomUUID()
    const { error } = await supabase.storage.from(BUCKET).upload(`${branchId}/${id}`, file, { contentType: file.type })
    if (error) throw new Error(`${fileName} was not uploaded: ${error.message}`)
    await call('hr_add_file', {
      p_id: id, p_branch_id: branchId, p_folder: folder, p_document_type: type, p_title: title,
      p_document_date: date, p_notes: notes, p_file_name: fileName,
    })
  },
  update: (id, { folder, type, title, date, notes }) => call('hr_update_file', {
    p_id: id, p_folder: folder, p_document_type: type, p_title: title, p_document_date: date, p_notes: notes,
  }),
  remove: (id) => call('hr_delete_file', { p_id: id }),
  async open(record) {
    const { data, error } = await supabase.storage.from(BUCKET).download(`${record.branch_id}/${record.id}`)
    if (error) throw new Error(`${record.file_name} could not be opened: ${error.message}`)
    return data
  },
}
