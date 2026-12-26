import { Prisma, type HrLoanKind, type HrPayrollRun, type PrismaClient } from '@prisma/client';
import { calculatePayslip, payrollCalendar, payrollEmployee, payString, payUnits, type PaySnapshot } from './hr-payroll-calculation.js';
import { hrContext, hrConflict, hrDate, hrDay, hrFingerprint, hrToday, type HrPayment } from './hr-context.js';
import { writeLedgerLines } from './ledger.js';
import type { CompanyScope } from './organizations.js';

type CreateRun = { month: string; branchId: string; reference: string; journalId: string; expenseAccountId: string;
  payableAccountId: string; idempotencyKey: string };
type Post = { date: string; idempotencyKey: string };
type Loan = HrPayment & { kind: HrLoanKind; amount: string; installment: string; receivableAccountId: string };

const runJournal = { select: { id: true, number: true, date: true } } as const;
const runSettlement = { select: { id: true, number: true, date: true, amount: true } } as const;
const runLinks = { payrollEntry: runJournal, settlement: runSettlement } as const;
const byEmployee = [{ employeeName: 'asc' }, { employeeId: 'asc' }] satisfies Prisma.HrPayslipOrderByWithRelationInput[];

export function hrPayroll(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { run, key, replay, company, employee, requireGrant, disburse } = hrContext(database, actorId, scope);
  const read = (tx: Prisma.TransactionClient, id: string) => tx.hrPayrollRun.findUniqueOrThrow({ where: key(id),
    include: { ...runLinks, payslips: { orderBy: byEmployee } } });

  async function prepare(tx: Prisma.TransactionClient, payroll: HrPayrollRun, currency: string) {
    const dateRange = { gte: payroll.startsOn, lte: payroll.endsOn };
    const people = await tx.hrEmployee.findMany({ where: { ...scope, branchId: payroll.branchId, hiredOn: { lte: payroll.endsOn },
      OR: [{ endedOn: null }, { endedOn: { gte: payroll.startsOn } }] }, orderBy: { id: 'asc' },
      include: {
        ...payrollEmployee,
        attendance: { ...payrollEmployee.attendance, where: { date: dateRange } },
        contracts: { ...payrollEmployee.contracts, where: { startsOn: { lte: payroll.endsOn },
          OR: [{ endsOn: null }, { endsOn: { gte: payroll.startsOn } }] } },
        leaves: { ...payrollEmployee.leaves, where: { status: 'approved', startsOn: { lte: payroll.endsOn }, endsOn: { gte: payroll.startsOn } } },
        loans: { ...payrollEmployee.loans, where: { ...payrollEmployee.loans.where, date: { lte: payroll.endsOn } } },
      },
    });
    if (!people.length) throw hrConflict();
    const calendar = payrollCalendar(payroll.startsOn, payroll.endsOn);
    const slips = people.map((person) => calculatePayslip(person, calendar, currency));
    return { slips, digest: hrFingerprint(slips) };
  }

  return {
    list(page: number, branchId?: string) {
      return run(async (tx) => {
        await requireGrant(tx, branchId ?? null, 'payroll', branchId === undefined);
        const where = { ...scope, branchId };
        const [rows, total] = await Promise.all([tx.hrPayrollRun.findMany({ where, orderBy: [{ startsOn: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 25, take: 25, include: { ...runLinks, branch: true, _count: { select: { payslips: true } } } }), tx.hrPayrollRun.count({ where })]);
        return { rows, total, page, pageSize: 25 };
      });
    },
    detail(id: string) { return run((tx) => read(tx, id)); },
    create(data: CreateRun) {
      return run(async (tx) => {
        await requireGrant(tx, data.branchId, 'payroll');
        const fingerprint = hrFingerprint(data);
        const existing = await tx.hrPayrollRun.findUnique({ where: replay(data.idempotencyKey) });
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw hrConflict();
          return existing;
        }
        const { month, ...fields } = data;
        const startsOn = hrDate(month + '-01');
        const endsOn = new Date(Date.UTC(startsOn.getUTCFullYear(), startsOn.getUTCMonth() + 1, 0));
        const [journal, expenseAccount, payableAccount] = await Promise.all([
          tx.ledgerJournal.findFirst({ where: { ...scope, id: data.journalId, type: 'general' }, select: { id: true } }),
          tx.ledgerAccount.findFirst({ where: { ...scope, id: data.expenseAccountId, type: 'expense', active: true, postable: true }, select: { id: true } }),
          tx.ledgerAccount.findFirst({ where: { ...scope, id: data.payableAccountId, type: 'liability', active: true, postable: true }, select: { id: true } }),
        ]);
        if (!journal || !expenseAccount || !payableAccount) throw hrConflict();
        return tx.hrPayrollRun.create({ data: { ...scope, ...fields, startsOn, endsOn, fingerprint, createdById: actorId } });
      }, true);
    },
    calculate(id: string) {
      return run(async (tx) => {
        const payroll = await tx.hrPayrollRun.findUniqueOrThrow({ where: key(id) });
        await requireGrant(tx, payroll.branchId, 'payroll');
        if (payroll.status !== 'draft' && payroll.status !== 'calculated') throw hrConflict();
        const { baseCurrency } = await company(tx);
        const { slips, digest } = await prepare(tx, payroll, baseCurrency);
        if (payroll.calculationDigest === digest && payroll.status === 'calculated') return read(tx, id);
        await tx.hrPayslip.deleteMany({ where: { ...scope, runId: id } });
        await tx.hrPayslip.createMany({ data: slips.map((slip) => ({ ...scope, ...slip, runId: id })) });
        await tx.hrPayrollRun.update({ where: key(id), data: { status: 'calculated', calculationDigest: digest } });
        return read(tx, id);
      }, true);
    },
    approve(id: string, decision: 'approve' | 'reopen') {
      return run(async (tx) => {
        const payroll = await tx.hrPayrollRun.findUniqueOrThrow({ where: key(id) });
        await requireGrant(tx, payroll.branchId, 'approve');
        if (decision === 'reopen') {
          if (payroll.status === 'calculated') return read(tx, id);
          if (payroll.status !== 'approved') throw hrConflict();
          await tx.hrPayrollRun.update({ where: key(id), data: { status: 'calculated', approvedAt: null, approvedById: null } });
          return read(tx, id);
        }
        if (payroll.status === 'approved') return read(tx, id);
        if (payroll.status !== 'calculated') throw hrConflict();
        const { baseCurrency, timeZone } = await company(tx);
        if (hrDay(payroll.endsOn) > hrToday(timeZone) || (await prepare(tx, payroll, baseCurrency)).digest !== payroll.calculationDigest) throw hrConflict();
        await tx.hrPayrollRun.update({ where: key(id), data: { status: 'approved', approvedAt: new Date(), approvedById: actorId } });
        return read(tx, id);
      }, true);
    },
    post(id: string, data: Post) {
      return run(async (tx) => {
        const payroll = await read(tx, id);
        await requireGrant(tx, payroll.branchId, 'post');
        const fingerprint = hrFingerprint({ id, data });
        if (payroll.status === 'posted' || payroll.status === 'paid') {
          if (payroll.postingFingerprint !== fingerprint) throw hrConflict();
          return payroll;
        }
        const { baseCurrency, timeZone } = await company(tx);
        const date = hrDate(data.date);
        if (payroll.status !== 'approved' || date < payroll.endsOn || data.date > hrToday(timeZone)) throw hrConflict();
        const postings = new Map<string, bigint>();
        const add = (accountId: string, amount: bigint) => postings.set(accountId, (postings.get(accountId) ?? 0n) + amount);
        const recoveries = new Map<string, bigint>();
        for (const slip of payroll.payslips) {
          add(payroll.expenseAccountId, payUnits(slip.gross));
          add(payroll.payableAccountId, -payUnits(slip.net));
          for (const line of (slip.snapshot as unknown as PaySnapshot).lines) {
            if (line.kind === 'absence') add(payroll.expenseAccountId, -payUnits(line.amount));
            if (line.kind === 'deduction' || line.kind === 'recovery') {
              if (!line.accountId || line.accountId === payroll.payableAccountId) throw hrConflict();
              add(line.accountId, -payUnits(line.amount));
              if (line.loanId) recoveries.set(line.loanId, (recoveries.get(line.loanId) ?? 0n) + payUnits(line.amount));
            }
          }
        }
        const lines = [...postings].filter(([, amount]) => amount !== 0n).sort(([left],[right]) => left.localeCompare(right));
        if (lines.length < 2) throw hrConflict();
        for (const [loanId, value] of recoveries) {
          const amount = payString(value);
          const updated = await tx.hrLoan.updateMany({ where: { ...scope, id: loanId, remaining: { gte: amount } },
            data: { remaining: { decrement: amount } } });
          if (updated.count !== 1) throw hrConflict();
        }
        const entry = await tx.ledgerEntry.create({ data: { ...scope, date, journalId: payroll.journalId, description: payroll.reference,
          currency: baseCurrency, baseCurrency, rate: '1', rateDate: date, rateSource: 'base', idempotencyKey: data.idempotencyKey,
          fingerprint, sourceType: 'payroll', sourceId: id, sourceEvent: 'posted' }, select: { id: true } });
        await writeLedgerLines(tx, scope, entry.id, lines.map(([accountId, amount]) => ({
          accountId, debit: amount > 0n ? payString(amount) : '0', credit: amount < 0n ? payString(-amount) : '0',
        })), '1');
        await tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId }, select: { id: true } });
        await tx.hrPayrollRun.update({ where: key(id), data: { status: 'posted', payrollEntryId: entry.id, postedOn: date, postingFingerprint: fingerprint } });
        return read(tx, id);
      }, true);
    },
    pay(id: string, data: HrPayment) {
      return run(async (tx) => {
        const payroll = await read(tx, id);
        await requireGrant(tx, payroll.branchId, 'pay');
        const fingerprint = hrFingerprint({ id, data });
        if (payroll.status === 'paid') {
          if (payroll.paymentFingerprint !== fingerprint) throw hrConflict();
          return payroll;
        }
        const date = hrDate(data.date);
        if (payroll.status !== 'posted' || !payroll.postedOn || date < payroll.postedOn || data.date > hrToday((await company(tx)).timeZone)) throw hrConflict();
        const amount = payroll.payslips.reduce((sum, slip) => sum.plus(slip.net), new Prisma.Decimal(0));
        const settlementId = amount.gt(0)
          ? await disburse(tx, 'payroll', payroll.branchId, payroll.payableAccountId, amount, data, fingerprint)
          : null;
        await tx.hrPayrollRun.update({ where: key(id), data: { status: 'paid', paidOn: date, settlementId, paymentFingerprint: fingerprint } });
        return read(tx, id);
      }, true);
    },
    loan(id: string, data: Loan) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'pay');
        const fingerprint = hrFingerprint({ id, data });
        const prior = await tx.hrLoan.findUnique({ where: replay(data.idempotencyKey) });
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw hrConflict();
          return prior;
        }
        const date = hrDate(data.date);
        const amount = new Prisma.Decimal(data.amount);
        if (date < person.hiredOn || (person.endedOn && date > person.endedOn) ||
          data.date > hrToday((await company(tx)).timeZone) || amount.lt(data.installment)) throw hrConflict();
        await tx.ledgerAccount.findFirstOrThrow({ where: { ...scope, id: data.receivableAccountId, type: 'asset', active: true, postable: true }, select: { id: true } });
        const settlementId = await disburse(tx,'employeeLoan',person.branchId,data.receivableAccountId,amount,data,fingerprint);
        return tx.hrLoan.create({ data: { ...scope, employeeId: id, kind: data.kind, date, reference: data.reference, amount, remaining: amount,
          installment: data.installment, receivableAccountId: data.receivableAccountId, settlementId, idempotencyKey: data.idempotencyKey, fingerprint } });
      }, true);
    },
    payslip(runId: string, id: string) {
      return run(async (tx) => {
        const payroll = await tx.hrPayrollRun.findUniqueOrThrow({ where: key(runId) });
        if (payroll.status === 'draft' || payroll.status === 'calculated') throw hrConflict();
        const slip = await tx.hrPayslip.findFirstOrThrow({ where: { ...scope, id, runId } });
        return { slip, period: { start: payroll.startsOn, end: payroll.endsOn, status: payroll.status }, company: await company(tx) };
      });
    },
  };
}
