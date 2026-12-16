-- New sign-in roles. Kept in their own migration: a new enum value cannot be used in the
-- transaction that adds it, and the next migration uses both.
--
-- store_manager: one branch. Approves cash advance and leave requests for that branch and
--                sees its employees, attendance and tuna consumption (read only).
-- employee:      the employee phone app (/employee). Linked to one row of public.employee.

alter type public.app_role add value if not exists 'store_manager';
alter type public.app_role add value if not exists 'employee';
