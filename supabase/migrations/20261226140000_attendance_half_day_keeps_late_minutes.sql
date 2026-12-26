-- Automatic facial attendance: a two-part shift is saved as 'half_day' after the first scan-out
-- until the second part is scanned out. It carries the late minutes of the first scan-in, which the
-- check below refused ("violates check constraint attendance_late_minutes_match_status"), so a late
-- employee could not scan out of the first part. 'half_day' may now keep late minutes. When the
-- second part is scanned out the day becomes 'present_late' with all late minutes, which payroll
-- deducts. Payroll and the attendance pages count late minutes only on 'present_late'.

alter table public.employee_attendance drop constraint if exists attendance_late_minutes_match_status;
alter table public.employee_attendance add constraint attendance_late_minutes_match_status check (
  (status = 'present_late' and late_minutes > 0)
  or (status = 'half_day' and late_minutes >= 0)
  or (status not in ('present_late', 'half_day') and late_minutes = 0)
);
