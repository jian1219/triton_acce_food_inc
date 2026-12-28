import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, Eye, Image, Upload, X } from 'lucide-react'
import {
  getBranchCRJReceiptImage,
  listBranchCRJReceiptUploads,
  uploadBranchCRJReceiptImage
} from '../../lib/supabase'

const branchCRJReceiptsUploadApi = {
  getBranchCRJReceiptImage,
  listBranchCRJReceiptUploads,
  uploadBranchCRJReceiptImage
}

const maxImageSizeBytes = 20 * 1024 * 1024
const supportedImageTypes = ['image/jpeg', 'image/png', 'image/webp']

const getManilaDateKey = () => {
  const dateParts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date())
  const dateValues = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]))
  return `${dateValues.year}-${dateValues.month}-${dateValues.day}`
}

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})

const formatFileSize = (size) => (
  size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`
)

const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => {
    const result = reader.result
    if (typeof result !== 'string') {
      reject(new Error(`Unable to read ${file.name}.`))
      return
    }
    resolve(result.slice(result.indexOf(',') + 1))
  }
  reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`))
  reader.readAsDataURL(file)
})

export default function BranchCRJReceiptsUpload({
  branchName = 'Branch',
  branchAdmin,
  api = branchCRJReceiptsUploadApi
}) {
  const sessionToken = branchAdmin?.session_token
  const branchId = branchAdmin?.branch_id ?? ''
  const fileInputRef = useRef(null)
  const [receiptDate, setReceiptDate] = useState(getManilaDateKey)
  const [selectedFiles, setSelectedFiles] = useState([])
  const [receipts, setReceipts] = useState([])
  const [preview, setPreview] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [loadingPreviewId, setLoadingPreviewId] = useState('')

  const loadReceipts = useCallback(async () => {
    if (!sessionToken) {
      setError('Your Branch Admin session is missing. Sign out and sign in again to continue.')
      setStatus('error')
      return false
    }

    const result = await api.listBranchCRJReceiptUploads(sessionToken)
    if (result.error) {
      setError(result.error.message)
      setStatus('error')
      return false
    }

    setReceipts(result.data ?? [])
    setError('')
    setStatus('ready')
    return true
  }, [api, sessionToken])

  useEffect(() => {
    let isCurrent = true
    const load = async () => {
      if (!sessionToken) {
        setError('Your Branch Admin session is missing. Sign out and sign in again to continue.')
        setStatus('error')
        return
      }

      const result = await api.listBranchCRJReceiptUploads(sessionToken)
      if (!isCurrent) return
      if (result.error) {
        setError(result.error.message)
        setStatus('error')
        return
      }
      setReceipts(result.data ?? [])
      setError('')
      setStatus('ready')
    }

    load()
    return () => {
      isCurrent = false
    }
  }, [api, sessionToken])

  const handleFilesChange = (event) => {
    setSelectedFiles(Array.from(event.target.files ?? []))
    setError('')
    setMessage('')
  }

  const handleFilesDrop = (event) => {
    event.preventDefault()
    setIsDragging(false)
    setSelectedFiles(Array.from(event.dataTransfer.files ?? []))
    setError('')
    setMessage('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!receiptDate) {
      setError('Select the receipt date.')
      return
    }
    if (selectedFiles.length === 0) {
      setError('Choose one or more receipt images to upload.')
      return
    }

    const invalidFile = selectedFiles.find((file) => (
      !supportedImageTypes.includes(file.type) || file.size > maxImageSizeBytes
    ))
    if (invalidFile) {
      setError(
        !supportedImageTypes.includes(invalidFile.type)
          ? `${invalidFile.name} is not a supported image. Use JPEG, PNG, or WebP.`
          : `${invalidFile.name} is larger than the 20 MB limit.`
      )
      return
    }

    setIsSaving(true)
    const uploadedFileCount = selectedFiles.length
    for (const [fileIndex, file] of selectedFiles.entries()) {
      let fileBase64
      try {
        fileBase64 = await readFileAsBase64(file)
      } catch (readError) {
        const uploadedCount = fileIndex > 0 ? `${fileIndex} image(s) were uploaded first. ` : ''
        setError(`${uploadedCount}${readError.message}`)
        setIsSaving(false)
        return
      }

      const result = await api.uploadBranchCRJReceiptImage(sessionToken, {
        receiptDate,
        fileName: file.name,
        contentType: file.type,
        fileBase64
      })
      if (result.error) {
        const uploadedCount = fileIndex > 0 ? `${fileIndex} image(s) were uploaded first. ` : ''
        setError(`${uploadedCount}Could not upload ${file.name}: ${result.error.message}`)
        setIsSaving(false)
        return
      }
    }

    setIsSaving(false)
    setSelectedFiles([])
    if (fileInputRef.current) fileInputRef.current.value = ''

    const didRefresh = await loadReceipts()
    if (!didRefresh) {
      setMessage('Images uploaded, but the receipt list could not be refreshed.')
      return
    }
    setMessage(`${uploadedFileCount} ${uploadedFileCount === 1 ? 'image' : 'images'} uploaded for ${formatDate(receiptDate)}.`)
  }

  const handleViewImage = async (receipt) => {
    setError('')
    setLoadingPreviewId(receipt.receipt_id)
    const result = await api.getBranchCRJReceiptImage(sessionToken, receipt.receipt_id)
    setLoadingPreviewId('')
    if (result.error) {
      setError(result.error.message)
      return
    }

    const image = result.data?.[0]
    if (!image?.file_base64) {
      setError('The receipt image could not be found.')
      return
    }
    setPreview(image)
  }

  return (
    <section className="branch-cdj-page branch-crj-receipts">
      <header className="branch-cash-advance-header branch-crj-receipts-header">
        <div>
          <p className="employee-info-eyebrow">{branchName} · Sales records</p>
          <h3>CRJ Receipts Upload</h3>
          <p className="employee-info-description">
            Keep your daily receipt images organized and easy to review.
          </p>
        </div>
        <div className="branch-crj-receipts-count">
          <Image size={18} aria-hidden="true" />
          <span><strong>{receipts.length}</strong> uploaded</span>
        </div>
      </header>

      {status === 'loading' && (
        <p className="branch-crj-receipts-loading" role="status">Loading receipt images…</p>
      )}
      {error && <p className="branch-crj-receipts-alert" role="alert">{error}</p>}
      {message && <p className="branch-crj-receipts-success" role="status">{message}</p>}

      <div data-part="crj-upload#add" className="branch-crj-upload-card">
        <div className="branch-crj-card-heading">
          <span className="branch-crj-heading-icon"><Upload size={19} aria-hidden="true" /></span>
          <div>
            <h4>Add receipt images</h4>
            <p>Choose the business date, then add one or more images.</p>
          </div>
        </div>
        <form className="branch-crj-upload-form fm-theme fm-card" onSubmit={handleSubmit}>
          <label className="branch-crj-date-field">
            <span>Receipt date</span>
            <span className="branch-crj-date-input">
              <CalendarDays size={17} aria-hidden="true" />
            <input
              type="date"
              value={receiptDate}
              onChange={(event) => setReceiptDate(event.target.value)}
              required
            />
            </span>
          </label>
          <label
            className={`branch-crj-dropzone${isDragging ? ' is-dragging' : ''}${selectedFiles.length ? ' has-files' : ''}`}
            onDragOver={(event) => {
              event.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleFilesDrop}
          >
            <span className="branch-crj-dropzone-icon"><Image size={22} aria-hidden="true" /></span>
            <span className="branch-crj-dropzone-title">
              {selectedFiles.length ? 'Add or replace selected images' : 'Drop receipt images here'}
            </span>
            <span className="branch-crj-dropzone-subtitle">or click to browse · JPEG, PNG, WebP · up to 20 MB each</span>
            <input
              ref={fileInputRef}
              className="branch-crj-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFilesChange}
              disabled={isSaving}
              required
            />
          </label>
          {selectedFiles.length > 0 && (
            <div className="branch-crj-selected-files" aria-live="polite">
              <strong>{selectedFiles.length} {selectedFiles.length === 1 ? 'image' : 'images'} selected</strong>
              <ul>
                {selectedFiles.map((file, index) => (
                  <li key={`${file.name}-${file.lastModified}-${index}`}>
                    <Image size={15} aria-hidden="true" />
                    <span title={file.name}>{file.name}</span>
                    <small>{formatFileSize(file.size)}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="branch-crj-upload-actions">
            <span>Images will be saved to {branchName}.</span>
            <button type="submit" disabled={isSaving || status !== 'ready'}>
              <Upload size={17} aria-hidden="true" />
              {isSaving ? 'Uploading…' : `Upload ${selectedFiles.length || ''} ${selectedFiles.length === 1 ? 'image' : 'images'}`}
            </button>
          </div>
        </form>
      </div>

      {preview && (
        <div
          className="branch-crj-preview-backdrop"
          role="presentation"
          onClick={() => setPreview(null)}
        >
          <div
            className="branch-crj-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Receipt image preview"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="branch-crj-preview-heading">
              <div>
                <h4>{preview.file_name}</h4>
                <p>{formatDate(preview.receipt_date)} <span>·</span> {branchName}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                aria-label="Close receipt image"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            <div className="branch-crj-preview-image">
              <img
                src={`data:${preview.content_type};base64,${preview.file_base64}`}
                alt={`CRJ receipt for ${formatDate(preview.receipt_date)}`}
              />
            </div>
          </div>
        </div>
      )}

      <div data-part="crj-upload#history" className="branch-crj-gallery">
        <div className="branch-crj-gallery-heading">
          <div>
            <h4>Receipt image history</h4>
            <p>Your uploaded receipts, newest dates first.</p>
          </div>
          <span>{receipts.length} {receipts.length === 1 ? 'image' : 'images'}</span>
        </div>
        {receipts.length > 0 ? (
          <div className="branch-crj-receipt-grid">
            {receipts.map((receipt) => (
              <article className="branch-crj-receipt-card" key={receipt.receipt_id}>
                <div className="branch-crj-receipt-card-top">
                  <span className="branch-crj-receipt-icon"><Image size={20} aria-hidden="true" /></span>
                  <span className="branch-crj-date-badge">
                    <CalendarDays size={13} aria-hidden="true" />
                    {formatDate(receipt.receipt_date)}
                  </span>
                </div>
                <h5 title={receipt.file_name}>{receipt.file_name}</h5>
                <p className="branch-crj-branch-id">
                  <span>Branch ID</span>
                  <strong title={receipt.branch_id || branchId}>{receipt.branch_id || branchId}</strong>
                </p>
                <button
                  type="button"
                  className="branch-crj-view-button"
                  onClick={() => handleViewImage(receipt)}
                  disabled={loadingPreviewId === receipt.receipt_id}
                  aria-label={`View ${receipt.file_name}`}
                >
                  <Eye size={16} aria-hidden="true" />
                  {loadingPreviewId === receipt.receipt_id ? 'Loading image…' : 'View image'}
                </button>
              </article>
            ))}
          </div>
        ) : status === 'ready' ? (
          <div className="branch-crj-empty-state">
            <span><Image size={25} aria-hidden="true" /></span>
            <strong>No receipt images yet</strong>
            <p>Upload your first receipt image using the form above.</p>
          </div>
        ) : null}
      </div>
    </section>
  )
}
