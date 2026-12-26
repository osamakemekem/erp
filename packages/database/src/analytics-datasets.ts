import type { OrganizationPermission } from './organization-permissions.js';

type Dataset = { permission: OrganizationPermission; feature: string; branch: boolean; sql: string;
  extra?: readonly OrganizationPermission[] };

// Each projection returns id, date, code, label, status, branch, amount and quantity in that order.
// These statements run as the organization role so the source tables' RLS remains in effect.
export const analyticsDatasets = {
  finance: { permission: 'accounting.view',feature: 'accounting',branch: false,sql: `
    SELECT l.id,e.date,a.code,a.name,a.type::text,NULL::uuid,l."baseDebit"-l."baseCredit",NULL::numeric
    FROM "LedgerLine" l JOIN "LedgerEntry" e ON e.id=l."entryId" JOIN "LedgerAccount" a ON a.id=l."accountId"
    WHERE (l."tenantId",l."companyId")=($1::uuid,$2::uuid) AND e.status='posted'` },
  sales: { permission: 'sales.view',feature: 'sales',branch: false,sql: `
    SELECT i.id,i.date,i.number,o."customerName",i.kind::text,NULL::uuid,
      CASE WHEN i."originalInvoiceId" IS NULL THEN i."baseTotal" ELSE -i."baseTotal" END,NULL::numeric
    FROM "SalesInvoice" i JOIN "SalesDocument" o ON o.id=i."orderId"
    WHERE (i."tenantId",i."companyId")=($1::uuid,$2::uuid) AND i."ledgerEntryId" IS NOT NULL` },
  purchases: { permission: 'purchases.view',feature: 'purchases',branch: false,sql: `
    SELECT b.id,b.date,b.number,o."supplierName",b.kind::text,NULL::uuid,
      CASE WHEN b."originalBillId" IS NULL THEN x.amount ELSE -x.amount END,
      NULL::numeric FROM "VendorBill" b JOIN "PurchaseOrder" o ON o.id=b."orderId"
    CROSS JOIN LATERAL (SELECT sum(l."baseTotal") AS amount FROM "VendorBillLine" l WHERE l."billId"=b.id) x
    WHERE (b."tenantId",b."companyId")=($1::uuid,$2::uuid) AND b."ledgerEntryId" IS NOT NULL` },
  warehouse: { permission: 'inventory.view',feature: 'inventory',branch: true,sql: `
    SELECT l.id,NULL::date,w.code || '/' || l.code,l.name,CASE WHEN l.active AND w.active THEN 'active' ELSE 'inactive' END,
      w."branchId",NULL::numeric,NULL::numeric FROM "StockLocation" l JOIN "StockWarehouse" w ON w.id=l."warehouseId"
    WHERE (l."tenantId",l."companyId")=($1::uuid,$2::uuid)` },
  inventory: { permission: 'inventory.view',feature: 'inventory',branch: false,sql: `
    SELECT b.id,b."lastDate",p.sku,p.name,CASE WHEN p.active THEN 'active' ELSE 'inactive' END,
      NULL::uuid,b.value,b.quantity FROM "StockValuation" b JOIN "CatalogProduct" p ON p.id=b."productId"
    WHERE (b."tenantId",b."companyId")=($1::uuid,$2::uuid)` },
  pos: { permission: 'pos.view',feature: 'pos',branch: true,sql: `
    SELECT r.id,r.date,r.number,t.name,CASE WHEN r."originalId" IS NULL THEN 'sale' ELSE 'refund' END,r."branchId",
      CASE WHEN r."originalId" IS NULL THEN r.amount ELSE -r.amount END,NULL::numeric
    FROM "PosReceipt" r JOIN "PosShift" s ON s.id=r."shiftId" JOIN "PosTerminal" t ON t.id=s."terminalId"
    WHERE (r."tenantId",r."companyId")=($1::uuid,$2::uuid) AND r."postedAt" IS NOT NULL` },
  crm: { permission: 'crm.view',feature: 'crm',branch: true,sql: `
    SELECT o.id,o."expectedClose",coalesce(s.position::text,''),o.title,coalesce(s.name,'')::text,o."branchId",
      CASE WHEN o.currency=c."baseCurrency" THEN o."expectedAmount" ELSE NULL END,NULL::numeric
    FROM "CrmOpportunity" o JOIN "OrgCompany" c ON c.id=o."companyId" LEFT JOIN "CrmStage" s ON s.id=o."stageId"
    WHERE (o."tenantId",o."companyId")=($1::uuid,$2::uuid)` },
  payroll: { permission: 'hr.payroll',feature: 'hr',branch: true,sql: `
    SELECT p.id,r."endsOn",r.reference,p."employeeName",r.status::text,r."branchId",p.net,NULL::numeric
    FROM "HrPayslip" p JOIN "HrPayrollRun" r ON r.id=p."runId"
    WHERE (p."tenantId",p."companyId")=($1::uuid,$2::uuid) AND r."payrollEntryId" IS NOT NULL` },
  assets: { permission: 'fixed-assets.view',feature: 'fixed-assets',branch: true,sql: `
    SELECT a.id,a."acquisitionDate",a.code,a.name,a.status::text,l."branchId",
      CASE WHEN a."disposedOn" IS NULL THEN a.gross-a.accumulated ELSE 0 END,NULL::numeric
    FROM "FixedAsset" a JOIN "FixedAssetLocation" l ON l.id=a."locationId" WHERE (a."tenantId",a."companyId")=($1::uuid,$2::uuid)` },
  projects: { permission: 'projects.view',feature: 'projects',branch: true,extra: ['accounting.view'],sql: `
    SELECT movement.id,movement.date,p.code,p.name,movement.status,p."branchId",
      movement.sign * CASE WHEN f.kind::text='revenue' THEN f.amount ELSE -f.amount END,NULL::numeric
    FROM "ProjectFinance" f JOIN "Project" p ON p.id=f."projectId" JOIN "LedgerEntry" e ON e.id=f."ledgerEntryId"
    CROSS JOIN LATERAL (
      SELECT f.id,f.date,f.kind::text AS status,1 AS sign
      UNION ALL SELECT r.id,r.date,'reversal',-1 FROM "LedgerEntry" r WHERE r."reversesId"=e.id AND r.status='posted'
    ) movement
    WHERE (f."tenantId",f."companyId")=($1::uuid,$2::uuid) AND e.status='posted'` },
  manufacturing: { permission: 'manufacturing.view',feature: 'manufacturing',branch: true,sql: `
    SELECT o.id,(o."scheduledStart" AT TIME ZONE 'UTC')::date,o.code,o.name,o.status::text,p."branchId",o.wip,o.produced
    FROM "ProductionOrder" o JOIN "ProductionProfile" p ON p.id=o."profileId" WHERE (o."tenantId",o."companyId")=($1::uuid,$2::uuid)` },
  treasury: { permission: 'payments.view',feature: 'payments',branch: true,extra: ['accounting.view'],sql: `
    SELECT s.id,s.date,s.number,a.name,s.kind::text,a."branchId",
      s.amount * CASE WHEN s.kind::text IN ('receipt','collection') THEN 1 ELSE -1 END * CASE WHEN s."reversesId" IS NULL THEN 1 ELSE -1 END,NULL::numeric
    FROM "TreasurySettlement" s JOIN "TreasuryAccount" a ON a.id=s."accountId" WHERE (s."tenantId",s."companyId")=($1::uuid,$2::uuid)` },
  tax: { permission: 'accounting.view',feature: 'accounting',branch: false,extra: ['sales.view','purchases.view'],sql: `
    SELECT i.id,i.date,i.number,i.reference,'output'::text,NULL::uuid,round(i.tax*i.rate,4) *
      CASE WHEN i."originalInvoiceId" IS NULL THEN 1 ELSE -1 END,NULL::numeric FROM "SalesInvoice" i
    WHERE (i."tenantId",i."companyId")=($1::uuid,$2::uuid) AND i."ledgerEntryId" IS NOT NULL
    UNION ALL
    SELECT b.id,b.date,b.number,b."supplierReference",'input'::text,NULL::uuid,coalesce(x.tax,0) *
      CASE WHEN b."originalBillId" IS NULL THEN -1 ELSE 1 END,NULL::numeric FROM "VendorBill" b
    CROSS JOIN LATERAL (SELECT sum(l."baseTax") AS tax FROM "VendorBillLine" l WHERE l."billId"=b.id) x
    WHERE (b."tenantId",b."companyId")=($1::uuid,$2::uuid) AND b."ledgerEntryId" IS NOT NULL` },
} satisfies Record<string,Dataset>;

export type AnalyticsDataset = keyof typeof analyticsDatasets;
