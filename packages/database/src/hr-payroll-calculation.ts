import { Prisma } from '@prisma/client';
import { hrConflict, hrDay, hrTomorrow } from './hr-context.js';

export const payrollEmployee = {
  contracts: { include: { shift: true, structure: { include: { components: { orderBy: { code: 'asc' as const } } } } },
    orderBy: { startsOn: 'asc' as const } },
  attendance: { orderBy: { date: 'asc' as const } },
  leaves: { where: { status: 'approved' as const }, orderBy: { startsOn: 'asc' as const } },
  loans: { where: { remaining: { gt: 0 } }, orderBy: [{ date: 'asc' as const }, { id: 'asc' as const }] },
} satisfies Prisma.HrEmployeeInclude;

type Employee = Prisma.HrEmployeeGetPayload<{ include: typeof payrollEmployee }>;
type Line = { kind: 'allowance' | 'overtime' | 'absence' | 'deduction' | 'recovery'; code: string; name: string;
  amount: string; accountId?: string; loanId?: string };
export type PaySnapshot = { lines: Line[]; contractIds: string[]; scheduledDays: number; absenceDays: number;
  paidLeaveDays: number; unpaidLeaveDays: number; workedMinutes: number; overtimeMinutes: number };
export const payUnits = (amount: Prisma.Decimal | string) => BigInt(new Prisma.Decimal(amount).toFixed(4).replace('.', ''));
export function payString(value: bigint) {
  const digits = (value < 0n ? -value : value).toString().padStart(5, '0');
  return (value < 0n ? '-' : '') + digits.slice(0, -4) + '.' + digits.slice(-4);
}
const min = (left: bigint, right: bigint) => left < right ? left : right;
const rounded = (amount: bigint, numerator: number | bigint, denominator: number | bigint) =>
  (amount * BigInt(numerator) * 2n + BigInt(denominator)) / (BigInt(denominator) * 2n);

export function payrollCalendar(start: Date, end: Date) {
  const days: Date[] = [];
  for (let day = start; day <= end; day = hrTomorrow(day)) days.push(day);
  return days;
}

export function calculatePayslip(employee: Employee, period: Date[], currency: string) {
  const periodEnd = period.at(-1)!;
  const active = period.filter((day) => day >= employee.hiredOn && (!employee.endedOn || day <= employee.endedOn));
  const attendance = new Map(employee.attendance.map((record) => [hrDay(record.date), record]));
  const snapshot: PaySnapshot = { lines: [], contractIds: [], scheduledDays: 0, absenceDays: 0, paidLeaveDays: 0,
    unpaidLeaveDays: 0, workedMinutes: 0, overtimeMinutes: 0 };
  let covered = 0;
  let base = 0n;
  let earned = 0n;
  let deducted = 0n;
  function record(kind: Line['kind'], code: string, name: string, amount: bigint, links: Pick<Line, 'accountId' | 'loanId'> = {}) {
    if (amount === 0n) return;
    snapshot.lines.push({ kind, code, name, amount: payString(amount), ...links });
    if (kind === 'allowance' || kind === 'overtime') earned += amount;
    else deducted += amount;
  }

  for (const contract of employee.contracts) {
    const days = active.filter((day) => day >= contract.startsOn && (!contract.endsOn || day <= contract.endsOn));
    if (!days.length) continue;
    covered += days.length;
    snapshot.contractIds.push(contract.id);
    const salary = payUnits(contract.monthlySalary);
    const termBase = rounded(salary, days.length, period.length);
    base += termBase;
    let absenceDays = 0;
    let overtimeMinutes = 0;
    const workweek = new Set(contract.shift.weekdays);
    for (const day of days) {
      const record = attendance.get(hrDay(day));
      const leave = employee.leaves.find((item) => item.startsOn <= day && item.endsOn >= day);
      const scheduled = workweek.has(day.getUTCDay());
      if (scheduled) {
        snapshot.scheduledDays += 1;
        if (leave) {
          if (leave.paid) snapshot.paidLeaveDays += 1;
          else { snapshot.unpaidLeaveDays += 1; absenceDays += 1; }
        } else if (!record || record.status === 'absent') {
          snapshot.absenceDays += 1;
          if (contract.deductAbsence) absenceDays += 1;
        }
      }
      if (!leave) {
        snapshot.workedMinutes += record?.workedMinutes ?? 0;
        overtimeMinutes += record?.overtimeApprovedMinutes ?? 0;
      }
    }
    const expectedDays = period.filter((day) => workweek.has(day.getUTCDay())).length;
    if (absenceDays && expectedDays) record('absence','ABSENCE','Unpaid days',min(termBase, rounded(salary, absenceDays, expectedDays)));
    snapshot.overtimeMinutes += overtimeMinutes;
    record('overtime','OVERTIME','Approved overtime',rounded(payUnits(contract.overtimeHourly), overtimeMinutes, 60));
    for (const component of contract.structure.components) {
      const amount = component.formula === 'percentage'
        ? rounded(termBase, payUnits(component.value), 1_000_000)
        : rounded(payUnits(component.value), days.length, period.length);
      record(component.kind === 'earning' ? 'allowance' : 'deduction', component.code, component.name, amount,
        component.accountId ? { accountId: component.accountId } : {});
    }
  }
  if (covered !== active.length) throw hrConflict();
  const gross = base + earned;
  if (deducted > gross) throw hrConflict();
  for (const loan of employee.loans.filter((item) => item.date <= periodEnd)) {
    record('recovery',loan.kind === 'advance' ? 'ADVANCE' : 'LOAN',loan.reference,
      min(min(payUnits(loan.remaining), payUnits(loan.installment)), gross - deducted),
      { accountId: loan.receivableAccountId, loanId: loan.id });
  }
  return { employeeId: employee.id, employeeName: employee.name, currency, base: payString(base), gross: payString(gross),
    deductions: payString(deducted), net: payString(gross - deducted), snapshot };
}
