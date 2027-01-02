import { useEffect, useMemo, useState } from 'react'
import {
  getGuestWeeklyPayrollData,
  getTafiAdminWeeklyPayrollData,
  listGuestBranchPayrollSettings,
  listGuestEmployeeBranches,
  listTafiAdminBranches,
  listTafiAdminBranchPayrollSettings,
  setTafiAdminBranchPayrollFrequency
} from '../../lib/supabase'
import { getLocalDateKey } from '../Branch_admin/branchAttendanceRecords'
import { downloadPayrollWorkbook } from './payrollXlsxExport'
import { PAPER_SIZES, downloadPayrollPdf, payrollPdfFileName, payrollSection, previewPayrollPdf, rememberPaperSize, savedPaperSize } from './payrollPdfExport'
import { buildPayrollRows, summarizePayroll } from '../../lib/payrollRows'
import {
  PAYROLL_FREQUENCIES,
  getPayrollFrequencyLabel,
  getPayrollPeriodsForFrequency,
  normalizePayrollFrequency
} from '../../lib/payrollPeriods'
import { useConfirm } from '../../lib/ConfirmationContext'
import { getPayrollDataForPeriod } from '../../lib/payrollData'
import { useViewOnly } from '../../lib/viewOnly'

const formatCurrency = (amount) => amount.toLocaleString('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2
})

const getEmploymentStatusLabel = (classification) => (
  typeof classification === 'string' && classification.trim()
    ? classification.trim()
    : 'Unspecified'
)

