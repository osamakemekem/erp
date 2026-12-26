# HR and payroll API

The Company Workspace maintains departments, positions, employees, effective-dated contracts, shifts, employee documents, attendance, leave, and salary structures. The branch grant determines which employee records can be read or changed. Documents and salary details require their specific grants. Documents accept PDF, PNG and JPEG files up to 180 KB and are encrypted in the database.

Routes are relative to `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/hr`.

| Method and route | Behavior |
| --- | --- |
| GET `/setup` | Lists visible HR settings and eligible accounting and Treasury options. |
| POST `/departments`, `/positions`, `/shifts` | Creates organization and shift records. Workdays use Sunday as 0 and Saturday as 6. |
| POST `/structures`, `/structures/{id}/components` | Configures fixed or percentage-of-base allowances and deductions. Deduction accounts are assigned explicitly. Contracts reference the configured structure. |
| GET and POST `/employees` | Lists and registers employees. |
| GET and PATCH `/employees/{id}` | Reads the selected month using `month=YYYY-MM` or updates employment details. The creation audit is visible to users with HR management access to the employee's branch. |
| GET `/employees/import-template`, POST `/employees/import-preview` and POST `/employees/import` | Downloads the CSV template, previews rows and confirms an atomic employee import. |
| POST `/employees/{id}/contracts` | Records a nonoverlapping contract with a shift, pay structure, base salary, overtime rate and absence policy. |
| PATCH `/employees/{id}/contracts/{contractId}/end` | Ends an existing contract without changing approved payroll. |
| POST `/employees/{id}/documents` and GET `/employees/{id}/documents/{documentId}` | Uploads and downloads authorized employee documents. Transfer uses base64. |
| POST `/employees/{id}/attendance` | Records a present, absent or excused day. A present day includes check-in and check-out timestamps. |
| PATCH `/employees/{id}/attendance/{attendanceId}/overtime` | Approves minutes within the recorded overtime. |
| POST `/employees/{id}/leaves` and PATCH `/employees/{id}/leaves/{leaveId}` | Requests and approves, rejects or cancels paid or unpaid leave. |
| POST `/devices` and PATCH `/devices/{id}` | Registers a branch device, rotates its signing key or deactivates it. |
| POST `/employees/{id}/loans` | Disburses a loan or advance through Treasury and stores the recovery installment. |
| GET and POST `/payroll` | Lists payrolls or starts a branch run for one calendar month. |
| GET `/payroll/{id}` | Reads calculation results and ledger or Treasury links. |
| PATCH `/payroll/{id}/calculate` and `/payroll/{id}/approve` | Calculates a payroll snapshot, approves it or reopens it before posting. |
| PATCH `/payroll/{id}/post` and `/payroll/{id}/pay` | Posts wages, deductions and recoveries, then records the wage disbursement through Treasury. |
| GET `/payroll/{id}/payslips/{payslipId}` | Returns the approved payslip and payroll period for printing. |

The calculation prorates base pay and fixed components for contract coverage over the calendar month. Approved overtime uses the contract's hourly rate. Unpaid leave and contract-configured absence deductions use scheduled workdays. Loan and advance recoveries use available net wages, outstanding balances and installments. Review the calculation before approval. If inputs change before approval, calculate again. Approved payroll locks the relevant time records. Posting and payment use idempotency keys and separate accounting and Treasury permissions.

Percentages, amounts and posting accounts are company configuration. The local fixtures exercise these rules with synthetic rates. Country-specific statutory configuration and live attendance hardware acceptance remain open.

## Employee import

Use **HR and payroll → Employees → Import employees** for a CSV or Excel template, preview and confirmation. The template uses `code,name,branchCode,positionCode,hiredOn,email,phone` in that order. Use the existing company branch and HR position codes and an ISO `YYYY-MM-DD` hire date. Leave optional email and phone cells empty when unavailable. [Import file formats](MASTER_DATA.md#import-file-formats)

Preview reports the status of each row without changing employee records. Users need HR view and management permission for every branch referenced by an import. Confirmation rechecks the file and all permissions under the company write lock. An exact match for a current employee counts as already present. Invalid values, unavailable references and conflicting codes reject the full batch. A successful response reports the number of created and already present employees. New records receive one actor and time audit entry whether registered manually or imported. Employee records created before this audit may have a null creation entry.

## Attendance adapter

Send `POST /api/v1/hr-attendance/{deviceId}/deliveries` with JSON containing `deliveryId` and `rows`. Each row supplies the branch employee's `employeeCode`, ISO business `date`, attendance `status`, a `reference` and, for present days, ISO `clockIn` and `clockOut` with offsets. ERP stores clock records and the source reference. The adapter supplies attendance events derived from its device.

Use `X-ERP-Timestamp` and `X-ERP-Signature` with the signed-byte format documented for the store protocol, substituting the device UUID for the connection UUID. An accepted delivery returns HTTP 202. An identical delivery replays its receipt. A changed delivery with an existing ID or an attempt to replace a different record returns HTTP 409. [Signature format](COMMERCE.md)
