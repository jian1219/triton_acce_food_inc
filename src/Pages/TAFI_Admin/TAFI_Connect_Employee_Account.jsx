import { useShownTab } from '../../lib/hiddenSections'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Banknote, CalendarDays, FileWarning, Search, Users, X } from 'lucide-react'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	listTafiAdminEmployeeCashAdvanceRequests,
	listTafiConnectEmployeeAccounts,
	resolveTafiAdminEmployeeCashAdvanceRequest,
	updateTafiAdminEmployeeCashAdvanceRequest
} from '../../lib/supabase'

const accountSections = [
	{ id: 'account', label: 'Account', icon: Users },
	{ id: 'cash-advance', label: 'Cash Advance', icon: Banknote },
	{ id: 'leave-request', label: 'Leave Request', icon: CalendarDays },
	{ id: 'incident-report', label: 'Incident Report', icon: FileWarning }
]

function formatAccountDate(value) {
	if (!value) return 'Not available'
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return 'Not available'
	return new Intl.DateTimeFormat('en-PH', {
		dateStyle: 'medium'
	}).format(date)
}

function getAccountStatus(account) {
	if (account.account_type === 'standalone') return 'Standalone'
	return account.employment_status === 'active' ? 'Active' : 'Inactive'
}

function formatCurrency(value) {
	return new Intl.NumberFormat('en-PH', {
		style: 'currency',
		currency: 'PHP'
	}).format(Number(value) || 0)
}

