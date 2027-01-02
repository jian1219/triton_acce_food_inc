import { useEffect, useRef, useState } from 'react'
import { Download, Megaphone, Plus, Trash2, X } from 'lucide-react'
import {
	createTafiAdminAnnouncement,
	deleteTafiAdminAnnouncement,
	getTafiAdminAnnouncementAttachment,
	listTafiAdminAnnouncements
} from '../../lib/supabase'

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

function getLocalDateTimeValue(value = new Date()) {
	const localDate = new Date(value.getTime() - value.getTimezoneOffset() * 60000)
	return localDate.toISOString().slice(0, 16)
}

function formatPublishAt(value) {
	const timestamp = new Date(value)
	if (Number.isNaN(timestamp.getTime())) return 'Invalid publish date'
	return new Intl.DateTimeFormat('en-PH', {
		dateStyle: 'medium',
		timeStyle: 'short'
	}).format(timestamp)
}

function readFileAsBase64(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => {
			if (typeof reader.result !== 'string') {
				reject(new Error('Unable to read the selected attachment.'))
				return
			}
			const separatorIndex = reader.result.indexOf(',')
			if (separatorIndex < 0) {
				reject(new Error('Unable to read the selected attachment.'))
				return
			}
			resolve(reader.result.slice(separatorIndex + 1))
		}
		reader.onerror = () => reject(reader.error ?? new Error('Unable to read the selected attachment.'))
		reader.readAsDataURL(file)
	})
}

function downloadBase64File(file) {
	const binary = window.atob(file.file_base64)
	const bytes = new Uint8Array(binary.length)
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index)
	}
	const objectUrl = window.URL.createObjectURL(
		new Blob([bytes], { type: file.content_type })
	)
	const link = document.createElement('a')
	link.href = objectUrl
	link.download = file.file_name
	document.body.append(link)
	link.click()
	link.remove()
	window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000)
}

