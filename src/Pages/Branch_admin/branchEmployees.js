import { listBranchEmployees } from '../../lib/supabase'

const statusLabels = {
  not_marked: 'Not marked',
  present: 'Present',
  present_late: 'Present (Late)',
  half_day: 'Half Day',
  absent: 'Absent',
  maternity_leave: 'Maternity Leave',
  paternity_leave: 'Paternity Leave',
  authorized_leave: 'Authorized Leave',
  birthday_leave: 'Birthday Leave',
  sick_leave: 'Sick Leave',
  emergency_leave: 'Emergency Leave',
  vl_with_pay: 'Leave with Pay',
  vl_without_pay: 'VL without Pay',
  day_off: 'Day Off'
}

export async function getBranchEmployees(sessionToken) {
  const { data, error } = await listBranchEmployees(sessionToken)
  return {
    employees: (data ?? []).map((employee) => ({
      id: employee.employee_code,
      name: employee.name,
      position: employee.employee_position,
      dailyRate: employee.daily_rate === null || employee.daily_rate === undefined
        ? null
        : Number(employee.daily_rate),
      todayStatus: statusLabels[employee.today_status] ?? 'Not marked',
      address: employee.address ?? '',
      placeOfBirth: employee.place_of_birth ?? '',
      gender: employee.gender ?? '',
      civilStatus: employee.civil_status ?? '',
      birthday: employee.birthday ?? '',
      email: employee.email ?? '',
      phone: employee.phone ?? '',
      emergencyContactName: employee.emergency_contact_name ?? '',
      emergencyContactNumber: employee.emergency_contact_number ?? '',
      emergencyContactRelationship: employee.emergency_contact_relationship ?? '',
      hireDate: employee.hire_date ?? '',
      probationaryDate: employee.probationary_start_date ?? '',
      regularDate: employee.regular_start_date ?? '',
      tinNumber: employee.tin_number ?? '',
      sssNumber: employee.sss_number ?? '',
      pagibigNumber: employee.pagibig_number ?? '',
      philhealthNumber: employee.philhealth_number ?? '',
      employmentClassification: employee.employment_classification ?? ''
    })),
    error
  }
}