export default function TafiConnectEmployeeAccount({ sessionToken }) {
	const confirm = useConfirm()
	const [accounts, setAccounts] = useState([])
	const [searchTerm, setSearchTerm] = useState('')
	const [selectedBranch, setSelectedBranch] = useState('')
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState('')
	const [selectedAccountId, setSelectedAccountId] = useState(null)
	const [activeSection, setActiveSection] = useShownTab('employee-accounts', useState('account'))
	const [cashAdvanceRequests, setCashAdvanceRequests] = useState([])
	const [isLoadingCashAdvance, setIsLoadingCashAdvance] = useState(false)
	const [cashAdvanceError, setCashAdvanceError] = useState('')
	const [cashAdvanceRefreshKey, setCashAdvanceRefreshKey] = useState(0)
	const [editingCashAdvanceId, setEditingCashAdvanceId] = useState(null)
	const [cashAdvanceForm, setCashAdvanceForm] = useState(null)
	const [cashAdvanceFormError, setCashAdvanceFormError] = useState('')
	const [cashAdvanceMessage, setCashAdvanceMessage] = useState('')
	const [isSavingCashAdvance, setIsSavingCashAdvance] = useState(false)
	const [resolvingCashAdvanceId, setResolvingCashAdvanceId] = useState(null)

	useEffect(() => {
		let isCurrent = true

		const loadAccounts = async () => {
			const { data, error: requestError } =
				await listTafiConnectEmployeeAccounts(sessionToken)
			if (!isCurrent) return

			if (requestError) {
				setError(requestError.message)
				setAccounts([])
			} else {
				setError('')
				setAccounts(data ?? [])
			}
			setIsLoading(false)
		}

		loadAccounts()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const branchOptions = useMemo(() => [...new Set(
		accounts
			.map((account) => String(account.branch_name ?? '').trim())
			.filter(Boolean)
	)].sort((first, second) => first.localeCompare(second)), [accounts])

	const filteredAccounts = useMemo(() => {
		const query = searchTerm.trim().toLocaleLowerCase()
		return accounts.filter((account) => [
			account.account_name,
			account.account_email,
			account.employee_code,
			account.employee_position,
			account.branch_name,
			account.account_type,
			account.employment_status
		].some((value) => !query || String(value ?? '').toLocaleLowerCase().includes(query))
			&& (!selectedBranch || account.branch_name === selectedBranch))
	}, [accounts, searchTerm, selectedBranch])

	const selectedAccount = accounts.find((account) => account.account_id === selectedAccountId)

	useEffect(() => {
		if (!selectedAccount || activeSection !== 'cash-advance') return undefined

		let isCurrent = true

		const loadRequests = async () => {
			const { data, error: requestError } =
				await listTafiAdminEmployeeCashAdvanceRequests(
					sessionToken,
					selectedAccount.account_id
				)
			if (!isCurrent) return

			if (requestError) {
				setCashAdvanceError(requestError.message)
				setCashAdvanceRequests([])
			} else {
				setCashAdvanceRequests(data ?? [])
			}
			setIsLoadingCashAdvance(false)
		}

		loadRequests()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedAccount, activeSection, cashAdvanceRefreshKey])

	const editCashAdvanceRequest = (request) => {
		setEditingCashAdvanceId(request.request_id)
		setCashAdvanceForm({
			payee: request.payee ?? '',
			advanceDate: request.advance_date ?? '',
			releaseDate: request.release_date ?? '',
			caNo: request.ca_no ?? '',
			department: request.department ?? '',
			amount: request.amount == null ? '' : String(request.amount),
			purpose: request.purpose ?? ''
		})
		setCashAdvanceFormError('')
		setCashAdvanceMessage('')
	}

	const updateCashAdvanceField = (field, value) => {
		setCashAdvanceForm((current) => ({ ...current, [field]: value }))
		setCashAdvanceFormError('')
		setCashAdvanceMessage('')
	}

	const closeCashAdvanceEdit = () => {
		if (isSavingCashAdvance) return
		setEditingCashAdvanceId(null)
		setCashAdvanceForm(null)
		setCashAdvanceFormError('')
	}

	const saveCashAdvanceRequest = async (event) => {
		event.preventDefault()
		if (!cashAdvanceForm || !editingCashAdvanceId) return

		const amount = Number(cashAdvanceForm.amount)
		if (!cashAdvanceForm.payee.trim()
			|| !cashAdvanceForm.advanceDate
			|| !cashAdvanceForm.caNo.trim()
			|| !cashAdvanceForm.department.trim()
			|| !cashAdvanceForm.purpose.trim()
			|| !Number.isFinite(amount)
			|| amount <= 0) {
			setCashAdvanceFormError('Complete all required fields and enter an amount greater than zero.')
			return
		}
		if (cashAdvanceForm.releaseDate
			&& cashAdvanceForm.releaseDate < cashAdvanceForm.advanceDate) {
			setCashAdvanceFormError('Release date cannot be before the date of advance.')
			return
		}

		setIsSavingCashAdvance(true)
		setCashAdvanceFormError('')
		setCashAdvanceMessage('')
		const { error: saveError } = await updateTafiAdminEmployeeCashAdvanceRequest(
			sessionToken,
			selectedAccount.account_id,
			editingCashAdvanceId,
			{ ...cashAdvanceForm, amount }
		)
		setIsSavingCashAdvance(false)
		if (saveError) {
			setCashAdvanceFormError(saveError.message)
			return
		}

		setEditingCashAdvanceId(null)
		setCashAdvanceForm(null)
		setCashAdvanceMessage('Cash advance request updated.')
		setIsLoadingCashAdvance(true)
		setCashAdvanceRefreshKey((current) => current + 1)
	}

	const resolveCashAdvanceRequest = async (request, action) => {
		if (resolvingCashAdvanceId) return

		const isApproval = action === 'approve'
		const accepted = await confirm({
			title: isApproval ? 'Approve this cash advance request?' : 'Cancel this cash advance request?',
			message: isApproval
				? `Approve ${selectedAccount.account_name}'s request to pay ${request.payee} ${formatCurrency(request.amount)} dated ${formatAccountDate(request.advance_date)}? This creates a loan in Finance > Cash Advance. Payroll deductions are not automatic; enter the repayment schedule there.`
				: `Cancel ${selectedAccount.account_name}'s cash advance request for ${formatCurrency(request.amount)}? It will be retained in history and will not create a Finance loan.`,
			confirmLabel: isApproval ? 'Approve' : 'Cancel request'
		})
		if (!accepted) return

		setCashAdvanceError('')
		setCashAdvanceMessage('')
		setResolvingCashAdvanceId(request.request_id)
		const { error: actionError } = await resolveTafiAdminEmployeeCashAdvanceRequest(
			sessionToken,
			selectedAccount.account_id,
			request.request_id,
			action
		)
		setResolvingCashAdvanceId(null)
		if (actionError) {
			setCashAdvanceError(actionError.message)
			return
		}

		setCashAdvanceMessage(isApproval
			? 'Request approved and added to Finance > Cash Advance. Enter its repayment schedule there; payroll deductions are manual.'
			: 'Request canceled and retained in history.')
		setIsLoadingCashAdvance(true)
		setCashAdvanceRefreshKey((current) => current + 1)
	}

	if (selectedAccount) {
		const ActiveSectionIcon = accountSections.find(
			(section) => section.id === activeSection
		)?.icon ?? Users
		const activeSectionLabel = accountSections.find(
			(section) => section.id === activeSection
		)?.label ?? 'Account'

		return (
			<div className="tafi-announcement-workspace">
				<section className="employee-detail-panel">
					<div className="employee-detail-panel-heading tafi-connect-account-heading">
						<div>
							<h4><Users size={18} aria-hidden="true" /> {selectedAccount.account_name}</h4>
							<p>{selectedAccount.account_email}</p>
						</div>
						<button
							type="button"
							className="employee-profile-cancel"
							onClick={() => {
								setSelectedAccountId(null)
								setEditingCashAdvanceId(null)
								setCashAdvanceForm(null)
								setCashAdvanceMessage('')
								setCashAdvanceFormError('')
							}}
						>
							<ArrowLeft size={16} aria-hidden="true" />
							All accounts
						</button>
					</div>

					<div className="tafi-connect-account-tabs" role="tablist" aria-label="Employee account sections">
						{accountSections.map(({ id, label, icon: Icon }) => (
							<button
								data-part={`employee-accounts#${id}`}
								key={id}
								type="button"
								role="tab"
								id={`employee-account-tab-${id}`}
								aria-selected={activeSection === id}
								aria-controls="employee-account-section-panel"
								className={`tafi-connect-account-tab${activeSection === id ? ' active' : ''}`}
								onClick={() => {
									if (id === 'cash-advance') {
										setIsLoadingCashAdvance(true)
										setCashAdvanceError('')
									}
									setActiveSection(id)
								}}
							>
								<Icon size={17} aria-hidden="true" />
								{label}
							</button>
						))}
					</div>

					<div
						id="employee-account-section-panel"
						className="tafi-connect-account-section-panel"
						role="tabpanel"
						aria-labelledby={`employee-account-tab-${activeSection}`}
					>
						{activeSection === 'account' ? (
							<dl className="tafi-connect-account-details">
								<div><dt>Account name</dt><dd>{selectedAccount.account_name || 'Not provided'}</dd></div>
								<div><dt>Email</dt><dd>{selectedAccount.account_email || 'Not provided'}</dd></div>
								<div><dt>Account type</dt><dd>{selectedAccount.account_type === 'employee' ? 'Employee' : 'Standalone staff'}</dd></div>
								<div><dt>Employee ID</dt><dd>{selectedAccount.employee_code || '—'}</dd></div>
								<div><dt>Position</dt><dd>{selectedAccount.employee_position || '—'}</dd></div>
								<div><dt>Branch</dt><dd>{selectedAccount.branch_name || '—'}</dd></div>
								<div><dt>Status</dt><dd>{getAccountStatus(selectedAccount)}</dd></div>
								<div><dt>Account created</dt><dd>{formatAccountDate(selectedAccount.created_at)}</dd></div>
							</dl>
						) : activeSection === 'cash-advance' ? (
							selectedAccount.account_type !== 'employee' ? (
								<div className="tafi-connect-account-empty">
									<Banknote size={22} aria-hidden="true" />
									<strong>Cash Advance</strong>
									<p>This account is not linked to an employee record.</p>
								</div>
							) : (
								<div className="tafi-connect-ca-requests">
									<div className="tafi-connect-ca-requests-heading">
										<h5>Employee CA submissions</h5>
									</div>
									{cashAdvanceMessage && (
										<p className="employee-personal-saved" role="status">{cashAdvanceMessage}</p>
									)}
									{cashAdvanceError && (
										<p className="add-employee-error" role="alert">{cashAdvanceError}</p>
									)}
									{editingCashAdvanceId && cashAdvanceForm && (
										<div
											className="tafi-connect-ca-edit-backdrop"
											onClick={(event) => {
												if (event.target === event.currentTarget) closeCashAdvanceEdit()
											}}
											onKeyDown={(event) => {
												if (event.key === 'Escape') closeCashAdvanceEdit()
											}}
										>
											<section
												className="tafi-connect-ca-edit-dialog"
												role="dialog"
												aria-modal="true"
												aria-labelledby="tafi-connect-ca-edit-title"
											>
												<header className="tafi-connect-ca-edit-heading">
													<h5 id="tafi-connect-ca-edit-title">Edit cash advance request</h5>
													<button
														type="button"
														className="tafi-connect-ca-edit-close"
														aria-label="Close edit dialog"
														disabled={isSavingCashAdvance}
														autoFocus
														onClick={closeCashAdvanceEdit}
													>
														<X size={18} aria-hidden="true" />
													</button>
												</header>
												<form
													className="employee-personal-form tafi-connect-ca-edit-form fm-theme"
													onSubmit={saveCashAdvanceRequest}
												>
													<label>
														<span>Payee</span>
														<input
															required
															maxLength={150}
															value={cashAdvanceForm.payee}
															onChange={(event) => updateCashAdvanceField('payee', event.target.value)}
														/>
													</label>
													<label>
														<span>Date of advance</span>
														<input
															type="date"
															required
															value={cashAdvanceForm.advanceDate}
															onChange={(event) => updateCashAdvanceField('advanceDate', event.target.value)}
														/>
													</label>
													<label>
														<span>Release date</span>
														<input
															type="date"
															min={cashAdvanceForm.advanceDate || undefined}
															value={cashAdvanceForm.releaseDate}
															onChange={(event) => updateCashAdvanceField('releaseDate', event.target.value)}
														/>
													</label>
													<label>
														<span>CA No</span>
														<input
															required
															maxLength={100}
															value={cashAdvanceForm.caNo}
															onChange={(event) => updateCashAdvanceField('caNo', event.target.value)}
														/>
													</label>
													<label>
														<span>Department</span>
														<input
															required
															maxLength={100}
															value={cashAdvanceForm.department}
															onChange={(event) => updateCashAdvanceField('department', event.target.value)}
														/>
													</label>
													<label>
														<span>Amount</span>
														<input
															type="number"
															required
															min="0.01"
															max="9999999999.99"
															step="0.01"
															value={cashAdvanceForm.amount}
															onChange={(event) => updateCashAdvanceField('amount', event.target.value)}
														/>
													</label>
													<label className="tafi-connect-ca-edit-purpose">
														<span>Purpose</span>
														<textarea
															required
															rows="3"
															maxLength={2000}
															value={cashAdvanceForm.purpose}
															onChange={(event) => updateCashAdvanceField('purpose', event.target.value)}
														/>
													</label>
													<div className="employee-personal-actions">
														{cashAdvanceFormError && (
															<p className="add-employee-error" role="alert">{cashAdvanceFormError}</p>
														)}
														<button
															type="button"
															className="employee-profile-cancel"
															disabled={isSavingCashAdvance}
															onClick={closeCashAdvanceEdit}
														>
															Cancel
														</button>
														<button
															type="submit"
															className="add-employee-submit"
															disabled={isSavingCashAdvance}
														>
															{isSavingCashAdvance ? 'Saving…' : 'Save changes'}
														</button>
													</div>
												</form>
											</section>
										</div>
									)}
									{isLoadingCashAdvance ? (
										<p role="status">Loading cash advance submissions…</p>
									) : cashAdvanceRequests.length === 0 ? (
										<p>No cash advance submissions yet.</p>
									) : (
										<div className="tafi-connect-account-table-wrap">
											<table className="tafi-connect-account-table tafi-connect-ca-table">
												<thead>
													<tr>
														<th>CA No</th>
														<th>Payee</th>
														<th>Date of advance</th>
														<th>Release date</th>
														<th>Department</th>
														<th>Amount</th>
														<th>Purpose</th>
														<th>Submitted</th>
														<th>Status</th>
														<th data-write>Actions</th>
													</tr>
												</thead>
												<tbody>
													{cashAdvanceRequests.map((request) => (
														<tr key={request.request_id}>
															<td>{request.ca_no}</td>
															<td>{request.payee}</td>
															<td>{formatAccountDate(request.advance_date)}</td>
															<td>{formatAccountDate(request.release_date)}</td>
															<td>{request.department}</td>
															<td>{formatCurrency(request.amount)}</td>
															<td className="tafi-connect-ca-purpose">{request.purpose}</td>
															<td>{formatAccountDate(request.submitted_at)}</td>
															<td>
																<span className={`tafi-connect-ca-status ${request.status || 'pending'}`}>
																	{request.status === 'approved'
																		? 'Approved'
																		: request.status === 'cancelled'
																			? 'Canceled'
																			: 'Pending'}
																</span>
															</td>
															<td data-write>
																{(!request.status || request.status === 'pending') ? (
																	<div className="tafi-connect-ca-actions">
																		<button
																			type="button"
																			className="add-employee-button"
																			disabled={Boolean(resolvingCashAdvanceId)}
																			onClick={() => editCashAdvanceRequest(request)}
																		>
																			Edit
																		</button>
																		<button
																			type="button"
																			className="tafi-connect-ca-action-button approve"
																			disabled={Boolean(resolvingCashAdvanceId)}
																			onClick={() => resolveCashAdvanceRequest(request, 'approve')}
																		>
																			{resolvingCashAdvanceId === request.request_id ? 'Approving…' : 'Approve'}
																		</button>
																		<button
																			type="button"
																			className="tafi-connect-ca-action-button cancel"
																			disabled={Boolean(resolvingCashAdvanceId)}
																			onClick={() => resolveCashAdvanceRequest(request, 'cancel')}
																		>
																			{resolvingCashAdvanceId === request.request_id ? 'Canceling…' : 'Cancel'}
																		</button>
																	</div>
																) : '—'}
															</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
									)}
								</div>
							)
						) : (
							<div className="tafi-connect-account-empty">
								<ActiveSectionIcon size={22} aria-hidden="true" />
								<strong>{activeSectionLabel}</strong>
								<p>No content yet.</p>
							</div>
						)}
					</div>
				</section>
			</div>
		)
	}

	return (
		<div className="tafi-announcement-workspace">
			<section className="employee-detail-panel">
				<div className="employee-detail-panel-heading tafi-connect-account-heading">
					<div>
						<h4><Users size={18} aria-hidden="true" /> TAFI Connect employee accounts</h4>
						<p>
							All employee-linked and standalone accounts. Passwords are never displayed.
						</p>
					</div>
				</div>

				<div className="tafi-connect-account-filters">
					<label className="tafi-connect-account-search">
						<Search size={17} aria-hidden="true" />
						<input
							type="search"
							aria-label="Search employee accounts"
							value={searchTerm}
							onChange={(event) => setSearchTerm(event.target.value)}
							placeholder="Search name, email, employee ID, position, or branch"
						/>
					</label>
					<label className="tafi-connect-account-branch-filter">
						<span>Branch</span>
						<select
							aria-label="Filter employee accounts by branch"
							value={selectedBranch}
							onChange={(event) => setSelectedBranch(event.target.value)}
						>
							<option value="">All branches</option>
							{branchOptions.map((branch) => (
								<option key={branch} value={branch}>{branch}</option>
							))}
						</select>
					</label>
				</div>

				{error && <p className="add-employee-error" role="alert">{error}</p>}
				{isLoading ? (
					<p role="status">Loading employee accounts…</p>
				) : filteredAccounts.length === 0 ? (
					<p>{accounts.length === 0 ? 'No accounts found.' : 'No accounts match your search.'}</p>
				) : (
					<div className="tafi-connect-account-table-wrap">
						<table className="tafi-connect-account-table">
							<thead>
								<tr>
									<th>Account name</th>
									<th>Email</th>
									<th>Employee ID</th>
									<th>Position</th>
									<th>Branch</th>
									<th>Status</th>
									<th>Created</th>
								</tr>
							</thead>
							<tbody>
								{filteredAccounts.map((account) => (
									<tr key={account.account_id}>
										<td>
											<button
												type="button"
												className="tafi-connect-account-open-link"
												onClick={() => {
													setSelectedAccountId(account.account_id)
													setActiveSection('account')
													setEditingCashAdvanceId(null)
													setCashAdvanceForm(null)
													setCashAdvanceMessage('')
													setCashAdvanceFormError('')
												}}
											>
												{account.account_name || 'Not provided'}
											</button>
										</td>
										<td>{account.account_email}</td>
										<td>{account.employee_code || '—'}</td>
										<td>{account.employee_position || '—'}</td>
										<td>{account.branch_name || '—'}</td>
										<td>
											<span className={`tafi-connect-account-status ${account.account_type} ${account.employment_status || ''}`}>
												{getAccountStatus(account)}
											</span>
										</td>
										<td>{formatAccountDate(account.created_at)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
				{!isLoading && accounts.length > 0 && (
					<p className="tafi-connect-account-count" role="status">
						Showing {filteredAccounts.length} of {accounts.length} accounts
					</p>
				)}
			</section>
		</div>
	)
}