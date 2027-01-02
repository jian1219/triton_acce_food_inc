import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Plus, Trash2, X } from 'lucide-react'
import {
	createTafiAdminMemo,
	deleteTafiAdminMemo,
	getTafiAdminMemoAttachment,
	listTafiAdminMemos
} from '../../lib/supabase'

// TAFI Connect > Memo. Memos posted here show in every phone app's menu (TAFI Admin, Branch Admin,
// Store Manager, Employee), and Branch Admins, Store Managers and Employees get a phone notification
// (migration 20261218370000_tafi_memos).

const maxAttachmentBytes = 20 * 1024 * 1024
const supportedContentTypes = new Set([
	'application/pdf',
	'application/msword',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'image/jpeg',
	'image/png',
	'image/webp',
	'text/plain'
])

function formatPostedAt(value) {
	const timestamp = new Date(value)
	if (Number.isNaN(timestamp.getTime())) return ''
	return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
}

function readFileAsBase64(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => {
			const result = typeof reader.result === 'string' ? reader.result : ''
			const separatorIndex = result.indexOf(',')
			if (separatorIndex < 0) {
				reject(new Error('Unable to read the selected file.'))
				return
			}
			resolve(result.slice(separatorIndex + 1))
		}
		reader.onerror = () => reject(reader.error ?? new Error('Unable to read the selected file.'))
		reader.readAsDataURL(file)
	})
}

function downloadBase64File(file) {
	const bytes = Uint8Array.from(window.atob(file.file_base64), (char) => char.charCodeAt(0))
	const objectUrl = window.URL.createObjectURL(new Blob([bytes], { type: file.content_type }))
	const link = document.createElement('a')
	link.href = objectUrl
	link.download = file.file_name
	document.body.append(link)
	link.click()
	link.remove()
	window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000)
}

