import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Loader2, X } from 'lucide-react'
import { cx } from './ui'

// Full-screen viewer for files attached to memos and announcements in the phone apps, so people
// can read them without downloading: images, PDFs (drawn page by page with pdf.js), Word .docx
// (turned into a page with mammoth, then cleaned with DOMPurify), Excel .xlsx (shown as tables)
// and text. Old .doc / .xls files cannot be shown and offer Download instead.
// The readers load only when a file of that kind is opened.

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MAX_ROWS = 500
const MAX_COLUMNS = 40

export const canView = (type) => typeof type === 'string'
  && (type.startsWith('image/') || type === 'application/pdf' || type === 'text/plain' || type === DOCX || type === XLSX)

function Message({ children }) {
  return <p className="mx-auto max-w-sm py-16 text-center text-sm text-slate-300">{children}</p>
}

function Loading({ label = 'Opening…' }) {
  return (
    <p className="flex items-center justify-center gap-2 py-16 text-sm text-slate-300">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {label}
    </p>
  )
}

function PdfView({ bytes }) {
  const holder = useRef(null)
  const [state, setState] = useState({ loading: true, error: '', pages: 0 })

  useEffect(() => {
    let cancelled = false
    let task = null
    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
        task = pdfjs.getDocument({ data: bytes.slice() })
        const doc = await task.promise
        if (cancelled) return
        setState({ loading: false, error: '', pages: doc.numPages })
        const width = Math.min(holder.current?.clientWidth || window.innerWidth, 1000)
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        for (let number = 1; number <= doc.numPages && !cancelled; number += 1) {
          const page = await doc.getPage(number)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: (width / base.width) * ratio })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          canvas.className = 'mx-auto mb-3 block w-full rounded-lg bg-white shadow-lg'
          canvas.setAttribute('aria-label', `Page ${number}`)
          holder.current?.append(canvas)
          await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
        }
      } catch (error) {
        if (!cancelled) setState({ loading: false, error: error?.message || 'This PDF could not be opened.', pages: 0 })
      }
    })()
    return () => {
      cancelled = true
      task?.destroy()
    }
  }, [bytes])

  return (
    <>
      {state.loading && <Loading />}
      {state.error && <Message>{state.error}</Message>}
      {state.pages > 0 && <p className="mb-2 text-center text-[11px] text-slate-400">{state.pages} page{state.pages === 1 ? '' : 's'} · pinch to zoom</p>}
      <div ref={holder} className="mx-auto max-w-[1000px]" />
    </>
  )
}

function DocxView({ bytes }) {
  const [state, setState] = useState({ loading: true, error: '', html: '' })
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [{ default: mammoth }, { default: DOMPurify }] = await Promise.all([import('mammoth'), import('dompurify')])
        const result = await mammoth.convertToHtml({ arrayBuffer: bytes.slice().buffer })
        const html = DOMPurify.sanitize(result.value, { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] })
        if (!cancelled) setState({ loading: false, error: '', html })
      } catch (error) {
        if (!cancelled) setState({ loading: false, error: error?.message || 'This Word file could not be opened.', html: '' })
      }
    })()
    return () => { cancelled = true }
  }, [bytes])

  if (state.loading) return <Loading />
  if (state.error) return <Message>{state.error}</Message>
  if (!state.html.trim()) return <Message>This Word file has no text to show.</Message>
  // eslint-disable-next-line react/no-danger -- cleaned by DOMPurify above
  return <div className="doc-view mx-auto max-w-3xl rounded-2xl bg-white p-5 text-slate-800 shadow-lg" dangerouslySetInnerHTML={{ __html: state.html }} />
}

const cellText = (value) => {
  if (value == null) return ''
  if (value instanceof Date) return value.toLocaleDateString('en-PH')
  if (typeof value === 'object') {
    if ('result' in value) return cellText(value.result)
    if ('text' in value) return String(value.text)
    if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join('')
    if ('error' in value) return String(value.error)
    return ''
  }
  return String(value)
}

