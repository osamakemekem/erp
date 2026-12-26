import { randomUUID } from 'node:crypto';
import { Prisma, type HrAttendanceStatus, type PrismaClient } from '@prisma/client';
import { hrContext, hrConflict, hrDate, hrFingerprint, hrToday, hrUnavailable } from './hr-context.js';
import type { CompanyScope } from './organizations.js';
import { openSecret, sealSecret, verifySignedDelivery } from './sealed-secrets.js';

type Name = { code: string; name: string };
type EmployeeInput = { branchId: string; positionId: string; code: string; name: string; email: string | null; phone: string | null; hiredOn: string };
type EmployeeImportInput = Omit<EmployeeInput, 'branchId' | 'positionId'> & { branchCode: string; positionCode: string };
type DocumentInput = { category: string; name: string; mimeType: string; contents: string; expiresOn: string | null };
type AttendanceInput = { date: string; status: HrAttendanceStatus; clockIn: string | null; clockOut: string | null; reference: string };
type ContractInput = { shiftId: string; structureId: string; reference: string; startsOn: string; endsOn: string | null;
  monthlySalary: string; overtimeHourly: string; deductAbsence: boolean };
type DeviceInput = Name & { branchId: string; provider: string; signingKey: string; active: boolean };
type Delivery = { deliveryId: string; rows: (AttendanceInput & { employeeCode: string })[] };
type DeviceUpdate = { name: string; active: boolean; version: number; signingKey?: string };
const devicePurpose = 'erp:hr:attendance-credential:v1';
const documentPurpose = 'erp:hr:employee-document:v1';
const deviceFields = { id: true, code: true, name: true, branchId: true, provider: true, active: true, version: true } satisfies Prisma.HrAttendanceDeviceSelect;
const documentFields = { id: true, category: true, name: true, mimeType: true, expiresOn: true, createdAt: true } satisfies Prisma.HrEmployeeDocumentSelect;
const employeeInclude = { position: { include: { department: true } }, branch: { select: { id: true, code: true, name: true } } } as const;

