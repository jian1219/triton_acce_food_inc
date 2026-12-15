// TAFI - HO is the head office. It has employees and payroll, but no sales, expense or
// inventory of its own, so those pages leave it out of their branch lists.
export const HEAD_OFFICE_BRANCH_NAME = 'TAFI - HO'

export function isHeadOfficeBranch(branchName) {
  return String(branchName ?? '').trim() === HEAD_OFFICE_BRANCH_NAME
}

export function withoutHeadOffice(rows, key = 'branch_name') {
  return (rows ?? []).filter((row) => !isHeadOfficeBranch(row?.[key]))
}