export default function TafiConnectAnnouncement({ sessionToken }) {
	const [announcements, setAnnouncements] = useState([])
	const [body, setBody] = useState('')
	const [attachment, setAttachment] = useState(null)
	const [publishAt, setPublishAt] = useState(() => getLocalDateTimeValue())
	const [isLoading, setIsLoading] = useState(true)
	const [isSaving, setIsSaving] = useState(false)
	const [deletingId, setDeletingId] = useState(null)
	const [announcementPendingDelete, setAnnouncementPendingDelete] = useState(null)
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

		const loadAnnouncements = async () => {
			const { data, error } = await listTafiAdminAnnouncements(sessionToken)
			if (!isCurrent) return
			if (error) {
				setLoadError(error.message)
				setAnnouncements([])
			} else {
				setAnnouncements(data ?? [])
			}
			setIsLoading(false)
		}

		loadAnnouncements()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, refreshKey])

	const handleAttachmentChange = (event) => {
		const file = event.target.files?.[0] ?? null
		setFormError('')
		setFormMessage('')
		if (!file) {
			setAttachment(null)
			return
		}
		if (!supportedContentTypes.has(file.type)) {
			setAttachment(null)
			event.target.value = ''
			setFormError('Choose a PDF, Word, Excel, text, JPEG, PNG, or WebP file.')
			return
		}
		if (file.size > maxAttachmentBytes) {
			setAttachment(null)
			event.target.value = ''
			setFormError('Attachments must be 20 MB or smaller.')
			return
		}
		if (file.name.length > 255) {
			setAttachment(null)
			event.target.value = ''
			setFormError('The attachment name must be 255 characters or fewer.')
			return
		}
		setAttachment(file)
	}

	const submitAnnouncement = async (event) => {
		event.preventDefault()
		setFormError('')
		setFormMessage('')

		if (!body.trim() && !attachment) {
			setFormError('Enter announcement text or choose an image/file.')
			return
		}
		if (!publishAt || Number.isNaN(new Date(publishAt).getTime())) {
			setFormError('Choose a valid publish date and time.')
			return
		}

		setIsSaving(true)
		try {
			const attachmentBase64 = attachment
				? await readFileAsBase64(attachment)
				: null
			const { error } = await createTafiAdminAnnouncement(sessionToken, {
				body: body.trim() || null,
				attachmentName: attachment?.name ?? null,
				attachmentContentType: attachment?.type ?? null,
				attachmentBase64,
				publishAt: new Date(publishAt).toISOString()
			})
			if (error) {
				setFormError(error.message)
				return
			}

			setBody('')
			setAttachment(null)
			setPublishAt(getLocalDateTimeValue())
			setFormMessage('Announcement saved.')
			composerDialogRef.current?.close()
			setIsLoading(true)
			setLoadError('')
			setRefreshKey((current) => current + 1)
			if (attachmentInputRef.current) attachmentInputRef.current.value = ''
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'Unable to read the selected attachment.')
		} finally {
			setIsSaving(false)
		}
	}

	const downloadAttachment = async (announcement) => {
		setDownloadingId(announcement.announcement_id)
		setLoadError('')
		const { data, error } = await getTafiAdminAnnouncementAttachment(
			sessionToken,
			announcement.announcement_id
		)
		setDownloadingId(null)
		if (error) {
			setLoadError(error.message)
			return
		}
		const file = data?.[0]
		if (!file?.file_base64) {
			setLoadError('The attachment was not found.')
			return
		}
		downloadBase64File(file)
	}

	const openDeleteDialog = (announcement) => {
		setAnnouncementPendingDelete(announcement)
		setDeleteError('')
		setLoadError('')
		deleteDialogRef.current?.showModal()
	}

	const removeAnnouncement = async () => {
		if (!announcementPendingDelete || deletingId) return
		const announcement = announcementPendingDelete
		setDeletingId(announcement.announcement_id)
		setLoadError('')
		setDeleteError('')
		const { error } = await deleteTafiAdminAnnouncement(
			sessionToken,
			announcement.announcement_id
		)
		setDeletingId(null)
		if (error) {
			setDeleteError(error.message)
			setLoadError(error.message)
			return
		}
		setIsLoading(true)
		setRefreshKey((current) => current + 1)
		deleteDialogRef.current?.close()
	}

	const clearAttachment = () => {
		setAttachment(null)
		if (attachmentInputRef.current) attachmentInputRef.current.value = ''
	}

	const openComposer = () => {
		setFormError('')
		setFormMessage('')
		composerDialogRef.current?.showModal()
	}

	return (
		<div className="tafi-announcement-workspace">
			<header className="tafi-announcement-page-header">
				<div>
					<p className="tafi-announcement-eyebrow"><Megaphone size={15} aria-hidden="true" /> TAFI Connect</p>
					<h2>Announcements</h2>
					<p>Share important updates with employees in the TAFI Connect app and the Branch Admin, Store Manager and Employee phone apps.</p>
				</div>
				<button data-write type="button" className="tafi-announcement-new-post" onClick={openComposer}>
					<Plus size={18} aria-hidden="true" />
					New post
				</button>
			</header>

			{formMessage && <p className="tafi-announcement-success" role="status">{formMessage}</p>}

			<section className="employee-detail-panel tafi-announcement-posts-panel">
				<div className="tafi-announcement-posts-heading">
					<div>
						<h3>Recent posts</h3>
						<p>Manage scheduled announcements and updates shared with employees.</p>
					</div>
					{!isLoading && <span className="tafi-announcement-count">{announcements.length} {announcements.length === 1 ? 'post' : 'posts'}</span>}
				</div>
				{loadError && <p className="add-employee-error" role="alert">{loadError}</p>}
				{isLoading ? (
					<p className="tafi-announcement-loading" role="status">Loading announcements…</p>
				) : announcements.length === 0 ? (
					<div className="tafi-announcement-empty">
						<span className="tafi-announcement-empty-icon"><Megaphone size={22} aria-hidden="true" /></span>
						<h4>No announcements yet</h4>
						<p>Your posts will appear here after you publish or schedule them.</p>
						<button data-write type="button" className="tafi-announcement-empty-action" onClick={openComposer}>
							<Plus size={16} aria-hidden="true" />
							Create your first post
						</button>
					</div>
				) : (
					<div className="tafi-announcement-list">
						{announcements.map((announcement) => {
							const isScheduled = !announcement.is_published
							return (
								<article className="tafi-announcement-card" key={announcement.announcement_id}>
									<div className="tafi-announcement-card-heading">
										<div className="tafi-announcement-card-meta">
											<strong className={`tafi-announcement-status ${isScheduled ? 'is-scheduled' : 'is-published'}`}>
												{isScheduled ? 'Scheduled' : 'Published'}
											</strong>
											<time dateTime={announcement.publish_at}>{formatPublishAt(announcement.publish_at)}</time>
										</div>
									</div>
									{announcement.body && <p>{announcement.body}</p>}
									{announcement.attachment_name && (
										<div className="tafi-announcement-card-attachment">
											<span className="tafi-announcement-attachment-name">{announcement.attachment_name}</span>
											<button
												type="button"
												className="tafi-announcement-download"
												disabled={downloadingId === announcement.announcement_id}
												onClick={() => downloadAttachment(announcement)}
											>
												<Download size={16} aria-hidden="true" />
												{downloadingId === announcement.announcement_id ? 'Loading…' : 'Download'}
											</button>
										</div>
									)}
									<div className="tafi-announcement-card-actions">
										<button data-write
											type="button"
											className="tafi-announcement-delete"
											disabled={deletingId === announcement.announcement_id}
											onClick={() => openDeleteDialog(announcement)}
										>
											<Trash2 size={16} aria-hidden="true" />
											{deletingId === announcement.announcement_id ? 'Deleting…' : 'Delete'}
										</button>
									</div>
								</article>
							)
						})}
					</div>
				)}
			</section>

			<dialog
				ref={composerDialogRef}
				className="tafi-announcement-dialog"
				aria-labelledby="tafi-announcement-dialog-title"
			>
				<div className="tafi-announcement-dialog-heading">
					<div>
						<p className="tafi-announcement-eyebrow"><Megaphone size={15} aria-hidden="true" /> Create a post</p>
						<h3 id="tafi-announcement-dialog-title">New announcement</h3>
						<p>Write your update and choose when it should reach employees. When it is published, Branch Admins, Store Managers and Employees get a phone notification.</p>
					</div>
					<button
						type="button"
						className="tafi-announcement-dialog-close"
						aria-label="Close new announcement"
						onClick={() => composerDialogRef.current?.close()}
					>
						<X size={19} aria-hidden="true" />
					</button>
				</div>
				<form className="tafi-announcement-form fm-theme" onSubmit={submitAnnouncement}>
					<label className="tafi-announcement-body">
						<span>Announcement text</span>
						<textarea
							rows="5"
							maxLength={10000}
							value={body}
							onChange={(event) => {
								setBody(event.target.value)
								setFormError('')
								setFormMessage('')
							}}
							placeholder="Write an announcement for employees..."
						/>
					</label>
					<label>
						<span>Image or file <small>(optional)</small></span>
						<input
							ref={attachmentInputRef}
							type="file"
							accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp"
							onChange={handleAttachmentChange}
						/>
						<small>PDF, Word, Excel, text, JPEG, PNG, or WebP. Maximum 20 MB.</small>
					</label>
					<label>
						<span>Publish date and time</span>
						<input
							type="datetime-local"
							required
							value={publishAt}
							onChange={(event) => {
								setPublishAt(event.target.value)
								setFormError('')
								setFormMessage('')
							}}
						/>
						<small>Future posts appear in the employee app at this time.</small>
					</label>
					{attachment && (
						<p className="tafi-announcement-selected-file">
							{attachment.name} ({(attachment.size / (1024 * 1024)).toFixed(1)} MB)
							<button
								type="button"
								className="tafi-announcement-clear-file"
								onClick={clearAttachment}
							>
								Remove
							</button>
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
							{isSaving ? 'Saving…' : 'Publish announcement'}
						</button>
					</div>
				</form>
			</dialog>

			<dialog
				ref={deleteDialogRef}
				className="tafi-announcement-dialog tafi-announcement-delete-dialog"
				aria-labelledby="tafi-announcement-delete-title"
				onClose={() => setAnnouncementPendingDelete(null)}
				onCancel={(event) => {
					if (deletingId) event.preventDefault()
				}}
			>
				<div className="tafi-announcement-delete-content">
					<span className="tafi-announcement-delete-icon"><Trash2 size={20} aria-hidden="true" /></span>
					<div>
						<h3 id="tafi-announcement-delete-title">Delete this announcement?</h3>
						<p>This post will be permanently removed from TAFI Connect. This action cannot be undone.</p>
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
						disabled={!announcementPendingDelete || Boolean(deletingId)}
						onClick={removeAnnouncement}
					>
						<Trash2 size={16} aria-hidden="true" />
						{deletingId ? 'Deleting…' : 'Delete post'}
					</button>
				</div>
			</dialog>
		</div>
	)
}