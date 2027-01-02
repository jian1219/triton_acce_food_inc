import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, Download, ImagePlus, Pencil, Trash2, X } from 'lucide-react'
import { formatPesoCents, monthLabel } from '../../lib/branchFinance'
import {
  deleteFinanceRoyaltyFeeReceipt,
  getFinanceRoyaltyFeeReceipt,
  listFinanceRoyaltyFeeReceipts
} from '../../lib/supabase'
import { uploadRoyaltyReceiptFiles } from '../../lib/royaltyReceipts'
import { PAYMENT_STATUSES, rateLabel } from '../../lib/tunaRoyalty'

const RECEIPT_PARTS = [
  { value: 'check', label: '20% Check' },
  { value: 'cash', label: '80% Cash' },
  { value: 'other', label: 'Other' }
]
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const partLabel = (value) => RECEIPT_PARTS.find((part) => part.value === value)?.label ?? 'Other'
const statusLabel = (value) => PAYMENT_STATUSES.find((status) => status.value === value)?.label ?? 'Pending'
const formatSize = (size) => (
  size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`
)
const formatDateTime = (value) => (value ? new Date(value).toLocaleString('en-PH', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
}) : '—')

const rejectedFilesMessage = (files) => {
  const rejected = files.filter((file) => !ACCEPTED_TYPES.includes(file.type))
  return rejected.length > 0
    ? `Only JPEG, PNG or WebP images can be uploaded (${rejected.map((file) => file.name).join(', ')}).`
    : ''
}

// Opens the phone or tablet camera directly (on a PC it falls back to choosing a file).
// Camera photos all arrive named like "image.jpg", so each gets a dated name.
function CameraButton({ onFiles, disabled }) {
  const inputRef = useRef(null)
  const handleChange = (event) => {
    const photos = [...(event.target.files ?? [])].map((file, index) => {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
      return new File([file], `receipt-photo-${stamp}${index ? `-${index + 1}` : ''}.${extension}`, { type: file.type })
    })
    event.target.value = ''
    if (photos.length) onFiles(photos)
  }
  return (
    <>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" hidden onChange={handleChange} />
      <button type="button" className="tuna-button" onClick={() => inputRef.current?.click()} disabled={disabled}>
        <Camera size={15} aria-hidden="true" /> Take photo
      </button>
    </>
  )
}

function PartSelect({ value, onChange, disabled }) {
  return (
    <label className="royalty-field">
      <span>Receipt for</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        {RECEIPT_PARTS.map((part) => <option key={part.value} value={part.value}>{part.label}</option>)}
      </select>
    </label>
  )
}

/** Receipt images of a saved billing: upload, view, download and delete. */
export function RoyaltyReceipts({ billingId, sessionToken, onReceiptsChanged = () => {}, onBusyChange = () => {} }) {
  const [receipts, setReceipts] = useState([])
  const [images, setImages] = useState({})
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [uploadPart, setUploadPart] = useState('check')
  const [uploadProgress, setUploadProgress] = useState('')
  const [deletingId, setDeletingId] = useState('')
  const [viewerIndex, setViewerIndex] = useState(-1)
  const fileInputRef = useRef(null)
  const isBusy = Boolean(uploadProgress) || Boolean(deletingId)

  useEffect(() => {
    onBusyChange(isBusy)
  }, [isBusy, onBusyChange])

  const loadReceipts = useCallback(async () => {
    const { data, error: loadError } = await listFinanceRoyaltyFeeReceipts(sessionToken, billingId)
    if (loadError) {
      setError(loadError.message)
      setStatus('error')
      return []
    }
    const loaded = data ?? []
    setReceipts(loaded)
    setStatus('ready')
    return loaded
  }, [sessionToken, billingId])

  useEffect(() => {
    let cancelled = false
    listFinanceRoyaltyFeeReceipts(sessionToken, billingId).then(({ data, error: loadError }) => {
      if (cancelled) return
      if (loadError) {
        setError(loadError.message)
        setStatus('error')
        return
      }
      setReceipts(data ?? [])
      setStatus('ready')
    })
    return () => { cancelled = true }
  }, [sessionToken, billingId])

  // Fetch image data for receipts not shown yet, one at a time.
  useEffect(() => {
    const missing = receipts.filter((receipt) => !images[receipt.receipt_id])
    if (missing.length === 0) return undefined
    let cancelled = false
    ;(async () => {
      for (const receipt of missing) {
        const { data, error: imageError } = await getFinanceRoyaltyFeeReceipt(sessionToken, receipt.receipt_id)
        if (cancelled) return
        const image = data?.[0]
        setImages((current) => ({
          ...current,
          [receipt.receipt_id]: imageError || !image
            ? { error: imageError?.message || 'Image unavailable' }
            : { src: `data:${image.content_type};base64,${image.file_base64}` }
        }))
      }
    })()
    return () => { cancelled = true }
  }, [receipts, images, sessionToken])

  // While the full-screen viewer is open it owns the keyboard, so Escape closes only the viewer.
  useEffect(() => {
    if (viewerIndex < 0) return undefined
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation()
        setViewerIndex(-1)
      }
      if (event.key === 'ArrowRight') setViewerIndex((index) => Math.min(receipts.length - 1, index + 1))
      if (event.key === 'ArrowLeft') setViewerIndex((index) => Math.max(0, index - 1))
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [viewerIndex, receipts.length])

  const uploadFiles = async (fileList) => {
    const files = [...fileList]
    if (files.length === 0) return
    setError('')
    setNotice('')
    const typeError = rejectedFilesMessage(files)
    if (typeError) {
      setError(typeError)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    const part = uploadPart
    const { uploaded, failures } = await uploadRoyaltyReceiptFiles(
      sessionToken,
      billingId,
      files.map((file) => ({ file, part })),
      setUploadProgress
    )
    if (fileInputRef.current) fileInputRef.current.value = ''
    const loaded = await loadReceipts()
    onReceiptsChanged(billingId, loaded.length)
    if (uploaded > 0) setNotice(`${uploaded} receipt${uploaded === 1 ? '' : 's'} added as ${partLabel(part)}.`)
    if (failures.length > 0) setError(`Could not upload ${failures.join('; ')}`)
  }

  const deleteReceipt = async (receipt) => {
    if (!window.confirm(`Delete the receipt “${receipt.file_name}”? This cannot be undone.`)) return
    setDeletingId(receipt.receipt_id)
    setError('')
    setNotice('')
    const { error: deleteError } = await deleteFinanceRoyaltyFeeReceipt(sessionToken, receipt.receipt_id)
    setDeletingId('')
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setViewerIndex(-1)
    const loaded = await loadReceipts()
    onReceiptsChanged(billingId, loaded.length)
    setNotice('Receipt deleted.')
  }

  const viewing = viewerIndex >= 0 ? receipts[viewerIndex] : null
  const viewingImage = viewing ? images[viewing.receipt_id] : null

  return (
    <section className="royalty-receipts" aria-label="Receipts">
      <header className="royalty-receipts-head">
        <div>
          <h4>Receipts · {receipts.length}</h4>
          <p>Deposit slips, check photos and other proof of payment. Click an image to view it.</p>
        </div>
        <div data-write className="royalty-receipts-upload">
          <PartSelect value={uploadPart} onChange={setUploadPart} disabled={isBusy} />
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(',')}
            multiple
            hidden
            onChange={(event) => uploadFiles(event.target.files)}
          />
          <CameraButton onFiles={uploadFiles} disabled={isBusy || status === 'loading'} />
          <button type="button" className="tuna-button primary" onClick={() => fileInputRef.current?.click()} disabled={isBusy || status === 'loading'}>
            <ImagePlus size={15} aria-hidden="true" /> {uploadProgress || 'Add receipt images'}
          </button>
        </div>
      </header>

      {error && <p className="tuna-message is-error" role="alert">{error}</p>}
      {notice && <p className="tuna-message is-success" role="status">{notice}</p>}

      {status === 'loading' ? <p className="tuna-empty">Loading receipts…</p> : receipts.length === 0 ? (
        <p className="tuna-empty">No receipts yet. Add photos of the deposit slip or check as evidence of payment.</p>
      ) : (
        <ul className="royalty-receipt-grid">
          {receipts.map((receipt, index) => {
            const image = images[receipt.receipt_id]
            return (
              <li key={receipt.receipt_id} className="royalty-receipt-card">
                <button type="button" className="royalty-receipt-thumb" onClick={() => setViewerIndex(index)} aria-label={`View ${receipt.file_name}`}>
                  {image?.src ? <img src={image.src} alt={receipt.file_name} loading="lazy" /> : <span>{image?.error ?? 'Loading…'}</span>}
                </button>
                <div className="royalty-receipt-meta">
                  <span className={`royalty-receipt-part is-${receipt.payment_part}`}>{partLabel(receipt.payment_part)}</span>
                  <strong title={receipt.file_name}>{receipt.file_name}</strong>
                  <small>{formatSize(receipt.size_bytes)} · {receipt.uploaded_by_role} · {formatDateTime(receipt.uploaded_at)}</small>
                </div>
                <button data-write
                  type="button"
                  className="royalty-icon-button royalty-receipt-delete"
                  onClick={() => deleteReceipt(receipt)}
                  disabled={isBusy}
                  aria-label={`Delete ${receipt.file_name}`}
                  title="Delete receipt"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {viewing && (
        <div className="royalty-viewer" role="dialog" aria-modal="true" aria-label={viewing.file_name} onMouseDown={(event) => event.target === event.currentTarget && setViewerIndex(-1)}>
          <div className="royalty-viewer-bar">
            <div>
              <strong>{viewing.file_name}</strong>
              <small>{partLabel(viewing.payment_part)} · {viewerIndex + 1} of {receipts.length} · {viewing.uploaded_by_role} · {formatDateTime(viewing.uploaded_at)}</small>
            </div>
            <div className="royalty-viewer-actions">
              {viewingImage?.src && (
                <a className="tuna-button small ghost" href={viewingImage.src} download={viewing.file_name}><Download size={14} aria-hidden="true" /> Download</a>
              )}
              <button data-write type="button" className="tuna-button small danger" onClick={() => deleteReceipt(viewing)} disabled={isBusy}><Trash2 size={14} aria-hidden="true" /> Delete</button>
              <button type="button" className="royalty-icon-button" onClick={() => setViewerIndex(-1)} aria-label="Close image"><X size={18} /></button>
            </div>
          </div>
          <div className="royalty-viewer-stage">
            <button type="button" className="royalty-viewer-nav" onClick={() => setViewerIndex((index) => index - 1)} disabled={viewerIndex === 0} aria-label="Previous receipt"><ChevronLeft size={22} /></button>
            {viewingImage?.src ? <img src={viewingImage.src} alt={viewing.file_name} /> : <p>{viewingImage?.error ?? 'Loading…'}</p>}
            <button type="button" className="royalty-viewer-nav" onClick={() => setViewerIndex((index) => index + 1)} disabled={viewerIndex >= receipts.length - 1} aria-label="Next receipt"><ChevronRight size={22} /></button>
          </div>
        </div>
      )}
    </section>
  )
}

let pendingId = 0

/**
 * Receipt images picked for a billing that is not saved yet. They are kept in the browser and
 * uploaded by the parent right after the billing is saved. `items` is a list of { id, file, part, url }.
 */
export function PendingRoyaltyReceipts({ items, onChange, disabled }) {
  const [part, setPart] = useState('check')
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)
  const itemsRef = useRef(items)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  // Free the preview URLs when the editor closes.
  useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.url)), [])

  const addFiles = (fileList) => {
    const files = [...fileList]
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (files.length === 0) return
    const typeError = rejectedFilesMessage(files)
    setError(typeError)
    if (typeError) return
    onChange([
      ...items,
      ...files.map((file) => {
        pendingId += 1
        return { id: `pending-${pendingId}`, file, part, url: URL.createObjectURL(file) }
      })
    ])
  }

  const removeItem = (item) => {
    URL.revokeObjectURL(item.url)
    onChange(items.filter((current) => current.id !== item.id))
  }

  return (
    <section className="royalty-receipts" aria-label="Receipts">
      <header className="royalty-receipts-head">
        <div>
          <h4>Receipts · {items.length}</h4>
          <p>Deposit slips, check photos and other proof of payment. They are uploaded when you save the billing.</p>
        </div>
        <div className="royalty-receipts-upload">
          <PartSelect value={part} onChange={setPart} disabled={disabled} />
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(',')}
            multiple
            hidden
            onChange={(event) => addFiles(event.target.files)}
          />
          <CameraButton onFiles={addFiles} disabled={disabled} />
          <button type="button" className="tuna-button primary" onClick={() => fileInputRef.current?.click()} disabled={disabled}>
            <ImagePlus size={15} aria-hidden="true" /> Add receipt images
          </button>
        </div>
      </header>

      {error && <p className="tuna-message is-error" role="alert">{error}</p>}

      {items.length === 0 ? (
        <p className="tuna-empty">No receipts added. You can also add them later from the billing details.</p>
      ) : (
        <ul className="royalty-receipt-grid">
          {items.map((item) => (
            <li key={item.id} className="royalty-receipt-card">
              <div className="royalty-receipt-thumb is-static">
                <img src={item.url} alt={item.file.name} />
              </div>
              <div className="royalty-receipt-meta">
                <span className={`royalty-receipt-part is-${item.part}`}>{partLabel(item.part)}</span>
                <strong title={item.file.name}>{item.file.name}</strong>
                <small>{formatSize(item.file.size)} · not uploaded yet</small>
              </div>
              <button
                type="button"
                className="royalty-icon-button royalty-receipt-delete"
                onClick={() => removeItem(item)}
                disabled={disabled}
                aria-label={`Remove ${item.file.name}`}
                title="Remove"
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DetailField({ label, value }) {
  return (
    <div className="royalty-detail-field">
      <span>{label}</span>
      <strong>{value || '—'}</strong>
    </div>
  )
}

function PaymentCard({ title, amount, checkNo, refNo, status, remarks }) {
  return (
    <section className="royalty-detail-payment">
      <header>
        <h4>{title}</h4>
        <span className={`royalty-status is-${status || 'pending'}`}>{statusLabel(status)}</span>
      </header>
      <p className="royalty-detail-amount">{formatPesoCents(amount)}</p>
      <div className="royalty-detail-grid">
        <DetailField label="Check no." value={checkNo} />
        <DetailField label="Ref no." value={refNo} />
        <DetailField label="Remarks" value={remarks} />
      </div>
    </section>
  )
}

export default function RoyaltyBillingDetails({ row, sessionToken, breakdownView, onClose, onEdit, onReceiptsChanged }) {
  const [isBusy, setIsBusy] = useState(false)
  const breakdown = row.breakdown

  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && !isBusy) onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [isBusy, onClose])

  return (
    <div className="royalty-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !isBusy && onClose()}>
      <section className="royalty-modal royalty-details" role="dialog" aria-modal="true" aria-labelledby="royalty-details-title">
        <header className="royalty-modal-head">
          <div>
            <p>Billing details</p>
            <h3 id="royalty-details-title">{monthLabel(row.monthKey)} · {row.branch_name}</h3>
          </div>
          <div className="royalty-details-head-actions">
            <button data-write type="button" className="tuna-button small ghost" onClick={onEdit} disabled={isBusy}>
              <Pencil size={14} aria-hidden="true" /> Edit billing
            </button>
            <button type="button" className="royalty-icon-button" onClick={onClose} disabled={isBusy} aria-label="Close"><X size={18} /></button>
          </div>
        </header>

        <div className="royalty-detail-summary">
          <DetailField label="Subtotal" value={formatPesoCents(breakdown.subtotal)} />
          <DetailField label="Royalty rate" value={rateLabel(row.royalty_rate)} />
          <DetailField label="Royalty fee" value={formatPesoCents(breakdown.royaltyFee)} />
          <DetailField label="Grand total" value={formatPesoCents(breakdown.grandTotal)} />
        </div>

        <div className="royalty-modal-body">
          <div className="royalty-modal-inputs">
            <PaymentCard
              title="20% Check"
              amount={breakdown.totalAmountDue}
              checkNo={row.check_no}
              refNo={row.check_ref_no}
              status={row.check_status}
              remarks={row.check_remarks}
            />
            <PaymentCard
              title="80% Cash"
              amount={breakdown.cash80}
              checkNo={row.cash_check_no}
              refNo={row.cash_ref_no}
              status={row.cash_status}
              remarks={row.cash_remarks}
            />
            <div className="royalty-detail-grid">
              <DetailField label="CRJ net sales" value={formatPesoCents(Math.round((Number(row.crj_net_sales) || 0) * 100))} />
              <DetailField label="CRJ gross sales" value={formatPesoCents(Math.round((Number(row.crj_gross_sales) || 0) * 100))} />
              <DetailField label="Last saved" value={row.updated_by_role ? `${row.updated_by_role} · ${formatDateTime(row.updated_at)}` : ''} />
            </div>
            <DetailField label="Notes" value={row.notes} />
          </div>
          {breakdownView}
        </div>

        <RoyaltyReceipts
          billingId={row.billing_id}
          sessionToken={sessionToken}
          onReceiptsChanged={onReceiptsChanged}
          onBusyChange={setIsBusy}
        />
      </section>
    </div>
  )
}