export default function TafiBranchPayroll({ sessionToken, readOnly = false }) {
  const viewOnly = useViewOnly()
  const confirm = useConfirm()
  const [branches, setBranches] = useState([])
  const [branchFrequencies, setBranchFrequencies] = useState({})
  const [isSavingFrequency, setIsSavingFrequency] = useState(false)
  const [frequencyMessage, setFrequencyMessage] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [branchStatus, setBranchStatus] = useState('loading')
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const [selectedWeekIndex, setSelectedWeekIndex] = useState(0)
  const [selectedPayrollRowKey, setSelectedPayrollRowKey] = useState('')
  const [payrollData, setPayrollData] = useState(null)
  const [payrollStatus, setPayrollStatus] = useState('loading')
  const [payrollError, setPayrollError] = useState('')
  const [isDownloadingXlsx, setIsDownloadingXlsx] = useState(false)
  const [xlsxMessage, setXlsxMessage] = useState('')
  // Which download the employment-status dialog is for: 'xlsx', 'pdf' or null (closed).
  const [statusDialog, setStatusDialog] = useState(null)
  const [pdfPreview, setPdfPreview] = useState(null) // { url, fileName }
  const [isPreviewingPdf, setIsPreviewingPdf] = useState(false)
  const [selectedXlsxClassifications, setSelectedXlsxClassifications] = useState([])
  const [paperSize, setPaperSize] = useState(savedPaperSize)
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)

  const payrollMonthStart = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number)
    return new Date(year, month - 1, 1)
  }, [selectedMonth])
  const payrollMonthLabel = payrollMonthStart.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric'
  })
  const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
  const payrollFrequency = normalizePayrollFrequency(branchFrequencies[selectedBranchId])
  const usesSemiMonthlyPeriods = payrollFrequency === 'semi_monthly'
  const payrollPeriods = useMemo(
    () => getPayrollPeriodsForFrequency(selectedMonth, payrollFrequency),
    [selectedMonth, payrollFrequency]
  )
  const selectedPeriodIndex = payrollPeriods[selectedWeekIndex] ? selectedWeekIndex : 0
  const selectedPeriod = payrollPeriods[selectedPeriodIndex] ?? payrollPeriods[0]
  const selectedStartDate = selectedPeriod?.startDate ?? getLocalDateKey(payrollMonthStart)
  const selectedEndDate = selectedPeriod?.endDate ?? selectedStartDate

  useEffect(() => {
    let isCurrent = true

    const loadBranches = async () => {
      if (!sessionToken) {
        setPayrollError(`Your ${readOnly ? 'Guest' : 'TAFI Admin'} session is missing. Sign in again to load payroll data.`)
        setBranchStatus('error')
        setPayrollStatus('error')
        return
      }

      setBranchStatus('loading')
      const [{ data, error: branchError }, { data: settings, error: settingsError }] = await Promise.all([
        readOnly ? listGuestEmployeeBranches(sessionToken) : listTafiAdminBranches(sessionToken),
        readOnly ? listGuestBranchPayrollSettings(sessionToken) : listTafiAdminBranchPayrollSettings(sessionToken)
      ])
      if (!isCurrent) return

      const error = branchError ?? settingsError
      if (error) {
        setPayrollError(error.message)
        setBranchStatus('error')
        setPayrollStatus('error')
        return
      }

      const loadedBranches = data ?? []
      setBranches(loadedBranches)
      setBranchFrequencies(Object.fromEntries(
        (settings ?? []).map((setting) => [setting.branch_id, setting.payroll_frequency])
      ))
      setSelectedBranchId((currentBranchId) => (
        loadedBranches.some((branch) => branch.branch_id === currentBranchId)
          ? currentBranchId
          : loadedBranches[0]?.branch_id ?? ''
      ))
      setBranchStatus('ready')
      if (loadedBranches.length === 0) setPayrollStatus('ready')
    }

    loadBranches()
    return () => {
      isCurrent = false
    }
  }, [sessionToken, readOnly])

  useEffect(() => {
    let isCurrent = true

    const loadPayroll = async () => {
      if (!selectedBranchId || branchStatus !== 'ready') return

      setPayrollStatus('loading')
      setPayrollError('')
      setPayrollData(null)

      const getPayrollData = readOnly ? getGuestWeeklyPayrollData : getTafiAdminWeeklyPayrollData
      const { data, error } = await getPayrollDataForPeriod({
        getPayrollData,
        sessionToken,
        branchId: selectedBranchId,
        periodStart: selectedStartDate,
        periodEnd: selectedEndDate
      })
      if (!isCurrent) return

      if (error) {
        setPayrollError(error.message)
        setPayrollStatus('error')
        return
      }

      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        setPayrollError('The payroll service returned invalid data.')
        setPayrollStatus('error')
        return
      }

      setPayrollData(data)
      setPayrollStatus('ready')
    }

    loadPayroll()
    return () => {
      isCurrent = false
    }
  }, [sessionToken, readOnly, selectedBranchId, branchStatus, selectedStartDate, selectedEndDate])

  const payrollRows = useMemo(
    () => (payrollStatus === 'ready' ? buildPayrollRows(payrollData, selectedStartDate, selectedEndDate) : []),
    [payrollData, payrollStatus, selectedStartDate, selectedEndDate]
  )

  const xlsxEmploymentClassifications = useMemo(() => {
    const availableClassifications = new Set(
      payrollRows.map((employee) => getEmploymentStatusLabel(employee.employmentClassification))
    )
    const standardClassifications = ['Regular', 'Probationary', 'Trainee', 'OnCall', 'Unspecified']
    return [
      ...standardClassifications.filter((classification) => availableClassifications.has(classification)),
      ...[...availableClassifications]
        .filter((classification) => !standardClassifications.includes(classification))
        .sort((first, second) => first.localeCompare(second))
    ]
  }, [payrollRows])

  const summary = summarizePayroll(payrollRows)
  const estimatedTotal = summary.salaryCredit
  const calculatedCount = summary.calculatedCount
  const estimatedDeductions = summary.deductions
  const missingContributionCount = summary.missingContributionCount
  const estimatedNetTotal = summary.net

  const changePayrollFrequency = async (nextFrequency) => {
    if (readOnly || !selectedBranchId || isSavingFrequency || nextFrequency === payrollFrequency) return
    const nextLabel = getPayrollFrequencyLabel(nextFrequency).toLowerCase()
    const confirmed = await confirm({
      title: `Switch ${selectedBranch?.branch_name ?? 'this branch'} to ${nextLabel} payroll?`,
      message: nextFrequency === 'semi_monthly'
        ? 'Payroll, cash advance, other addition pay and other deduction pay for this branch will use the 1st–15th and 16th–end of month periods. Entries already saved for weekly periods stay in their weeks.'
        : 'Payroll, cash advance, other addition pay and other deduction pay for this branch will use weekly periods. Entries already saved for semi-monthly periods stay in their periods.',
      confirmLabel: `Use ${nextLabel} payroll`
    })
    if (!confirmed) return

    setIsSavingFrequency(true)
    setFrequencyMessage('')
    const { error } = await setTafiAdminBranchPayrollFrequency(sessionToken, selectedBranchId, nextFrequency)
    setIsSavingFrequency(false)
    if (error) {
      setFrequencyMessage(`Could not change the payroll frequency: ${error.message}`)
      return
    }
    setBranchFrequencies((current) => ({ ...current, [selectedBranchId]: nextFrequency }))
    setSelectedWeekIndex(0)
    setFrequencyMessage(`${selectedBranch?.branch_name ?? 'Branch'} now uses ${nextLabel} payroll.`)
  }

  const openPayrollXlsxOptions = () => {
    if (payrollStatus !== 'ready' || !selectedBranchId || isDownloadingXlsx) return

    setSelectedXlsxClassifications(xlsxEmploymentClassifications)
    setStatusDialog('xlsx')
  }

  const downloadPayrollXlsx = async () => {
    if (payrollStatus !== 'ready' || !selectedBranchId || isDownloadingXlsx) return

    const selectedRows = payrollRows.filter((employee) =>
      selectedXlsxClassifications.includes(getEmploymentStatusLabel(employee.employmentClassification))
    )
    if (selectedRows.length === 0) return

    setStatusDialog(null)
    setIsDownloadingXlsx(true)
    setXlsxMessage('')
    try {
      const fileName = await downloadPayrollWorkbook({
        payrollRows: selectedRows,
        branchName: selectedBranch?.branch_name ?? 'Branch',
        selectedMonth,
        selectedWeek: selectedPeriod,
        payrollMonthLabel,
        selectedStartDate,
        selectedEndDate
      })
      setXlsxMessage(`Downloaded ${fileName}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error.'
      setXlsxMessage(`Could not create the Excel file: ${message}`)
    } finally {
      setIsDownloadingXlsx(false)
    }
  }

  const openPayrollPdfOptions = () => {
    if (payrollStatus !== 'ready' || !selectedBranchId || isDownloadingPdf) return
    setSelectedXlsxClassifications(xlsxEmploymentClassifications)
    setStatusDialog('pdf')
  }

  // The PDF for the employment statuses ticked in the dialog.
  const pdfOptions = () => {
    const rows = payrollRows.filter((employee) =>
      selectedXlsxClassifications.includes(getEmploymentStatusLabel(employee.employmentClassification))
    )
    const branchName = selectedBranch?.branch_name ?? 'Branch'
    return {
      rows,
      sections: [payrollSection({ branchName, period: selectedPeriod, rows })],
      paper: paperSize,
      fileName: payrollPdfFileName({ branchName, monthKey: selectedMonth, period: selectedPeriod })
    }
  }

  const downloadPayrollPdfFile = async () => {
    if (payrollStatus !== 'ready' || !selectedBranchId || isDownloadingPdf) return
    const options = pdfOptions()
    if (options.rows.length === 0) return
    setStatusDialog(null)
    setIsDownloadingPdf(true)
    setXlsxMessage('')
    try {
      const fileName = await downloadPayrollPdf(options)
      setXlsxMessage(`Downloaded ${fileName}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error.'
      setXlsxMessage(`Could not create the PDF: ${message}`)
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  const previewPayrollPdfFile = async () => {
    if (payrollStatus !== 'ready' || !selectedBranchId || isPreviewingPdf) return
    const options = pdfOptions()
    if (options.rows.length === 0) return
    setIsPreviewingPdf(true)
    setXlsxMessage('')
    try {
      const url = await previewPayrollPdf(options)
      setStatusDialog(null)
      setPdfPreview({ url, fileName: options.fileName })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error.'
      setXlsxMessage(`Could not create the PDF: ${message}`)
    } finally {
      setIsPreviewingPdf(false)
    }
  }

  const closePdfPreview = () => {
    if (pdfPreview) URL.revokeObjectURL(pdfPreview.url)
    setPdfPreview(null)
  }

  // Downloads the very PDF that was previewed.
  const downloadPreviewedPdf = () => {
    if (!pdfPreview) return
    const link = document.createElement('a')
    link.href = pdfPreview.url
    link.download = pdfPreview.fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setXlsxMessage(`Downloaded ${pdfPreview.fileName}.`)
    closePdfPreview()
  }

  return (
    <section className="branch-payroll-shell">
      <header className="branch-payroll-header">
        <div>
          <p className="employee-info-eyebrow">{selectedBranch?.branch_name ?? (readOnly ? 'Guest' : 'TAFI Admin')}</p>
          <h3>{usesSemiMonthlyPeriods ? 'Semi-monthly Payroll' : 'Weekly Payroll'}</h3>
          <p className="employee-info-description">
            Payroll shows monthly rate, attendance-based basic salary, additional earnings, deductions, and estimated final net pay for the selected branch and {usesSemiMonthlyPeriods ? 'period' : 'week'}.
          </p>
        </div>
        <div className="payroll-period-controls">
          <label className="payroll-period-control">
            <span>Branch</span>
            <select
              value={selectedBranchId}
              onChange={(event) => {
                setSelectedBranchId(event.target.value)
                setSelectedWeekIndex(0)
                setFrequencyMessage('')
              }}
              disabled={branchStatus !== 'ready' || branches.length === 0}
            >
              {branches.length === 0 && <option value="">No branches available</option>}
              {branches.map((branch) => (
                <option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>
              ))}
            </select>
          </label>
          <label className="payroll-period-control">
            <span>Payroll frequency</span>
            <select
              value={payrollFrequency}
              onChange={(event) => changePayrollFrequency(event.target.value)}
              disabled={readOnly || viewOnly || branchStatus !== 'ready' || !selectedBranchId || isSavingFrequency}
              title={readOnly || viewOnly ? 'Only TAFI Admin can change the payroll frequency.' : 'Choose how often this branch is paid.'}
            >
              {PAYROLL_FREQUENCIES.map((frequency) => (
                <option key={frequency.value} value={frequency.value}>{frequency.label}</option>
              ))}
            </select>
          </label>
          <label className="payroll-period-control">
            <span>Payroll month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => {
                if (!event.target.value) return
                setSelectedMonth(event.target.value)
                setSelectedWeekIndex(0)
              }}
            />
          </label>
          <label className="payroll-period-control">
            <span>Payroll period</span>
            <select
              value={selectedPeriodIndex}
              onChange={(event) => setSelectedWeekIndex(Number(event.target.value))}
            >
              {payrollPeriods.map((period) => (
                <option key={period.index} value={period.index}>
                  {period.label} · {payrollMonthLabel.split(' ')[0]} {period.startDay}–{period.endDay}
                </option>
              ))}
            </select>
          </label>
          {!readOnly && <label className="payroll-period-control">
            <span>PDF paper</span>
            <select
              value={paperSize}
              onChange={(event) => {
                setPaperSize(event.target.value)
                rememberPaperSize(event.target.value)
              }}
            >
              {PAPER_SIZES.map((size) => (
                <option key={size.value} value={size.value}>{size.label}</option>
              ))}
            </select>
          </label>}
          {!readOnly && <button
            type="button"
            className="report-download-button"
            onClick={openPayrollPdfOptions}
            disabled={payrollStatus !== 'ready' || !selectedBranchId || isDownloadingPdf}
            title="Landscape PDF that fits the paper width when printed"
          >
            {isDownloadingPdf ? 'Preparing PDF…' : 'Download payroll PDF'}
          </button>}
          {!readOnly && <button
            type="button"
            className="report-download-button"
            onClick={openPayrollXlsxOptions}
            disabled={payrollStatus !== 'ready' || !selectedBranchId || isDownloadingXlsx}
          >
            {isDownloadingXlsx ? 'Preparing XLSX…' : 'Download payroll XLSX'}
          </button>}
        </div>
      </header>

      {!readOnly && frequencyMessage && (
        <p
          className={`payroll-contribution-message${frequencyMessage.startsWith('Could not') ? ' error' : ''}`}
          role={frequencyMessage.startsWith('Could not') ? 'alert' : 'status'}
        >
          {frequencyMessage}
        </p>
      )}

      {!readOnly && xlsxMessage && (
        <p
          className={`payroll-contribution-message${xlsxMessage.startsWith('Could not') ? ' error' : ''}`}
          role={xlsxMessage.startsWith('Could not') ? 'alert' : 'status'}
        >
          {xlsxMessage}
        </p>
      )}

      {!readOnly && statusDialog && (
        <div
          className="payroll-xlsx-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setStatusDialog(null)
          }}
        >
          <section
            className="payroll-xlsx-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payroll-xlsx-dialog-title"
          >
            <div className="payroll-xlsx-dialog-heading">
              <div>
                <h4 id="payroll-xlsx-dialog-title">Choose employment statuses</h4>
                <p>Select which employees to include in this payroll {statusDialog === 'pdf' ? 'PDF' : 'XLSX'}.</p>
              </div>
              <button
                type="button"
                className="payroll-xlsx-dialog-close"
                aria-label="Close employment status selection"
                onClick={() => setStatusDialog(null)}
              >
                ×
              </button>
            </div>
            {xlsxEmploymentClassifications.length > 0 ? (
              <fieldset className="payroll-xlsx-status-list">
                <legend>Employment status</legend>
                {xlsxEmploymentClassifications.map((classification) => (
                  <label className="payroll-xlsx-status-option" key={classification}>
                    <input
                      type="checkbox"
                      checked={selectedXlsxClassifications.includes(classification)}
                      onChange={(event) => {
                        setSelectedXlsxClassifications((current) => (
                          event.target.checked
                            ? [...current, classification]
                            : current.filter((selected) => selected !== classification)
                        ))
                      }}
                    />
                    <span>{classification}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <p className="payroll-xlsx-empty">There are no employees in this payroll period.</p>
            )}
            <div className="payroll-xlsx-dialog-actions">
              <button
                type="button"
                className="payroll-xlsx-cancel-button"
                onClick={() => setStatusDialog(null)}
              >
                Cancel
              </button>
              {statusDialog === 'pdf' ? (
                <>
                  <button
                    type="button"
                    className="payroll-xlsx-cancel-button"
                    onClick={previewPayrollPdfFile}
                    disabled={selectedXlsxClassifications.length === 0 || isPreviewingPdf}
                  >
                    {isPreviewingPdf ? 'Preparing preview…' : 'Preview'}
                  </button>
                  <button
                    type="button"
                    className="report-download-button"
                    onClick={downloadPayrollPdfFile}
                    disabled={selectedXlsxClassifications.length === 0 || isDownloadingPdf}
                  >
                    {isDownloadingPdf ? 'Preparing PDF…' : 'Download PDF'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="report-download-button"
                  onClick={downloadPayrollXlsx}
                  disabled={selectedXlsxClassifications.length === 0 || isDownloadingXlsx}
                >
                  {isDownloadingXlsx ? 'Preparing XLSX…' : 'Download XLSX'}
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {!readOnly && pdfPreview && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-slate-900/70 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Payroll PDF preview">
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">Payroll preview</p>
                <p className="truncate text-xs text-slate-500">{pdfPreview.fileName} · check it, then download</p>
              </div>
              <button type="button" className="payroll-xlsx-cancel-button" onClick={closePdfPreview}>Close</button>
              <button type="button" className="report-download-button" onClick={downloadPreviewedPdf}>Download PDF</button>
            </div>
            <iframe title="Payroll PDF preview" src={pdfPreview.url} className="w-full flex-1 bg-slate-100" />
          </div>
        </div>
      )}

      <div className="payroll-summary-grid">
        <div className="payroll-summary-card">
          <span>Selected period</span>
          <strong>{selectedPeriod.label} · {payrollMonthLabel.split(' ')[0]} {selectedPeriod.startDay}–{selectedPeriod.endDay}</strong>
        </div>
        <div className="payroll-summary-card">
          <span>Estimated salary credit</span>
          <strong>{calculatedCount === 0 ? 'Awaiting data' : formatCurrency(estimatedTotal)}</strong>
        </div>
        <div className="payroll-summary-card">
          <span>Total {usesSemiMonthlyPeriods ? 'period' : 'weekly'} deductions</span>
          <strong>{payrollStatus !== 'ready' ? 'Unavailable' : formatCurrency(estimatedDeductions)}</strong>
          {payrollStatus === 'ready' && missingContributionCount > 0 && (
            <small>{missingContributionCount} employees need contribution entries</small>
          )}
        </div>
        <div className="payroll-summary-card">
          <span>Estimated net pay</span>
          <strong>
            {payrollStatus !== 'ready' || calculatedCount === 0 || missingContributionCount > 0
              ? 'Awaiting complete data'
              : formatCurrency(estimatedNetTotal)}
          </strong>
        </div>
      </div>

      {payrollStatus === 'loading' && (
        <p className="payroll-contribution-message" role="status">
          Loading {usesSemiMonthlyPeriods ? 'payroll' : 'weekly payroll'} data…
        </p>
      )}
      {payrollStatus === 'error' && (
        <p className="payroll-contribution-message error" role="alert">
          Could not calculate final pay: {payrollError}
        </p>
      )}

      <div className="weekly-payroll-table-wrap" role="region" aria-label={`${getPayrollFrequencyLabel(payrollFrequency)} payroll details`} tabIndex="0">
        <table className="weekly-payroll-table">
          <thead>
            <tr>
              <th>Employee ID</th>
              <th className="payroll-sticky-name">Employee name</th>
              <th>Employment status</th>
              <th>Monthly rate</th>
              <th>Daily rate</th>
              <th>Present days</th>
              <th>Leave with Pay</th>
              <th>Total number of days</th>
              <th>Basic salary</th>
              <th>Regular holiday</th>
              <th>Overtime</th>
              <th>Special non-working holiday</th>
              <th>Salary credit</th>
              <th>SSS</th>
              <th>PhilHealth</th>
              <th>Pag-IBIG</th>
              <th>HDMF loan</th>
              <th>CA</th>
              <th>Late</th>
              <th>Und</th>
              <th>Others</th>
              <th>Total deduction</th>
              <th>Final net pay</th>
              <th>Record status</th>
            </tr>
          </thead>
          <tbody>
            {payrollRows.map((employee) => {
              const rowKey = `${selectedBranchId}:${selectedStartDate}:${selectedEndDate}:${employee.id}`
              const isSelected = selectedPayrollRowKey === rowKey
              return (
              <tr
                key={employee.id}
                className={isSelected ? 'selected' : ''}
                aria-selected={isSelected}
                tabIndex="0"
                onClick={() => setSelectedPayrollRowKey(rowKey)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedPayrollRowKey(rowKey)
                  }
                }}
              >
                <td>{employee.id}</td>
                <td className="payroll-sticky-name"><strong>{employee.name}</strong></td>
                <td>{employee.employmentClassification || '—'}</td>
                <td>{employee.monthlyRate === null ? 'Not set' : formatCurrency(employee.monthlyRate)}</td>
                <td>{employee.dailyRate === null ? 'Not set' : formatCurrency(employee.dailyRate)}</td>
                <td>{employee.hasAttendance ? employee.presentDays : '—'}</td>
                <td>{employee.hasAttendance ? employee.leaveWithPayDays : '—'}</td>
                <td>{employee.totalDays ?? '—'}</td>
                <td className="weekly-payroll-amount">
                  {employee.basicSalary === null ? '—' : formatCurrency(employee.basicSalary)}
                </td>
                <td>{formatCurrency(employee.holiday_regular_pay)}</td>
                <td>{formatCurrency(employee.overtime_pay)}</td>
                <td>{formatCurrency(employee.special_nonworking_holiday)}</td>
                <td className="weekly-payroll-amount">
                  {employee.salaryCredit === null ? '—' : formatCurrency(employee.salaryCredit)}
                </td>
                <td>{employee.hasContributions ? formatCurrency(employee.sss) : '—'}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.philhealth) : '—'}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.pagibig) : '—'}</td>
                <td>{formatCurrency(employee.hdmfLoanDeduction)}</td>
                <td>{formatCurrency(employee.cashAdvanceDeduction)}</td>
                <td>{formatCurrency(employee.lateDeduction)}</td>
                <td>{formatCurrency(employee.undertimeDeduction)}</td>
                <td>{formatCurrency(employee.otherDeduction)}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.totalDeductions) : '—'}</td>
                <td className="weekly-payroll-amount">
                  {employee.weeklyNet === null ? '—' : formatCurrency(employee.weeklyNet)}
                </td>
                <td>
                  <span className={`payroll-record-status ${employee.basicSalary === null || payrollStatus !== 'ready' ? 'incomplete' : 'ready'}`}>
                    {employee.basicSalary === null
                      ? 'Needs data'
                      : payrollStatus !== 'ready'
                        ? 'Needs contributions'
                        : !employee.hasContributions
                          ? 'Set contributions'
                          : 'Calculated'}
                  </span>
                </td>
              </tr>
              )
            })}
            {payrollRows.length === 0 && payrollStatus === 'ready' && (
              <tr><td className="employee-empty-state" colSpan="24">No active employees in this branch.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="payroll-calculation-note">
        Monthly rate is daily rate × 26. Total paid days include attendance marked Present, Present (Late), or Leave with Pay; basic salary is daily rate × total paid days. Salary credit adds regular holiday, overtime, and special non-working holiday pay. Late deduction is daily rate ÷ 8 ÷ 60 × recorded late minutes; Und is the separately entered undertime deduction for the period. Others includes employee-specific deductions entered with a description. Total deduction includes SSS, PhilHealth, Pag-IBIG, HDMF loan, cash advance (CA), late, Und, and Others. Final net pay is salary credit minus total deduction.
      </p>
    </section>
  )
}