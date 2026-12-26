# P21 HR and payroll

The full `pnpm verify` gate passed with 45 migrations in each ERP schema, six Jest tests, three ETA fixture tests, 11 builds, 21 browser tests, 17 API tests and BullMQ readiness.

The targeted test registered a department, position, shift, salary structure, employee and contract. It covered encrypted employee documents, signed device attendance, replay, paid and unpaid leave, manual absence and approved overtime. It checked that a changed input required recalculation before approval and that approved payroll locked the affected attendance and contract dates.

January payroll reconciled a gross salary of EGP 3,250, deductions of EGP 2,010 and a wage disbursement of EGP 1,240. Ledger assertions covered salary expense, withholding liability, wages payable, loan and advance recoveries. It verified replay-safe posting and payment, denied direct Treasury reversal of a payroll disbursement, checked coordinator permissions and displayed the printable payslip in Chromium.

The run used synthetic salary component rules and device events. Country-specific statutory rules and live device acceptance require approved configuration and authorized access. [HR and payroll API](api/HR_PAYROLL.md)