function dayInCompany(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function documentBuffer(input: DocumentInput) {
  const bytes = Buffer.from(input.contents, 'base64');
  const magic = bytes.subarray(0, 8).toString('hex');
  const valid = input.mimeType === 'application/pdf' ? magic.startsWith('255044462d')
    : input.mimeType === 'image/png' ? magic === '89504e470d0a1a0a'
      : input.mimeType === 'image/jpeg' && magic.startsWith('ffd8ff');
  if (!valid || bytes.length > 180_000 || bytes.toString('base64') !== input.contents) throw hrConflict();
  return bytes;
}

export function hrDirectory(database: PrismaClient, actorId: string, scope: CompanyScope, secret: string) {
  const { tenantId, companyId } = scope;
  const { run, key, company, employee, allowed, requireGrant } = hrContext(database, actorId, scope);

  async function inspectEmployees(tx: Prisma.TransactionClient, records: EmployeeImportInput[]) {
    await requireGrant(tx, null, 'manage', true);
    if (!records.length) return [];
    const counts = new Map<string, number>();
    for (const { code } of records) counts.set(code, (counts.get(code) ?? 0) + 1);
    const [branches, positions, existing] = await Promise.all([
      tx.$queryRaw<{ id: string; code: string }[]>`SELECT id,code FROM "OrgBranch"
        WHERE "tenantId"=${tenantId}::uuid AND "companyId"=${companyId}::uuid
          AND code=ANY(${records.map(({ branchCode }) => branchCode)}::text[])
          AND hr_scope("tenantId","companyId",id,'manage')`,
      tx.hrPosition.findMany({ where: { ...scope, code: { in: records.map(({ positionCode }) => positionCode) } }, select: { id: true, code: true } }),
      tx.hrEmployee.findMany({ where: { ...scope, code: { in: [...counts.keys()] } },
        select: { code: true, branchId: true, positionId: true, name: true, email: true, phone: true, hiredOn: true, endedOn: true } }),
    ]);
    const branchIds = new Map(branches.map(({ code, id }) => [code,id]));
    const positionIds = new Map(positions.map(({ code, id }) => [code,id]));
    const employees = new Map(existing.map((record) => [record.code,record]));
    return records.map(({ branchCode, positionCode, code, name, email, phone, hiredOn }) => {
      if ((counts.get(code) ?? 0) > 1) return { status: 'duplicate' } as const;
      const branchId = branchIds.get(branchCode);
      const positionId = positionIds.get(positionCode);
      if (!branchId || !positionId) return { status: 'missingReference', problems: [
        ...(!branchId ? ['branchCode'] : []), ...(!positionId ? ['positionCode'] : []),
      ] } as const;
      const record = employees.get(code);
      const hireDate = hrDate(hiredOn);
      if (record) {
        const same = !record.endedOn && record.branchId === branchId && record.positionId === positionId && record.name === name
          && record.email === email && record.phone === phone && record.hiredOn.getTime() === hireDate.getTime();
        return { status: same ? 'existing' : 'conflict' } as const;
      }
      return { status: 'ready', data: { ...scope, branchId, positionId, code, name, email, phone, hiredOn: hireDate } } as const;
    });
  }

  async function schedule(tx: Prisma.TransactionClient, employeeId: string, day: Date) {
    const [row] = await tx.$queryRaw<{ scheduled: number; break_minutes: number }[]>`
      SELECT * FROM hr_scheduled_minutes(${tenantId}::uuid,${companyId}::uuid,${employeeId}::uuid,${day}::date)
    `;
    if (!row) throw hrConflict();
    return row;
  }

  async function writeAttendance(tx: Prisma.TransactionClient, employeeId: string, data: AttendanceInput, timeZone: string, deviceId: string | null) {
    const person = await employee(tx, employeeId);
    await requireGrant(tx, person.branchId, 'attendance');
    const date = hrDate(data.date);
    if (date < person.hiredOn || (person.endedOn && date > person.endedOn) || data.date > hrToday(timeZone)) throw hrConflict();
    const shift = await schedule(tx, employeeId, date);
    const clockIn = data.clockIn ? new Date(data.clockIn) : null;
    const clockOut = data.clockOut ? new Date(data.clockOut) : null;
    const minutes = clockIn && clockOut ? Math.floor((clockOut.getTime() - clockIn.getTime()) / 60_000) : 0;
    if (clockIn && (dayInCompany(clockIn, timeZone) !== data.date || minutes <= shift.break_minutes || minutes > 1440 ||
      (clockOut && clockOut > new Date()))) throw hrConflict();
    const workedMinutes = clockIn ? minutes - shift.break_minutes : 0;
    const fields = { deviceId, status: data.status, clockIn, clockOut, workedMinutes, reference: data.reference };
    const prior = await tx.hrAttendanceDay.findUnique({ where: { tenantId_companyId_employeeId_date: { ...scope, employeeId, date } } });
    if (prior) {
      if (deviceId) {
        if (prior.deviceId !== deviceId || prior.status !== fields.status ||
          prior.clockIn?.getTime() !== clockIn?.getTime() || prior.clockOut?.getTime() !== clockOut?.getTime()) throw hrConflict();
        return prior;
      }
      return tx.hrAttendanceDay.update({ where: key(prior.id), data: { ...fields, overtimeApprovedMinutes: 0, updatedAt: new Date() } });
    }
    return tx.hrAttendanceDay.create({ data: { ...scope, ...fields, employeeId, date } });
  }

  return {
    previewEmployeeImport(records: EmployeeImportInput[]) {
      return run(async (tx) => (await inspectEmployees(tx, records)).map(({ status, problems }) => ({ status, problems })));
    },
    commitEmployeeImport(records: EmployeeImportInput[]) {
      return run(async (tx) => {
        const plan = await inspectEmployees(tx, records);
        if (plan.some(({ status }) => status !== 'ready' && status !== 'existing')) throw hrConflict();
        const ready = plan.flatMap(({ data }) => data ? [data] : []);
        if (ready.length) await tx.hrEmployee.createMany({ data: ready });
        return { created: ready.length, existing: records.length - ready.length };
      }, true);
    },
    setup() {
      return run(async (tx) => {
        const options = { id: true, code: true, name: true } as const;
        const [current, departments, positions, shifts, structures, devices, branches, settings, payrollSettings, accounts, journals, cash, methods] = await Promise.all([
          company(tx),
          tx.hrDepartment.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.hrPosition.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.hrShift.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.hrPayStructure.findMany({ where: scope, orderBy: { code: 'asc' }, include: { components: { orderBy: { code: 'asc' } } } }),
          tx.hrAttendanceDevice.findMany({ where: scope, orderBy: { code: 'asc' }, select: deviceFields }),
          tx.$queryRaw<{ id: string; name: string; manage: boolean; attendance: boolean; payroll: boolean; approve: boolean; post: boolean; pay: boolean }[]>`
            SELECT id,name,hr_scope("tenantId","companyId",id,'manage') AS manage,
              hr_scope("tenantId","companyId",id,'attendance') AS attendance,hr_scope("tenantId","companyId",id,'payroll') AS payroll,
              hr_scope("tenantId","companyId",id,'approve') AS approve,hr_scope("tenantId","companyId",id,'post') AS post,
              hr_scope("tenantId","companyId",id,'pay') AS pay
            FROM "OrgBranch" WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid
              AND hr_scope("tenantId","companyId",id,'view') ORDER BY name,id
          `,
          allowed(tx, null, 'manage'), allowed(tx, null, 'payroll'),
          tx.ledgerAccount.findMany({ where: { ...scope, postable: true, active: true }, select: { ...options, type: true }, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: scope, select: { ...options, type: true }, orderBy: { code: 'asc' } }),
          tx.treasuryAccount.findMany({ where: { ...scope, active: true }, select: { ...options, branchId: true, kind: true }, orderBy: { code: 'asc' } }),
          tx.treasuryMethod.findMany({ where: { ...scope, active: true }, select: { ...options, kind: true }, orderBy: { code: 'asc' } }),
        ]);
        return { ...current, departments, positions, shifts, structures, devices, branches, settings, payrollSettings, accounts, journals, cash, methods };
      });
    },
    addDepartment(data: Name) {
      return run(async (tx) => { await requireGrant(tx, null, 'manage'); return tx.hrDepartment.create({ data: { ...scope, ...data } }); }, true);
    },
    addPosition(data: Name & { departmentId: string }) {
      return run(async (tx) => { await requireGrant(tx, null, 'manage'); return tx.hrPosition.create({ data: { ...scope, ...data } }); }, true);
    },
    addShift(data: Name & { startMinute: number; durationMinutes: number; unpaidBreakMinutes: number; weekdays: number[] }) {
      return run(async (tx) => { await requireGrant(tx, null, 'manage'); return tx.hrShift.create({ data: { ...scope, ...data } }); }, true);
    },
    addStructure(data: Name) {
      return run(async (tx) => { await requireGrant(tx, null, 'payroll'); return tx.hrPayStructure.create({ data: { ...scope, ...data } }); }, true);
    },
    addComponent(structureId: string, data: Name & { kind: 'earning' | 'deduction'; formula: 'fixed' | 'percentage'; value: string; accountId: string | null }) {
      return run(async (tx) => {
        await requireGrant(tx, null, 'payroll');
        if (data.accountId) await tx.ledgerAccount.findFirstOrThrow({ where: { ...scope, id: data.accountId, active: true,
          postable: true, type: { in: ['liability','asset'] } }, select: { id: true } });
        if (await tx.hrContract.findFirst({ where: { ...scope, structureId }, select: { id: true } })) throw hrConflict();
        return tx.hrPayComponent.create({ data: { ...scope, ...data, structureId } });
      }, true);
    },
    employees(page: number, branchId?: string) {
      return run(async (tx) => {
        const where = { ...scope, branchId };
        const [rows, total] = await Promise.all([tx.hrEmployee.findMany({ where, orderBy: { code: 'asc' },
          skip: (page - 1) * 30, take: 30, include: employeeInclude }), tx.hrEmployee.count({ where })]);
        return { rows, total, page, pageSize: 30 };
      });
    },
    detail(id: string, month: string) {
      return run(async (tx) => {
        const person = await tx.hrEmployee.findUniqueOrThrow({ where: key(id), include: employeeInclude });
        const from = hrDate(month + '-01');
        const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
        const where = { ...scope, employeeId: id };
        const [contracts, documents, attendance, leaves, loans, slips, creation] = await Promise.all([
          tx.hrContract.findMany({ where, orderBy: { startsOn: 'desc' }, include: { structure: true, shift: true } }),
          tx.hrEmployeeDocument.findMany({ where, orderBy: { createdAt: 'desc' }, select: documentFields }),
          tx.hrAttendanceDay.findMany({ where: { ...where, date: { gte: from, lt: next } }, orderBy: { date: 'asc' } }),
          tx.hrLeave.findMany({ where: { ...where, startsOn: { lt: next }, endsOn: { gte: from } }, orderBy: { startsOn: 'asc' } }),
          tx.hrLoan.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }] }),
          tx.hrPayslip.findMany({ where: { ...where, run: { startsOn: from, status: { in: ['approved','posted','paid'] } } },
            orderBy: { id: 'asc' }, select: { id: true, runId: true, gross: true, deductions: true, net: true, currency: true } }),
          tx.hrEmployeeCreation.findUnique({ where: { tenantId_companyId_employeeId: where }, select: { actorId: true, createdAt: true } }),
        ]);
        return { person, contracts, documents, attendance, leaves, loans, slips, creation };
      });
    },
    addEmployee(data: EmployeeInput) {
      return run(async (tx) => {
        await requireGrant(tx, data.branchId, 'manage');
        return tx.hrEmployee.create({ data: { ...scope, ...data, hiredOn: hrDate(data.hiredOn) } });
      }, true);
    },
    amendEmployee(id: string, data: { positionId: string; name: string; email: string | null; phone: string | null; endedOn: string | null }) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'manage');
        return tx.hrEmployee.update({ where: key(id), data: { ...data, endedOn: data.endedOn ? hrDate(data.endedOn) : null } });
      }, true);
    },
    document(id: string, data: DocumentInput) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'manage');
        const recordId = randomUUID();
        return tx.hrEmployeeDocument.create({ data: { ...scope, id: recordId, employeeId: id, category: data.category,
          name: data.name, mimeType: data.mimeType, expiresOn: data.expiresOn ? hrDate(data.expiresOn) : null,
          content: sealSecret(secret, documentPurpose, recordId, documentBuffer(data)) }, select: documentFields });
      }, true);
    },
    documentFile(id: string, documentId: string) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'manage');
        const file = await tx.hrEmployeeDocument.findFirstOrThrow({ where: { ...scope, id: documentId, employeeId: id } });
        const bytes = openSecret(secret, documentPurpose, file.id, file.content);
        if (!bytes) throw hrUnavailable();
        return { ...file, content: bytes.toString('base64') };
      });
    },
    contract(id: string, data: ContractInput) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'payroll');
        const startsOn = hrDate(data.startsOn);
        const endsOn = data.endsOn ? hrDate(data.endsOn) : null;
        if (startsOn < person.hiredOn || (person.endedOn && (startsOn > person.endedOn || (endsOn && endsOn > person.endedOn)))) throw hrConflict();
        return tx.hrContract.create({ data: { ...scope, ...data, employeeId: id, startsOn, endsOn } });
      }, true);
    },
    endContract(id: string, contractId: string, date: string) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'payroll');
        const contract = await tx.hrContract.findFirstOrThrow({ where: { ...scope, employeeId: id, id: contractId } });
        const endsOn = hrDate(date);
        if (contract.endsOn?.getTime() === endsOn.getTime()) return contract;
        return tx.hrContract.update({ where: key(contract.id), data: { endsOn } });
      }, true);
    },
    attendance(id: string, data: AttendanceInput) {
      return run(async (tx) => writeAttendance(tx, id, data, (await company(tx)).timeZone, null), true);
    },
    overtime(id: string, attendanceId: string, minutes: number) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'approve');
        const record = await tx.hrAttendanceDay.findFirstOrThrow({ where: { ...scope, employeeId: id, id: attendanceId } });
        const shift = await schedule(tx, id, record.date);
        if (minutes > Math.max(record.workedMinutes - shift.scheduled, 0)) throw hrConflict();
        return tx.hrAttendanceDay.update({ where: key(record.id), data: { overtimeApprovedMinutes: minutes, updatedAt: new Date() } });
      }, true);
    },
    leave(id: string, data: { startsOn: string; endsOn: string; kind: string; paid: boolean; reference: string }) {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'attendance');
        const startsOn = hrDate(data.startsOn);
        const endsOn = hrDate(data.endsOn);
        if (startsOn < person.hiredOn || (person.endedOn && endsOn > person.endedOn)) throw hrConflict();
        return tx.hrLeave.create({ data: { ...scope, ...data, startsOn, endsOn, employeeId: id } });
      }, true);
    },
    decideLeave(id: string, leaveId: string, status: 'approved' | 'rejected' | 'cancelled') {
      return run(async (tx) => {
        const person = await employee(tx, id);
        await requireGrant(tx, person.branchId, 'approve');
        const record = await tx.hrLeave.findFirstOrThrow({ where: { ...scope, employeeId: id, id: leaveId } });
        if (record.status === status) return record;
        if (record.status !== 'requested' && !(record.status === 'approved' && status === 'cancelled')) throw hrConflict();
        return tx.hrLeave.update({ where: key(record.id), data: { status, decidedAt: new Date(), decidedById: actorId } });
      }, true);
    },
    device(data: DeviceInput) {
      return run(async (tx) => {
        await requireGrant(tx, data.branchId, 'manage');
        const id = randomUUID();
        const { signingKey, ...fields } = data;
        return tx.hrAttendanceDevice.create({ data: { ...scope, ...fields, id, actorId,
          credential: sealSecret(secret, devicePurpose, id, signingKey) }, select: deviceFields });
      }, true);
    },
    updateDevice(id: string, data: DeviceUpdate) {
      return run(async (tx) => {
        const device = await tx.hrAttendanceDevice.findUniqueOrThrow({ where: key(id), select: deviceFields });
        await requireGrant(tx, device.branchId, 'manage');
        if (device.version !== data.version) throw hrConflict();
        return tx.hrAttendanceDevice.update({ where: key(id), data: { name: data.name, active: data.active, actorId,
          version: data.version + 1, credential: data.signingKey ? sealSecret(secret, devicePurpose, id, data.signingKey) : undefined }, select: deviceFields });
      }, true);
    },
    deliver(id: string, version: number, data: Delivery) {
      return run(async (tx) => {
        const device = await tx.hrAttendanceDevice.findUniqueOrThrow({ where: key(id), select: deviceFields });
        if (!device.active || device.version !== version) throw hrUnavailable();
        await requireGrant(tx, device.branchId, 'attendance');
        const fingerprint = hrFingerprint(data);
        const delivery = { deviceId: id, deliveryId: data.deliveryId };
        const existing = await tx.hrAttendanceDelivery.findUnique({ where: { deviceId_deliveryId: delivery } });
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw hrConflict();
          return { id: existing.id, accepted: existing.accepted };
        }
        const { timeZone } = await company(tx);
        const names = [...new Set(data.rows.map((item) => item.employeeCode))];
        const people = await tx.hrEmployee.findMany({ where: { ...scope, branchId: device.branchId, code: { in: names } },
          select: { code: true, id: true } });
        const byCode = new Map(people.map(({ code, id: employeeId }) => [code, employeeId]));
        if (byCode.size !== names.length) throw hrConflict();
        for (const { employeeCode, ...attendance } of data.rows) {
          await writeAttendance(tx, byCode.get(employeeCode)!, attendance, timeZone, id);
        }
        return tx.hrAttendanceDelivery.create({ data: { ...scope, ...delivery, fingerprint, accepted: data.rows.length },
          select: { id: true, accepted: true } });
      }, true);
    },
  };
}

export async function authenticateHrDevice(database: PrismaClient, secret: string, id: string, timestamp: string, signature: string, body: Buffer) {
  const [device] = await database.$queryRaw<(CompanyScope & { actorId: string; version: number; credential: string })[]>`
    SELECT * FROM hr_attendance_delivery_device(${id}::uuid)`;
  if (!device || !verifySignedDelivery(secret, devicePurpose, id, device.credential, timestamp, signature, body)) throw hrUnavailable();
  return device;
}
