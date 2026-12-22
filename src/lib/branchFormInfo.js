// Branch details for printed forms (Branch Inventory Requisition, HOITF). Works for any
// branch, so a new branch gets the same form with its own name and Branch Admin.

export const FORM_APPROVER = { name: 'Relyn C. Bihag', title: 'Administrative Officer II' }

const BRAND_PREFIX = /^tuna\s+republic\s*[-–]?\s*/i

// "Tuna Republic Bancasi" -> "Bancasi"
export function branchShortName(branchName) {
	const name = String(branchName ?? '').trim()
	const rest = name.replace(BRAND_PREFIX, '').trim()
	return rest || name
}

// "Tuna Republic Bancasi" -> "Tuna Republic - Bancasi Branch"
export function branchFormLabel(branchName) {
	const name = String(branchName ?? '').trim()
	if (!BRAND_PREFIX.test(name)) return name
	const rest = branchShortName(name)
	return /branch$/i.test(rest) ? `Tuna Republic - ${rest}` : `Tuna Republic - ${rest} Branch`
}

// "OMAQUE, CHERELYN ARELLANO" -> "CHERELYN A. OMAQUE"; other names are upper-cased as they are.
export function formatSignatoryName(name) {
	const value = String(name ?? '').trim().replace(/\s+/g, ' ')
	if (!value) return ''
	const [last, given] = value.split(',').map((part) => part?.trim())
	if (!given) return value.toUpperCase()
	const parts = given.split(' ')
	const middle = parts.length > 1 ? parts.pop() : ''
	const first = parts.join(' ')
	return `${first}${middle ? ` ${middle[0]}.` : ''} ${last}`.toUpperCase()
}

// Finds the Branch Admin name for a branch from rows of { branch_name, admin_name }.
export function branchAdminFor(branchAdminRows, branchName) {
	const key = String(branchName ?? '').trim().toLocaleLowerCase()
	const row = (branchAdminRows ?? []).find((entry) => String(entry.branch_name ?? '').trim().toLocaleLowerCase() === key)
	return formatSignatoryName(row?.admin_name)
}