function XlsxView({ bytes }) {
  const [state, setState] = useState({ loading: true, error: '', sheets: [] })
  const [active, setActive] = useState(0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { default: ExcelJS } = await import('exceljs')
        const workbook = new ExcelJS.Workbook()
        await workbook.xlsx.load(bytes.slice().buffer)
        const sheets = workbook.worksheets.map((sheet) => {
          const columns = Math.min(sheet.actualColumnCount || sheet.columnCount || 0, MAX_COLUMNS)
          const rows = []
          sheet.eachRow({ includeEmpty: false }, (row) => {
            if (rows.length >= MAX_ROWS) return
            const cells = []
            for (let column = 1; column <= columns; column += 1) cells.push(cellText(row.getCell(column).value))
            rows.push(cells)
          })
          return { name: sheet.name, rows, cut: sheet.actualRowCount > MAX_ROWS || (sheet.actualColumnCount || 0) > MAX_COLUMNS }
        })
        if (!cancelled) setState({ loading: false, error: '', sheets })
      } catch (error) {
        if (!cancelled) setState({ loading: false, error: error?.message || 'This Excel file could not be opened.', sheets: [] })
      }
    })()
    return () => { cancelled = true }
  }, [bytes])

  if (state.loading) return <Loading />
  if (state.error) return <Message>{state.error}</Message>
  const sheet = state.sheets[active]
  if (!sheet) return <Message>This Excel file has no sheets.</Message>

  return (
    <div className="mx-auto max-w-5xl">
      {state.sheets.length > 1 && (
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {state.sheets.map((item, index) => (
            <button key={item.name} type="button" onClick={() => setActive(index)}
              className={cx('shrink-0 rounded-full px-3 py-1 text-xs font-medium',
                index === active ? 'bg-gold-400 text-brand-950' : 'bg-white/10 text-slate-200')}>
              {item.name}
            </button>
          ))}
        </div>
      )}
      {sheet.rows.length === 0 ? <Message>This sheet is empty.</Message> : (
        <div className="overflow-auto rounded-xl bg-white shadow-lg">
          <table className="min-w-full border-collapse text-xs text-slate-800">
            <tbody>
              {sheet.rows.map((cells, rowIndex) => (
                <tr key={rowIndex} className={rowIndex === 0 ? 'bg-slate-100 font-semibold' : 'odd:bg-white even:bg-slate-50'}>
                  {cells.map((text, columnIndex) => (
                    <td key={columnIndex} className="whitespace-nowrap border border-slate-200 px-2 py-1.5">{text}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sheet.cut && <p className="mt-2 text-center text-[11px] text-slate-400">Showing the first {MAX_ROWS} rows and {MAX_COLUMNS} columns. Download the file to see everything.</p>}
    </div>
  )
}

function TextView({ bytes }) {
  const text = new TextDecoder().decode(bytes)
  return <pre className="mx-auto max-w-3xl whitespace-pre-wrap break-words rounded-2xl bg-white p-5 font-sans text-sm leading-relaxed text-slate-800 shadow-lg">{text}</pre>
}

// file: { name, contentType, url, bytes } (url is a blob: URL of the same bytes).
export default function FileViewer({ file, onClose }) {
  useEffect(() => {
    if (!file) return undefined
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [file, onClose])

  if (!file) return null
  const type = file.contentType || ''

  const download = () => {
    const link = document.createElement('a')
    link.href = file.url
    link.download = file.name
    link.click()
  }

  let body
  if (type.startsWith('image/')) {
    body = <img src={file.url} alt={file.name} className="mx-auto max-h-full max-w-full rounded-xl object-contain" />
  } else if (type === 'application/pdf') {
    body = <PdfView bytes={file.bytes} />
  } else if (type === DOCX) {
    body = <DocxView bytes={file.bytes} />
  } else if (type === XLSX) {
    body = <XlsxView bytes={file.bytes} />
  } else if (type === 'text/plain') {
    body = <TextView bytes={file.bytes} />
  } else {
    body = (
      <div className="py-16 text-center">
        <FileText className="mx-auto size-10 text-slate-500" aria-hidden="true" />
        <p className="mt-3 text-sm text-slate-300">This older file type can&apos;t be shown in the app.</p>
        <button type="button" onClick={download} className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-400 px-4 py-2 text-sm font-semibold text-brand-950">
          <Download className="size-4" /> Download to open
        </button>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950" role="dialog" aria-modal="true" aria-label={file.name}>
      <div className="flex items-center gap-2 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</p>
        <button type="button" onClick={download} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Download">
          <Download className="size-5" />
        </button>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close">
          <X className="size-5" />
        </button>
      </div>
      <div className={cx('flex-1 overflow-auto px-3 pb-[var(--bottom-clear)]', type.startsWith('image/') && 'flex items-center justify-center')}>
        {body}
      </div>
    </div>
  )
}