export default function TafiConnectMemo({ sessionToken }) {
	const [memos, setMemos] = useState([])
	const [subject, setSubject] = useState('')
	const [body, setBody] = useState('')
	const [attachment, setAttachment] = useState(null)
	const [isLoading, setIsLoading] = useState(true)
	const [isSaving, setIsSaving] = useState(false)
	const [deletingId, setDeletingId] = useState(null)
	const [memoPendingDelete, setMemoPendingDelete] = useState(null)
	const [downloadingId, setDownloadingId] = useState(null)
	const [refreshKey, setRefreshKey] = useState(0)
	const [loadError, setLoadError] = useState('')
	const [deleteError, setDeleteError] = useState('')
	const [formError, setFormError] = useState('')
	const [formMessage, setFormMessage] = useState('')
	const attachmentInputRef = useRef(null)
	const composerDialogRef = useRef(null)
	const deleteDialogRef = useRef(null)

	useEffect(() => {
		let isCurrent = true
		listTafiAdminMemos(sessionToken).then(({ data, error }) => {
			if (!isCurrent) return
			if (error) {
				setLoadError(error.message)
				setMemos([])
			} else {
				setMemos(data ?? [])
			}
			setIsLoading(false)
		})
		return () => {
			isCurrent = false
		}
	}, [sessionToken, refreshKey])

	const reload = () => {
		setIsLoading(true)
		setLoadError('')
		setRefreshKey((current) => current + 1)
	}

	const clearAttachment = () => {
		setAttachment(null)
		if (attachmentInputRef.current) attachmentInputRef.current.value = ''
	}

	const handleAttachmentChange = (event) => {
		const file = event.target.files?.[0] ?? null
		setFormError('')
		if (!file) {
			setAttachment(null)
			return
		}
		const problem = !supportedContentTypes.has(file.type)
			? 'Choose a PDF, Word, Excel, text, JPEG, PNG, or WebP file.'
			: file.size > maxAttachmentBytes
				? 'Files must be 20 MB or smaller.'
				: file.name.length > 255
					? 'The file name must be 255 characters or fewer.'
					: ''
		if (problem) {
			clearAttachment()
			setFormError(problem)
			return
		}
		setAttachment(file)
	}

	const openComposer = () => {
		setFormError('')
		setFormMessage('')
		composerDialogRef.current?.showModal()
	}

	const submitMemo = async (event) => {
		event.preventDefault()
		setFormError('')
		setFormMessage('')
		if (!subject.trim()) {
			setFormError('Enter the memo subject.')
			return
		}
		if (!body.trim() && !attachment) {
			setFormError('Write the memo or attach its file.')
			return
		}

		setIsSaving(true)
		try {
			const attachmentBase64 = attachment ? await readFileAsBase64(attachment) : null
			const { error } = await createTafiAdminMemo(sessionToken, {
				subject: subject.trim(),
				body: body.trim() || null,
				attachmentName: attachment?.name ?? null,
				attachmentContentType: attachment?.type ?? null,
				attachmentBase64
			})
			if (error) {
				setFormError(error.message)
				return
			}
			setSubject('')
			setBody('')
			clearAttachment()
			setFormMessage('Memo posted. It is now in every phone app, and phones with notifications on were notified.')
			composerDialogRef.current?.close()
			reload()
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'Unable to read the selected file.')
		} finally {
			setIsSaving(false)
		}
	}

	const downloadAttachment = async (memo) => {
		setDownloadingId(memo.memo_id)
		setLoadError('')
		const { data, error } = await getTafiAdminMemoAttachment(sessionToken, memo.memo_id)
		setDownloadingId(null)
		if (error) {
			setLoadError(error.message)
			return
		}
		const file = data?.[0]
		if (!file?.file_base64) {
			setLoadError('The file was not found.')
			return
		}
		downloadBase64File(file)
	}

	const openDeleteDialog = (memo) => {
		setMemoPendingDelete(memo)
		setDeleteError('')
		deleteDialogRef.current?.showModal()
	}

	const removeMemo = async () => {
		if (!memoPendingDelete || deletingId) return
		setDeletingId(memoPendingDelete.memo_id)
		setDeleteError('')
		const { error } = await deleteTafiAdminMemo(sessionToken, memoPendingDelete.memo_id)
		setDeletingId(null)
		if (error) {
			setDeleteError(error.message)
			return
		}
		deleteDialogRef.current?.close()
		reload()
	}

	return (
		<div className="tafi-announcement-workspace">
			<header className="tafi-announcement-page-header">
				<div>
					<p className="tafi-announcement-eyebrow"><FileText size={15} aria-hidden="true" /> TAFI Connect</p>
					<h2>Memo</h2>
					<p>Post official memos to the TAFI Admin, Branch Admin, Store Manager and Employee phone apps. Branch Admins, Store Managers and Employees get a phone notification for each new memo.</p>
				</div>
				<button data-write type="button" className="tafi-announcement-new-post" onClick={openComposer}>
					<Plus size={18} aria-hidden="true" />
					New memo
				</button>
			</header>

			{formMessage && <p className="tafi-announcement-success" role="status">{formMessage}</p>}

			<section className="employee-detail-panel tafi-announcement-posts-panel">
				<div className="tafi-announcement-posts-heading">
					<div>
						<h3>All memos</h3>
						<p>Every memo posted, newest first. Deleting one also removes it from the phone apps.</p>
					</div>
					{!isLoading && <span className="tafi-announcement-count">{memos.length} {memos.length === 1 ? 'memo' : 'memos'}</span>}
				</div>
				{loadError && <p className="add-employee-error" role="alert">{loadError}</p>}
				{isLoading ? (
					<p className="tafi-announcement-loading" role="status">Loading memos…</p>
				) : memos.length === 0 ? (
					<div className="tafi-announcement-empty">
						<span className="tafi-announcement-empty-icon"><FileText size={22} aria-hidden="true" /></span>
						<h4>No memos yet</h4>
						<p>Memos you post will appear here and in the phone apps.</p>
						<button data-write type="button" className="tafi-announcement-empty-action" onClick={openComposer}>
							<Plus size={16} aria-hidden="true" />
							Post your first memo
						</button>
					</div>
				) : (
					<div className="tafi-announcement-list">
						{memos.map((memo) => (
							<article className="tafi-announcement-card" key={memo.memo_id}>
								<div className="tafi-announcement-card-heading">
									<div className="tafi-announcement-card-meta">
										<strong className="tafi-announcement-status is-published">Memo</strong>
										<time dateTime={memo.created_at}>{formatPostedAt(memo.created_at)}</time>
									</div>
								</div>
								<h4 className="tafi-memo-subject">{memo.subject}</h4>
								{memo.body && <p>{memo.body}</p>}
								{memo.attachment_name && (
									<div className="tafi-announcement-card-attachment">
										<span className="tafi-announcement-attachment-name">{memo.attachment_name}</span>
										<button
											type="button"
											className="tafi-announcement-download"
											disabled={downloadingId === memo.memo_id}
											onClick={() => downloadAttachment(memo)}
										>
											<Download size={16} aria-hidden="true" />
											{downloadingId === memo.memo_id ? 'Loading…' : 'Download'}
										</button>
									</div>
								)}
								<div className="tafi-announcement-card-actions">
									<button data-write
										type="button"
										className="tafi-announcement-delete"
										disabled={deletingId === memo.memo_id}
										onClick={() => openDeleteDialog(memo)}
									>
										<Trash2 size={16} aria-hidden="true" />
										{deletingId === memo.memo_id ? 'Deleting…' : 'Delete'}
									</button>
								</div>
							</article>
						))}
					</div>
				)}
			</section>

			<dialog ref={composerDialogRef} className="tafi-announcement-dialog" aria-labelledby="tafi-memo-dialog-title">
				<div className="tafi-announcement-dialog-heading">
					<div>
						<p className="tafi-announcement-eyebrow"><FileText size={15} aria-hidden="true" /> Post a memo</p>
						<h3 id="tafi-memo-dialog-title">New memo</h3>
						<p>The memo is posted right away. It shows in every phone app, and Branch Admins, Store Managers and Employees get a phone notification.</p>
					</div>
					<button
						type="button"
						className="tafi-announcement-dialog-close"
						aria-label="Close new memo"
						onClick={() => composerDialogRef.current?.close()}
					>
						<X size={19} aria-hidden="true" />
					</button>
				</div>
				<form className="tafi-announcement-form fm-theme" onSubmit={submitMemo}>
					<label>
						<span>Subject</span>
						<input
							type="text"
							required
							maxLength={200}
							value={subject}
							onChange={(event) => {
								setSubject(event.target.value)
								setFormError('')
							}}
							placeholder="e.g. Store hours during the holidays"
						/>
					</label>
					<label className="tafi-announcement-body">
						<span>Memo text <small>(optional if you attach the memo file)</small></span>
						<textarea
							rows="7"
							maxLength={20000}
							value={body}
							onChange={(event) => {
								setBody(event.target.value)
								setFormError('')
							}}
							placeholder="Write the memo…"
						/>
					</label>
					<label>
						<span>Memo file <small>(optional)</small></span>
						<input
							ref={attachmentInputRef}
							type="file"
							accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp"
							onChange={handleAttachmentChange}
						/>
						<small>PDF, Word, Excel, text, JPEG, PNG, or WebP. Maximum 20 MB.</small>
					</label>
					{attachment && (
						<p className="tafi-announcement-selected-file">
							{attachment.name} ({(attachment.size / (1024 * 1024)).toFixed(1)} MB)
							<button type="button" className="tafi-announcement-clear-file" onClick={clearAttachment}>Remove</button>
						</p>
					)}
					{formError && <p className="tafi-announcement-form-error" role="alert">{formError}</p>}
					<div className="tafi-announcement-form-actions">
						<button
							type="button"
							className="tafi-announcement-cancel"
							disabled={isSaving}
							onClick={() => composerDialogRef.current?.close()}
						>
							Cancel
						</button>
						<button type="submit" className="tafi-announcement-submit" disabled={isSaving}>
							{isSaving ? 'Posting…' : 'Post memo'}
						</button>
					</div>
				</form>
			</dialog>

			<dialog
				ref={deleteDialogRef}
				className="tafi-announcement-dialog tafi-announcement-delete-dialog"
				aria-labelledby="tafi-memo-delete-title"
				onClose={() => setMemoPendingDelete(null)}
				onCancel={(event) => {
					if (deletingId) event.preventDefault()
				}}
			>
				<div className="tafi-announcement-delete-content">
					<span className="tafi-announcement-delete-icon"><Trash2 size={20} aria-hidden="true" /></span>
					<div>
						<h3 id="tafi-memo-delete-title">Delete this memo?</h3>
						<p>It will be removed from TAFI Connect and from every phone app. This cannot be undone.</p>
					</div>
				</div>
				{deleteError && <p className="tafi-announcement-form-error" role="alert">{deleteError}</p>}
				<div className="tafi-announcement-delete-actions">
					<button
						type="button"
						className="tafi-announcement-cancel"
						disabled={Boolean(deletingId)}
						onClick={() => deleteDialogRef.current?.close()}
					>
						Cancel
					</button>
					<button
						type="button"
						className="tafi-announcement-confirm-delete"
						disabled={!memoPendingDelete || Boolean(deletingId)}
						onClick={removeMemo}
					>
						<Trash2 size={16} aria-hidden="true" />
						{deletingId ? 'Deleting…' : 'Delete memo'}
					</button>
				</div>
			</dialog>
		</div>
	)
}
