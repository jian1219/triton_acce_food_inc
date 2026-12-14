import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import {
  listTafiAdminEmployeeOperationsAccess,
  setTafiAdminBranchDailyInventoryAccess,
  setTafiAdminBranchCrjReceiptUploadAccess
} from '../../lib/supabase'

const getErrorMessage = (error) => error?.message || 'An unexpected error occurred.'

export default function TafiBranchInventoryChecking({ sessionToken }) {
  const [employees, setEmployees] = useState([])
  const [loadStatus, setLoadStatus] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedBranch, setSelectedBranch] = useState('all')
  const [updatingAccountId, setUpdatingAccountId] = useState('')

  useEffect(() => {
    let isCurrent = true

    const loadEmployeeAccess = async () => {
      setLoadStatus('loading')
      setLoadError('')
      if (!sessionToken) {
        setLoadError('Your TAFI Admin session is missing. Sign in again to manage access.')
        setLoadStatus('error')
        return
      }

      try {
        const { data, error } = await listTafiAdminEmployeeOperationsAccess(sessionToken)
        if (error) throw error
        if (!Array.isArray(data)) {
          throw new Error('The employee access list returned invalid data.')
        }
        if (isCurrent) {
          setEmployees(data)
          setLoadStatus('ready')
        }
      } catch (error) {
        if (isCurrent) {
          setLoadError(getErrorMessage(error))
          setLoadStatus('error')
        }
      }
    }

    loadEmployeeAccess()
    return () => {
      isCurrent = false
    }
  }, [sessionToken])

  const branchOptions = [...new Set(
    employees.map((employee) => employee.branch_name).filter(Boolean)
  )].sort((first, second) => first.localeCompare(second))
  const normalizedSearch = searchTerm.trim().toLocaleLowerCase()
  const filteredEmployees = employees.filter((employee) => {
    const matchesBranch = selectedBranch === 'all' || employee.branch_name === selectedBranch
    const matchesSearch = !normalizedSearch || [
      employee.employee_name,
      employee.employee_code,
      employee.account_email,
      employee.branch_name
    ].some((value) => String(value ?? '').toLocaleLowerCase().includes(normalizedSearch))
    return matchesBranch && matchesSearch
  })

  const handleAccessChange = async (employee, accessType, nextValue) => {
    if (!sessionToken || updatingAccountId) return

    setUpdatingAccountId(employee.employee_account_id)
    setActionError('')
    setMessage('')
    try {
      const updateAccess = accessType === 'inventory'
        ? setTafiAdminBranchDailyInventoryAccess
        : setTafiAdminBranchCrjReceiptUploadAccess
      const { data, error } = await updateAccess(
        sessionToken, employee.employee_account_id, nextValue
      )
      if (error) throw error
      if (data !== nextValue) {
        throw new Error('Supabase did not confirm the requested access setting.')
      }

      setEmployees((currentEmployees) => currentEmployees.map((currentEmployee) => (
        currentEmployee.employee_account_id === employee.employee_account_id
          ? {
              ...currentEmployee,
              [accessType === 'inventory'
                ? 'can_use_daily_inventory_log'
                : 'can_upload_crj_receipts']: nextValue
            }
          : currentEmployee
      )))
      setMessage(
        `${employee.employee_name} ${nextValue ? 'can now' : 'can no longer'} use ${
          accessType === 'inventory' ? 'Inventory Checking' : 'Upload CRJ'
        }.`
      )
    } catch (error) {
      setActionError(getErrorMessage(error))
    } finally {
      setUpdatingAccountId('')
    }
  }

  return (
    <section className="employee-info-shell" aria-labelledby="operations-access-title">
      <header className="employee-info-header">
        <div>
          <p className="employee-info-eyebrow">TAFI Connect</p>
          <h3 id="operations-access-title">Operations Access</h3>
          <p className="employee-info-description">
            Choose which active employee accounts may use Inventory Checking and upload CRJ receipts.
            Access is checked by Supabase for every operation.
          </p>
        </div>
      </header>

      {loadError && (
        <p className="payroll-contribution-message error" role="alert">
          Could not load employee access: {loadError}
        </p>
      )}
      {actionError && (
        <p className="payroll-contribution-message error" role="alert">
          Could not update access: {actionError}
        </p>
      )}
      {message && <p className="payroll-contribution-message" role="status">{message}</p>}
      {loadStatus === 'loading' && (
        <p className="payroll-contribution-message" role="status">Loading employee accounts…</p>
      )}

      {loadStatus === 'ready' && (
        <>
          <div className="tafi-connect-account-filters">
            <label className="tafi-connect-account-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search employee operations access"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search employee, ID, email, or branch"
              />
            </label>
            <label className="tafi-connect-account-branch-filter">
              <span>Branch</span>
              <select
                aria-label="Filter operations access by branch"
                value={selectedBranch}
                onChange={(event) => setSelectedBranch(event.target.value)}
              >
                <option value="all">All branches</option>
                {branchOptions.map((branch) => (
                  <option key={branch} value={branch}>{branch}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="employee-table-wrap">
            <table className="employee-info-table">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Employee ID</th>
                  <th scope="col">Account email</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Employment status</th>
                  <th scope="col">Inventory Checking</th>
                  <th scope="col">Upload CRJ</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((employee) => {
                  const isInactive = employee.employment_status !== 'active'
                  return (
                    <tr key={employee.employee_account_id}>
                      <td><strong>{employee.employee_name}</strong></td>
                      <td>{employee.employee_code}</td>
                      <td>{employee.account_email}</td>
                      <td>{employee.branch_name}</td>
                      <td>{employee.employment_status}</td>
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            checked={employee.can_use_daily_inventory_log}
                            aria-label={`${employee.can_use_daily_inventory_log ? 'Revoke' : 'Grant'} Inventory Checking access for ${employee.employee_name}`}
                            disabled={
                              Boolean(updatingAccountId)
                              || (isInactive && !employee.can_use_daily_inventory_log)
                            }
                            onChange={(event) => handleAccessChange(
                              employee, 'inventory', event.target.checked
                            )}
                          />
                          <span>{employee.can_use_daily_inventory_log ? 'Allowed' : 'Not allowed'}</span>
                        </label>
                      </td>
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            checked={employee.can_upload_crj_receipts}
                            aria-label={`${employee.can_upload_crj_receipts ? 'Revoke' : 'Grant'} Upload CRJ access for ${employee.employee_name}`}
                            disabled={
                              Boolean(updatingAccountId)
                              || (isInactive && !employee.can_upload_crj_receipts)
                            }
                            onChange={(event) => handleAccessChange(
                              employee, 'crj', event.target.checked
                            )}
                          />
                          <span>{employee.can_upload_crj_receipts ? 'Allowed' : 'Not allowed'}</span>
                        </label>
                      </td>
                    </tr>
                  )
                })}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td className="employee-empty-state" colSpan="7">
                      {employees.length === 0
                        ? 'No employee-linked accounts are available for Operations access.'
                        : 'No employee accounts match your search or branch selection.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
