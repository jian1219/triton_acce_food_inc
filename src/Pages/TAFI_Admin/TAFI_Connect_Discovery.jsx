import { useEffect, useRef, useState } from 'react'
import { Building2, Compass, Pencil, Plus, Trash2, Users, X } from 'lucide-react'
import {
	createTafiAdminBoardDirector,
	deleteTafiAdminBoardDirector,
	listTafiAdminBoardDirectors,
	updateTafiAdminBoardDirector
} from '../../lib/supabase'

const emptyDirectorForm = {
	name: '',
	position: '',
	description: '',
	displayOrder: '0'
}

const getDirectorInitials = (name) =>
	(name ?? '')
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0].toUpperCase())
		.join('')

export default function TafiConnectDiscovery({ sessionToken }) {
	const [directors, setDirectors] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [isSaving, setIsSaving] = useState(false)
	const [deletingId, setDeletingId] = useState(null)
	const [refreshKey, setRefreshKey] = useState(0)
	const [loadError, setLoadError] = useState('')
	const [formError, setFormError] = useState('')
	const [deleteError, setDeleteError] = useState('')
	const [formMessage, setFormMessage] = useState('')
	const [form, setForm] = useState(emptyDirectorForm)
	const [editingDirectorId, setEditingDirectorId] = useState(null)
	const [directorPendingDelete, setDirectorPendingDelete] = useState(null)
	const formDialogRef = useRef(null)
	const deleteDialogRef = useRef(null)

	useEffect(() => {
		let isCurrent = true

		const loadDirectors = async () => {
			setIsLoading(true)
			setLoadError('')
			const { data, error } = await listTafiAdminBoardDirectors(sessionToken)
			if (!isCurrent) return
			if (error) {
				setLoadError(error.message)
				setDirectors([])
			} else {
				setDirectors(data ?? [])
			}
			setIsLoading(false)
		}

		loadDirectors()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, refreshKey])

	const openCreateForm = () => {
		setForm(emptyDirectorForm)
		setEditingDirectorId(null)
		setFormError('')
		setFormMessage('')
		formDialogRef.current?.showModal()
	}

	const openEditForm = (director) => {
		setForm({
			name: director.name ?? '',
			position: director.position ?? '',
			description: director.description ?? '',
			displayOrder: String(director.display_order ?? 0)
		})
		setEditingDirectorId(director.director_id)
		setFormError('')
		setFormMessage('')
		formDialogRef.current?.showModal()
	}

	const updateFormField = (event) => {
		const { name, value } = event.target
		setForm((current) => ({ ...current, [name]: value }))
		setFormError('')
	}

	const saveDirector = async (event) => {
		event.preventDefault()
		setFormError('')
		const displayOrder = Number(form.displayOrder)
		if (!Number.isSafeInteger(displayOrder)) {
			setFormError('Display order must be a whole number.')
			return
		}

		const director = {
			name: form.name.trim(),
			position: form.position.trim(),
			description: form.description.trim(),
			profileImageBase64: null,
			displayOrder
		}

		setIsSaving(true)
		const result = editingDirectorId
			? await updateTafiAdminBoardDirector(sessionToken, editingDirectorId, director)
			: await createTafiAdminBoardDirector(sessionToken, director)
		setIsSaving(false)

		if (result.error) {
			setFormError(result.error.message)
			return
		}

		setFormMessage(editingDirectorId ? 'Board director updated.' : 'Board director added.')
		formDialogRef.current?.close()
		setIsLoading(true)
		setRefreshKey((current) => current + 1)
	}

	const openDeleteDialog = (director) => {
		setDirectorPendingDelete(director)
		setDeleteError('')
		deleteDialogRef.current?.showModal()
	}

	const confirmDeleteDirector = async () => {
		if (!directorPendingDelete || deletingId) return
		const director = directorPendingDelete
		setDeletingId(director.director_id)
		setDeleteError('')
		const { error } = await deleteTafiAdminBoardDirector(
			sessionToken,
			director.director_id
		)
		setDeletingId(null)
		if (error) {
			setDeleteError(error.message)
			return
		}
		setDirectorPendingDelete(null)
		deleteDialogRef.current?.close()
		setIsLoading(true)
		setRefreshKey((current) => current + 1)
	}

	return (
		<div className="tafi-connect-discovery">
			<header className="tafi-connect-discovery-header">
				<div className="tafi-connect-discovery-header-copy">
					<p className="tafi-connect-discovery-eyebrow">
						<Compass size={15} aria-hidden="true" />
						Discover TAFI
					</p>
					<h2>Get to know TAFI</h2>
					<p>Get to know TAFI and the people behind it.</p>
				</div>
				<span className="tafi-connect-discovery-header-mark" aria-hidden="true">
					<Compass size={40} strokeWidth={1.5} />
				</span>
			</header>

			<div className="tafi-connect-discovery-grid">
				<section data-part="connect-discovery#about" className="tafi-connect-discovery-card tafi-connect-discovery-about" aria-labelledby="tafi-about-heading">
					<div className="tafi-connect-discovery-card-heading">
						<span className="tafi-connect-discovery-icon">
							<Building2 size={21} aria-hidden="true" />
						</span>
						<div>
							<p>Our story</p>
							<h3 id="tafi-about-heading">TAFI About</h3>
						</div>
					</div>
					<div className="tafi-connect-discovery-about-empty">
						<span className="tafi-connect-discovery-about-mark">
							<Building2 size={24} aria-hidden="true" />
						</span>
						<p>Our story is coming soon.</p>
						<span>About information has not been added yet.</span>
					</div>
				</section>

				<section data-part="connect-discovery#board" className="tafi-connect-discovery-card tafi-connect-discovery-board" aria-labelledby="tafi-board-heading">
					<div className="tafi-connect-discovery-section-toolbar">
						<div className="tafi-connect-discovery-card-heading">
							<span className="tafi-connect-discovery-icon is-purple">
								<Users size={21} aria-hidden="true" />
							</span>
							<div>
								<p>Leadership</p>
								<h3 id="tafi-board-heading">Board of Directors</h3>
							</div>
						</div>
						<div className="tafi-connect-discovery-board-actions">
							<span className="tafi-connect-discovery-count">
								{isLoading ? 'Loading…' : loadError ? 'Unavailable' : `${directors.length} ${directors.length === 1 ? 'director' : 'directors'}`}
							</span>
							<button data-write
								type="button"
								className="tafi-connect-discovery-add"
								onClick={openCreateForm}
							>
								<Plus size={17} aria-hidden="true" />
								Add director
							</button>
						</div>
					</div>
					<p className="tafi-connect-discovery-board-description">
						Meet the people guiding TAFI forward.
					</p>

					{formMessage && <p className="tafi-connect-discovery-success" role="status">{formMessage}</p>}
					{loadError && (
						<div className="tafi-connect-discovery-error" role="alert">
							<p>{loadError}</p>
							<button type="button" onClick={() => setRefreshKey((current) => current + 1)}>
								Retry
							</button>
						</div>
					)}

					<div
						className="tafi-connect-director-grid"
						role="list"
						aria-label="Board of Directors"
					>
						{isLoading ? (
							<div className="tafi-connect-director-empty" role="status">Loading board directors…</div>
						) : loadError ? null : directors.length === 0 ? (
							<div className="tafi-connect-director-empty">No board members have been added yet.</div>
						) : directors.map((director) => (
							<article className="tafi-connect-director-card" role="listitem" key={director.director_id}>
								<div className="tafi-connect-director-card-heading">
									<span className="tafi-connect-director-monogram" aria-hidden="true">
										{getDirectorInitials(director.name)}
										{director.profile_image_base64 && (
											<img
												className="tafi-connect-director-photo"
												src={`data:image/png;base64,${director.profile_image_base64}`}
												alt=""
												aria-hidden="true"
												loading="lazy"
												onError={(event) => {
													event.currentTarget.hidden = true
												}}
											/>
										)}
									</span>
									<div>
										<h4>{director.name}</h4>
										<p>{director.position}</p>
									</div>
								</div>
								<p className="tafi-connect-director-description">
									{director.description || 'No description available.'}
								</p>
								<div className="tafi-connect-director-actions">
									<button data-write
										type="button"
										className="tafi-connect-director-action"
										aria-label={`Edit ${director.name}`}
										onClick={() => openEditForm(director)}
									>
										<Pencil size={15} aria-hidden="true" />
										Edit
									</button>
									<button data-write
										type="button"
										className="tafi-connect-director-action is-delete"
										aria-label={`Delete ${director.name}`}
										onClick={() => openDeleteDialog(director)}
									>
										<Trash2 size={15} aria-hidden="true" />
										Delete
									</button>
								</div>
							</article>
						))}
					</div>
				</section>
			</div>

			<dialog
				ref={formDialogRef}
				className="tafi-announcement-dialog tafi-connect-director-dialog"
				aria-labelledby="tafi-connect-director-dialog-title"
				onCancel={(event) => {
					if (isSaving) event.preventDefault()
				}}
			>
				<div className="tafi-announcement-dialog-heading">
					<div>
						<p className="tafi-connect-discovery-eyebrow">
							<Users size={15} aria-hidden="true" />
							Board of Directors
						</p>
						<h3 id="tafi-connect-director-dialog-title">
							{editingDirectorId ? 'Edit director' : 'Add director'}
						</h3>
						<p>Add the director’s profile details below.</p>
					</div>
					<button
						type="button"
						className="tafi-announcement-dialog-close"
						aria-label="Close director form"
						disabled={isSaving}
						onClick={() => formDialogRef.current?.close()}
					>
						<X size={19} aria-hidden="true" />
					</button>
				</div>
				<form className="tafi-announcement-form fm-theme" onSubmit={saveDirector}>
					<label>
						<span>Name</span>
						<input
							name="name"
							required
							maxLength={150}
							value={form.name}
							onChange={updateFormField}
							autoComplete="name"
						/>
					</label>
					<label>
						<span>Position</span>
						<input
							name="position"
							required
							maxLength={150}
							value={form.position}
							onChange={updateFormField}
						/>
					</label>
					<label className="tafi-connect-director-description">
						<span>Description</span>
						<textarea
							name="description"
							rows={4}
							maxLength={5000}
							value={form.description}
							onChange={updateFormField}
						/>
					</label>
					<label>
						<span>Display order</span>
						<input
							name="displayOrder"
							type="number"
							step="1"
							value={form.displayOrder}
							onChange={updateFormField}
						/>
						<small>Lower numbers appear first.</small>
					</label>
					{formError && <p className="tafi-announcement-form-error" role="alert">{formError}</p>}
					<div className="tafi-announcement-form-actions">
						<button
							type="button"
							className="tafi-announcement-cancel"
							disabled={isSaving}
							onClick={() => formDialogRef.current?.close()}
						>
							Cancel
						</button>
						<button type="submit" className="tafi-announcement-submit" disabled={isSaving}>
							{isSaving ? 'Saving…' : editingDirectorId ? 'Save changes' : 'Add director'}
						</button>
					</div>
				</form>
			</dialog>

			<dialog
				ref={deleteDialogRef}
				className="tafi-announcement-dialog tafi-announcement-delete-dialog"
				aria-labelledby="tafi-connect-delete-director-title"
				onClose={() => setDirectorPendingDelete(null)}
				onCancel={(event) => {
					if (deletingId) event.preventDefault()
				}}
			>
				<div className="tafi-announcement-delete-content">
					<span className="tafi-announcement-delete-icon"><Trash2 size={20} aria-hidden="true" /></span>
					<div>
						<h3 id="tafi-connect-delete-director-title">Delete this director?</h3>
						<p>
							{directorPendingDelete
								? `${directorPendingDelete.name} will be permanently removed from the Board of Directors.`
								: 'This director will be permanently removed.'}
						</p>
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
						disabled={!directorPendingDelete || Boolean(deletingId)}
						onClick={confirmDeleteDirector}
					>
						<Trash2 size={16} aria-hidden="true" />
						{deletingId ? 'Deleting…' : 'Delete director'}
					</button>
				</div>
			</dialog>
		</div>
	)
}