BEGIN;

-- CreateEnum
CREATE TYPE "PurchaseDecision" AS ENUM ('draft', 'submitted', 'approved', 'rejected', 'cancelled', 'closed');

-- CreateEnum
CREATE TYPE "SupplierQuoteStatus" AS ENUM ('requested', 'received', 'selected', 'declined', 'cancelled');

-- CreateEnum
CREATE TYPE "VendorBillKind" AS ENUM ('bill', 'debitNote');

-- CreateTable
CREATE TABLE "PurchaseRequest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "neededBy" DATE,
    "reason" VARCHAR(500) NOT NULL,
    "status" "PurchaseDecision" NOT NULL DEFAULT 'draft',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseRequestLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "position" INTEGER NOT NULL,
    "snapshotName" VARCHAR(160) NOT NULL,
    "snapshotSku" VARCHAR(40) NOT NULL,
    "snapshotUnit" VARCHAR(20) NOT NULL,

    CONSTRAINT "PurchaseRequestLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierQuote" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "requestId" UUID,
    "supplierId" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "supplierName" VARCHAR(160) NOT NULL,
    "quoteReference" VARCHAR(100),
    "currency" CHAR(3) NOT NULL,
    "status" "SupplierQuoteStatus" NOT NULL DEFAULT 'requested',
    "date" DATE NOT NULL,
    "expiration" DATE,
    "notes" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierQuoteLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "unitPrice" DECIMAL(20,4),
    "snapshotName" VARCHAR(160) NOT NULL,
    "snapshotSku" VARCHAR(40) NOT NULL,
    "snapshotUnit" VARCHAR(20) NOT NULL,

    CONSTRAINT "SupplierQuoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "requestId" UUID,
    "quoteId" UUID,
    "supplierId" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "supplierName" VARCHAR(160) NOT NULL,
    "supplierTaxNumber" VARCHAR(64),
    "paymentDays" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PurchaseDecision" NOT NULL DEFAULT 'draft',
    "date" DATE NOT NULL,
    "expectedDate" DATE,
    "notes" VARCHAR(500),
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "unitPrice" DECIMAL(20,4) NOT NULL,
    "taxPercent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "taxInclusive" BOOLEAN NOT NULL DEFAULT false,
    "snapshotName" VARCHAR(160) NOT NULL,
    "snapshotSku" VARCHAR(40) NOT NULL,
    "snapshotUnit" VARCHAR(20) NOT NULL,
    "snapshotKind" "CatalogProductKind" NOT NULL,

    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReceipt" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "stockDocumentId" UUID,
    "number" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(100) NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "rateDate" DATE NOT NULL,
    "rateSource" VARCHAR(80) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReceiptLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "orderLineId" UUID NOT NULL,
    "stockLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "receiptValue" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "PurchaseReceiptLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorBill" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "originalBillId" UUID,
    "ledgerEntryId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "kind" "VendorBillKind" NOT NULL DEFAULT 'bill',
    "number" VARCHAR(40) NOT NULL,
    "supplierReference" VARCHAR(100) NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "net" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "total" DECIMAL(20,4) NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "rateDate" DATE NOT NULL,
    "rateSource" VARCHAR(80) NOT NULL,
    "varianceReason" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorBillLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "receiptLineId" UUID NOT NULL,
    "returnLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "unitPrice" DECIMAL(20,4) NOT NULL,
    "net" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "total" DECIMAL(20,4) NOT NULL,
    "accrualValue" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "VendorBillLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturn" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "stockDocumentId" UUID,
    "number" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(100) NOT NULL,
    "date" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "receiptLineId" UUID NOT NULL,
    "stockLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "adjustmentValue" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "PurchaseReturnLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseRequest_tenantId_companyId_status_date_idx" ON "PurchaseRequest"("tenantId", "companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequest_tenantId_companyId_idempotencyKey_key" ON "PurchaseRequest"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequest_tenantId_companyId_number_key" ON "PurchaseRequest"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequest_tenantId_companyId_id_key" ON "PurchaseRequest"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequestLine_tenantId_companyId_requestId_position_key" ON "PurchaseRequestLine"("tenantId", "companyId", "requestId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequestLine_tenantId_companyId_id_key" ON "PurchaseRequestLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "SupplierQuote_tenantId_companyId_status_date_idx" ON "SupplierQuote"("tenantId", "companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQuote_tenantId_companyId_idempotencyKey_key" ON "SupplierQuote"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQuote_tenantId_companyId_number_key" ON "SupplierQuote"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQuote_tenantId_companyId_id_key" ON "SupplierQuote"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQuoteLine_tenantId_companyId_quoteId_position_key" ON "SupplierQuoteLine"("tenantId", "companyId", "quoteId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQuoteLine_tenantId_companyId_id_key" ON "SupplierQuoteLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseOrder_tenantId_companyId_status_date_idx" ON "PurchaseOrder"("tenantId", "companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_companyId_quoteId_key" ON "PurchaseOrder"("tenantId", "companyId", "quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_companyId_idempotencyKey_key" ON "PurchaseOrder"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_companyId_number_key" ON "PurchaseOrder"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_companyId_id_key" ON "PurchaseOrder"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderLine_tenantId_companyId_orderId_position_key" ON "PurchaseOrderLine"("tenantId", "companyId", "orderId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderLine_tenantId_companyId_id_key" ON "PurchaseOrderLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseReceipt_tenantId_companyId_orderId_date_idx" ON "PurchaseReceipt"("tenantId", "companyId", "orderId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_companyId_stockDocumentId_key" ON "PurchaseReceipt"("tenantId", "companyId", "stockDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_companyId_idempotencyKey_key" ON "PurchaseReceipt"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_companyId_number_key" ON "PurchaseReceipt"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceipt_tenantId_companyId_id_key" ON "PurchaseReceipt"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseReceiptLine_tenantId_companyId_orderLineId_idx" ON "PurchaseReceiptLine"("tenantId", "companyId", "orderLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceiptLine_tenantId_companyId_receiptId_orderLineI_key" ON "PurchaseReceiptLine"("tenantId", "companyId", "receiptId", "orderLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceiptLine_tenantId_companyId_stockLineId_key" ON "PurchaseReceiptLine"("tenantId", "companyId", "stockLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceiptLine_tenantId_companyId_id_key" ON "PurchaseReceiptLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "VendorBill_tenantId_companyId_orderId_date_idx" ON "VendorBill"("tenantId", "companyId", "orderId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBill_tenantId_companyId_ledgerEntryId_key" ON "VendorBill"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBill_tenantId_companyId_idempotencyKey_key" ON "VendorBill"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBill_tenantId_companyId_number_key" ON "VendorBill"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBill_tenantId_companyId_supplierId_kind_supplierRefer_key" ON "VendorBill"("tenantId", "companyId", "supplierId", "kind", "supplierReference");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBill_tenantId_companyId_id_key" ON "VendorBill"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "VendorBillLine_tenantId_companyId_receiptLineId_idx" ON "VendorBillLine"("tenantId", "companyId", "receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBillLine_tenantId_companyId_billId_receiptLineId_key" ON "VendorBillLine"("tenantId", "companyId", "billId", "receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorBillLine_tenantId_companyId_id_key" ON "VendorBillLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseReturn_tenantId_companyId_orderId_date_idx" ON "PurchaseReturn"("tenantId", "companyId", "orderId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_tenantId_companyId_stockDocumentId_key" ON "PurchaseReturn"("tenantId", "companyId", "stockDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_tenantId_companyId_idempotencyKey_key" ON "PurchaseReturn"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_tenantId_companyId_number_key" ON "PurchaseReturn"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_tenantId_companyId_id_key" ON "PurchaseReturn"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseReturnLine_tenantId_companyId_receiptLineId_idx" ON "PurchaseReturnLine"("tenantId", "companyId", "receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturnLine_tenantId_companyId_returnId_receiptLineI_key" ON "PurchaseReturnLine"("tenantId", "companyId", "returnId", "receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturnLine_tenantId_companyId_stockLineId_key" ON "PurchaseReturnLine"("tenantId", "companyId", "stockLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturnLine_tenantId_companyId_id_key" ON "PurchaseReturnLine"("tenantId", "companyId", "id");

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_tenantId_companyId_requestId_fkey" FOREIGN KEY ("tenantId", "companyId", "requestId") REFERENCES "PurchaseRequest"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "PurchaseRequestLine_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_tenantId_companyId_requestId_fkey" FOREIGN KEY ("tenantId", "companyId", "requestId") REFERENCES "PurchaseRequest"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_tenantId_companyId_supplierId_fkey" FOREIGN KEY ("tenantId", "companyId", "supplierId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuoteLine" ADD CONSTRAINT "SupplierQuoteLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuoteLine" ADD CONSTRAINT "SupplierQuoteLine_tenantId_companyId_quoteId_fkey" FOREIGN KEY ("tenantId", "companyId", "quoteId") REFERENCES "SupplierQuote"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuoteLine" ADD CONSTRAINT "SupplierQuoteLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQuoteLine" ADD CONSTRAINT "SupplierQuoteLine_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_companyId_requestId_fkey" FOREIGN KEY ("tenantId", "companyId", "requestId") REFERENCES "PurchaseRequest"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_companyId_quoteId_fkey" FOREIGN KEY ("tenantId", "companyId", "quoteId") REFERENCES "SupplierQuote"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_companyId_supplierId_fkey" FOREIGN KEY ("tenantId", "companyId", "supplierId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "PurchaseOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "PurchaseOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_tenantId_companyId_stockDocumentId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockDocumentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptLine" ADD CONSTRAINT "PurchaseReceiptLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptLine" ADD CONSTRAINT "PurchaseReceiptLine_tenantId_companyId_receiptId_fkey" FOREIGN KEY ("tenantId", "companyId", "receiptId") REFERENCES "PurchaseReceipt"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptLine" ADD CONSTRAINT "PurchaseReceiptLine_tenantId_companyId_orderLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderLineId") REFERENCES "PurchaseOrderLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptLine" ADD CONSTRAINT "PurchaseReceiptLine_tenantId_companyId_stockLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "PurchaseOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_tenantId_companyId_originalBillId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalBillId") REFERENCES "VendorBill"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_tenantId_companyId_supplierId_fkey" FOREIGN KEY ("tenantId", "companyId", "supplierId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBill" ADD CONSTRAINT "VendorBill_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBillLine" ADD CONSTRAINT "VendorBillLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBillLine" ADD CONSTRAINT "VendorBillLine_tenantId_companyId_billId_fkey" FOREIGN KEY ("tenantId", "companyId", "billId") REFERENCES "VendorBill"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBillLine" ADD CONSTRAINT "VendorBillLine_tenantId_companyId_receiptLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "receiptLineId") REFERENCES "PurchaseReceiptLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBillLine" ADD CONSTRAINT "VendorBillLine_tenantId_companyId_returnLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "returnLineId") REFERENCES "PurchaseReturnLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "PurchaseOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_tenantId_companyId_stockDocumentId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockDocumentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_tenantId_companyId_returnId_fkey" FOREIGN KEY ("tenantId", "companyId", "returnId") REFERENCES "PurchaseReturn"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_tenantId_companyId_receiptLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "receiptLineId") REFERENCES "PurchaseReceiptLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_tenantId_companyId_stockLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PurchaseOrderLine" ADD COLUMN "baseFactor" DECIMAL(19,6) NOT NULL CHECK ("baseFactor" > 0);
CREATE TABLE "DocumentSequence" (
  "tenantId" UUID NOT NULL, "companyId" UUID NOT NULL, "kind" VARCHAR(20) NOT NULL, "year" INTEGER NOT NULL, "lastNumber" INTEGER NOT NULL,
  CONSTRAINT "DocumentSequence_pkey" PRIMARY KEY ("tenantId","companyId","kind","year"),
  CONSTRAINT "DocumentSequence_tenantId_companyId_fkey" FOREIGN KEY ("tenantId","companyId")
    REFERENCES "OrgCompany"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ("lastNumber" > 0 AND "year" BETWEEN 1 AND 9999)
);
ALTER TABLE "DocumentSequence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentSequence" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseRequestLine" ADD CHECK ("quantity" > 0 AND "position" > 0);
ALTER TABLE "SupplierQuoteLine" ADD CHECK ("quantity" > 0 AND "position" > 0 AND ("unitPrice" IS NULL OR "unitPrice" >= 0));
ALTER TABLE "PurchaseOrderLine" ADD CHECK ("quantity" > 0 AND "position" > 0 AND "unitPrice" >= 0 AND "taxPercent" BETWEEN 0 AND 100);
ALTER TABLE "PurchaseReceipt" ADD CHECK ("rate" > 0 AND "rateDate" <= "date");
ALTER TABLE "PurchaseReceiptLine" ADD CHECK ("quantity" > 0 AND "receiptValue" >= 0);
ALTER TABLE "PurchaseReturnLine" ADD CHECK ("quantity" > 0 AND "adjustmentValue" >= 0);
ALTER TABLE "VendorBill" ADD CHECK ("rate" > 0 AND "rateDate" <= "date" AND "dueDate" >= "date"),
  ADD CHECK ("net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax"),
  ADD CHECK (("kind" = 'debitNote') = ("originalBillId" IS NOT NULL));
ALTER TABLE "VendorBillLine" ADD CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "accrualValue" >= 0),
  ADD CHECK ("net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax");

CREATE FUNCTION purchase_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_can(tenant_arg, 'purchases.view', company_arg, NULL, false)
    AND (action_arg = 'view' OR org_can(tenant_arg, 'purchases.' || action_arg, company_arg, NULL, false))
    AND org_feature_permitted(tenant_arg, 'purchases')
$scope$;

CREATE FUNCTION document_number(tenant_arg uuid, company_arg uuid, kind_arg text, day_arg date)
RETURNS text LANGUAGE plpgsql AS $number$
DECLARE allocated integer; year_arg integer := extract(year FROM day_arg);
BEGIN
  INSERT INTO "DocumentSequence" ("tenantId","companyId","kind","year","lastNumber") VALUES (tenant_arg,company_arg,kind_arg,year_arg,1)
    ON CONFLICT ("tenantId","companyId","kind","year") DO UPDATE SET "lastNumber" = "DocumentSequence"."lastNumber" + 1
    RETURNING "lastNumber" INTO allocated;
  RETURN kind_arg || '-' || year_arg || '-' || lpad(allocated::text,greatest(6,length(allocated::text)),'0');
END
$number$;

CREATE FUNCTION purchase_product_line(tenant_arg uuid, company_arg uuid, product_arg uuid, unit_arg uuid, qty_arg numeric)
RETURNS TABLE(name varchar, sku varchar, unit char varying, kind "CatalogProductKind", factor numeric, percent numeric, inclusive boolean)
LANGUAGE plpgsql STABLE AS $line$
BEGIN
  RETURN QUERY
    SELECT p."name",p."sku",u."code",p."kind",CASE WHEN p."unitId" = unit_arg THEN 1 ELSE c."baseQuantity" END,
      coalesce(t."percent",0),coalesce(t."inclusive",false)
    FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = unit_arg AND u."tenantId" = tenant_arg AND u."companyId" = company_arg AND u."active"
    LEFT JOIN "CatalogConversion" c ON c."productId" = p."id" AND c."unitId" = unit_arg AND c."active"
    LEFT JOIN "LedgerTax" t ON t."id" = p."taxId" AND t."active"
    WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = product_arg AND p."active"
      AND (p."taxId" IS NULL OR t."id" IS NOT NULL)
      AND (p."unitId" = unit_arg OR c."id" IS NOT NULL) AND qty_arg > 0 AND round(qty_arg,u."precision") = qty_arg;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Purchase line requires eligible product, unit, tax and quantity'; END IF;
END
$line$;

CREATE FUNCTION purchase_new_request(tenant_arg uuid, company_arg uuid, key_arg uuid, fingerprint_arg text,
  date_arg date, needed_arg date, reason_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $request$
DECLARE prior "PurchaseRequest"%ROWTYPE; record_id uuid := gen_random_uuid(); item record; snapshot record;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase request unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "PurchaseRequest" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Request retry differs'; END IF;
    RETURN prior."id";
  END IF;
  IF needed_arg < date_arg OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid purchase request lines or dates';
  END IF;
  INSERT INTO "PurchaseRequest" ("id","tenantId","companyId","number","date","neededBy","reason","requestedById","idempotencyKey","fingerprint")
    VALUES (record_id,tenant_arg,company_arg,document_number(tenant_arg,company_arg,'PR',date_arg),date_arg,needed_arg,reason_arg,org_actor(),key_arg,fingerprint_arg);
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,(item.value->>'productId')::uuid,
      (item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric);
    INSERT INTO "PurchaseRequestLine" ("id","tenantId","companyId","requestId","productId","unitId","quantity","position",
      "snapshotName","snapshotSku","snapshotUnit") VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,
      (item.value->>'productId')::uuid,(item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric,item.ordinality,snapshot.name,snapshot.sku,snapshot.unit);
  END LOOP;
  RETURN record_id;
END
$request$;

CREATE FUNCTION purchase_new_quote(tenant_arg uuid, company_arg uuid, key_arg uuid, fingerprint_arg text,
  request_arg uuid, supplier_arg uuid, date_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $quote$
DECLARE prior "SupplierQuote"%ROWTYPE; supplier "TradeContact"%ROWTYPE;
  record_id uuid := gen_random_uuid(); item record; snapshot record;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier quote unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO supplier FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = supplier_arg
    AND c."supplier" AND c."active";
  IF NOT FOUND OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote requires an active supplier and at least one line';
  END IF;
  IF request_arg IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "PurchaseRequest" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."id" = request_arg
      AND r."status" = 'approved' AND r."date" <= date_arg
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote requires an approved purchase request'; END IF;
  INSERT INTO "SupplierQuote" ("id","tenantId","companyId","requestId","supplierId","number","supplierName","currency","date","notes",
    "idempotencyKey","fingerprint") VALUES (record_id,tenant_arg,company_arg,request_arg,supplier_arg,
    document_number(tenant_arg,company_arg,'RFQ',date_arg),supplier."name",currency_arg,date_arg,notes_arg,key_arg,fingerprint_arg);
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,(item.value->>'productId')::uuid,
      (item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric);
    IF request_arg IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "PurchaseRequestLine" l WHERE l."requestId" = request_arg AND l."productId" = (item.value->>'productId')::uuid
        AND l."unitId" = (item.value->>'unitId')::uuid
      GROUP BY l."productId",l."unitId" HAVING sum(l."quantity") >= (item.value->>'quantity')::numeric
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote line exceeds the approved request'; END IF;
    INSERT INTO "SupplierQuoteLine" ("id","tenantId","companyId","quoteId","productId","unitId","quantity","position",
      "snapshotName","snapshotSku","snapshotUnit") VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,
      (item.value->>'productId')::uuid,(item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric,item.ordinality,snapshot.name,snapshot.sku,snapshot.unit);
  END LOOP;
  RETURN record_id;
END
$quote$;

CREATE FUNCTION purchase_quote_receive(tenant_arg uuid, company_arg uuid, quote_arg uuid, reference_arg text,
  expiry_arg date, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $receive$
DECLARE prior "SupplierQuote"%ROWTYPE; item jsonb; line_count int;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'update') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier quote unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = quote_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*) INTO line_count FROM "SupplierQuoteLine" WHERE "quoteId" = quote_arg;
  IF prior."status" <> 'requested' OR expiry_arg < prior."date" OR jsonb_array_length(payload) <> line_count OR
    (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(payload) x) <> line_count THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote response requires a price for every requested line';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(payload) LOOP
    UPDATE "SupplierQuoteLine" SET "unitPrice" = (item->>'unitPrice')::numeric
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "quoteId" = quote_arg AND "id" = (item->>'id')::uuid;
    IF NOT FOUND OR (item->>'unitPrice') IS NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote response contains an unknown line'; END IF;
  END LOOP;
  UPDATE "SupplierQuote" SET "status" = 'received', "quoteReference" = reference_arg, "expiration" = expiry_arg WHERE "id" = quote_arg;
  RETURN quote_arg;
END
$receive$;

CREATE FUNCTION purchase_new_order(tenant_arg uuid, company_arg uuid, key_arg uuid, fingerprint_arg text,
  request_arg uuid, quote_arg uuid, supplier_arg uuid, date_arg date, expected_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $order$
DECLARE prior "PurchaseOrder"%ROWTYPE; supplier "TradeContact"%ROWTYPE; quote "SupplierQuote"%ROWTYPE;
  record_id uuid := gen_random_uuid(); item record; snapshot record; product_id uuid; unit_id uuid; line_qty numeric;
  request_limit numeric; allocated numeric; selected_lines jsonb := payload;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase order unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order retry differs'; END IF;
    RETURN prior."id";
  END IF;
  IF quote_arg IS NOT NULL THEN
    SELECT * INTO quote FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = quote_arg AND "status" = 'received';
    IF NOT FOUND OR quote."date" > date_arg OR quote."expiration" < date_arg OR (supplier_arg IS NOT NULL AND supplier_arg <> quote."supplierId")
      OR (request_arg IS NOT NULL AND request_arg IS DISTINCT FROM quote."requestId")
      OR (currency_arg IS NOT NULL AND currency_arg <> quote."currency") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'An order needs a currently valid supplier quote';
    END IF;
    supplier_arg := quote."supplierId";
    request_arg := quote."requestId";
    currency_arg := quote."currency";
    SELECT jsonb_agg(jsonb_build_object('productId',l."productId",'unitId',l."unitId",'quantity',l."quantity",'unitPrice',l."unitPrice")
      ORDER BY l."position") INTO selected_lines FROM "SupplierQuoteLine" l WHERE l."quoteId" = quote_arg;
  END IF;
  SELECT * INTO supplier FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = supplier_arg
    AND c."supplier" AND c."active";
  IF NOT FOUND OR expected_arg < date_arg OR currency_arg IS NULL OR selected_lines IS NULL OR jsonb_array_length(selected_lines) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order requires supplier, currency, valid lines and dates';
  END IF;
  IF request_arg IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "PurchaseRequest" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."id" = request_arg
      AND r."status" = 'approved' AND r."date" <= date_arg
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order requires an approved purchase request'; END IF;
  INSERT INTO "PurchaseOrder" ("id","tenantId","companyId","requestId","quoteId","supplierId","number","supplierName","supplierTaxNumber",
    "paymentDays","currency","date","expectedDate","notes","requestedById","idempotencyKey","fingerprint")
    VALUES (record_id,tenant_arg,company_arg,request_arg,quote_arg,supplier_arg,document_number(tenant_arg,company_arg,'PO',date_arg),
      supplier."name",supplier."taxNumber",supplier."paymentDays",currency_arg,date_arg,expected_arg,notes_arg,org_actor(),key_arg,fingerprint_arg);
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(selected_lines) WITH ORDINALITY LOOP
    product_id := (item.value->>'productId')::uuid;
    unit_id := (item.value->>'unitId')::uuid;
    line_qty := (item.value->>'quantity')::numeric;
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,product_id,unit_id,line_qty);
    IF request_arg IS NOT NULL THEN
      SELECT coalesce(sum(l."quantity"),0) INTO request_limit FROM "PurchaseRequestLine" l
        WHERE l."requestId" = request_arg AND l."productId" = product_id AND l."unitId" = unit_id;
      SELECT coalesce(sum(l."quantity"),0) INTO allocated FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id" = l."orderId"
        WHERE o."requestId" = request_arg AND o."status" NOT IN ('rejected','cancelled') AND l."productId" = product_id AND l."unitId" = unit_id;
      IF line_qty > request_limit - allocated THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order exceeds the approved request'; END IF;
    END IF;
    INSERT INTO "PurchaseOrderLine" ("id","tenantId","companyId","orderId","productId","unitId","quantity","position",
      "unitPrice","baseFactor","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,product_id,unit_id,line_qty,item.ordinality,
        (item.value->>'unitPrice')::numeric,snapshot.factor,snapshot.percent,snapshot.inclusive,snapshot.name,snapshot.sku,snapshot.unit,snapshot.kind);
  END LOOP;
  IF quote_arg IS NOT NULL THEN UPDATE "SupplierQuote" SET "status" = 'selected' WHERE "id" = quote_arg; END IF;
  RETURN record_id;
END
$order$;

CREATE FUNCTION purchase_decide(tenant_arg uuid, company_arg uuid, kind_arg text, record_arg uuid,
  status_arg "PurchaseDecision", reason_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $decision$
DECLARE prior "PurchaseDecision"; required_permission text;
BEGIN
  IF kind_arg NOT IN ('request','order') OR status_arg NOT IN ('submitted','approved','rejected','cancelled','closed') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unsupported purchase transition';
  END IF;
  required_permission := CASE WHEN status_arg IN ('approved','rejected','closed') THEN 'approve' ELSE 'update' END;
  IF purchase_scope(tenant_arg,company_arg,required_permission) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase transition unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  IF kind_arg = 'request' THEN
    SELECT "status" INTO prior FROM "PurchaseRequest" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = record_arg;
  ELSE
    SELECT "status" INTO prior FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = record_arg;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF prior = status_arg THEN RETURN record_arg; END IF;
  IF NOT (
    (prior = 'draft' AND status_arg IN ('submitted','cancelled'))
    OR (prior = 'submitted' AND status_arg IN ('approved','rejected','cancelled'))
    OR (prior = 'approved' AND status_arg IN ('cancelled','closed'))
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The purchase record cannot transition from its current state'; END IF;
  IF status_arg IN ('rejected','cancelled','closed') AND coalesce(length(trim(reason_arg)),0) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This purchase transition requires a reason';
  END IF;
  IF kind_arg = 'request' THEN
    IF status_arg IN ('cancelled','closed') AND EXISTS (
      SELECT 1 FROM "PurchaseOrder" o WHERE o."requestId" = record_arg AND o."status" NOT IN ('closed','rejected','cancelled')
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Close or cancel the connected orders first'; END IF;
    UPDATE "PurchaseRequest" SET "status" = status_arg, "decidedAt" = clock_timestamp(), "decidedById" = org_actor(), "decisionNote" = reason_arg
      WHERE "id" = record_arg;
  ELSE
    IF status_arg = 'cancelled' AND EXISTS (SELECT 1 FROM "PurchaseReceipt" r WHERE r."orderId" = record_arg) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A received order requires returns or closure';
    END IF;
    IF status_arg = 'closed' AND EXISTS (
      SELECT 1 FROM "PurchaseReceiptLine" l JOIN "PurchaseReceipt" r ON r."id" = l."receiptId"
        WHERE r."orderId" = record_arg AND l."quantity"
          - coalesce((SELECT sum(q."quantity") FROM "PurchaseReturnLine" q WHERE q."receiptLineId" = l."id"),0)
          <> coalesce((SELECT sum(CASE WHEN b."kind" = 'bill' THEN v."quantity" ELSE -v."quantity" END)
            FROM "VendorBillLine" v JOIN "VendorBill" b ON b."id" = v."billId" WHERE v."receiptLineId" = l."id"),0)
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reconcile all receipts and vendor bills before closing the order'; END IF;
    UPDATE "PurchaseOrder" SET "status" = status_arg, "decidedAt" = clock_timestamp(), "decidedById" = org_actor(), "decisionNote" = reason_arg
      WHERE "id" = record_arg;
  END IF;
  RETURN record_arg;
END
$decision$;

CREATE FUNCTION purchase_history_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Purchase history is immutable';
END
$guard$;

CREATE FUNCTION purchase_quote_close(tenant_arg uuid, company_arg uuid, quote_arg uuid, status_arg "SupplierQuoteStatus")
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $close$
DECLARE previous "SupplierQuoteStatus";
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'update') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier quote unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT "status" INTO previous FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = quote_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF previous = status_arg THEN RETURN quote_arg; END IF;
  IF NOT ((status_arg = 'cancelled' AND previous = 'requested') OR (status_arg = 'declined' AND previous = 'received')) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote cannot transition from its current state';
  END IF;
  UPDATE "SupplierQuote" SET "status" = status_arg WHERE "id" = quote_arg;
  RETURN quote_arg;
END
$close$;

CREATE FUNCTION purchase_product_options(tenant_arg uuid, company_arg uuid, term_arg text)
RETURNS TABLE(id uuid, sku varchar, name varchar, kind "CatalogProductKind", units jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT p."id",p."sku",p."name",p."kind",coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',u."id",'code',u."code",'name',u."name") ORDER BY (u."id" = p."unitId") DESC,u."code")
      FROM "CatalogUnit" u WHERE u."tenantId" = tenant_arg AND u."companyId" = company_arg AND u."active"
        AND (u."id" = p."unitId" OR EXISTS (SELECT 1 FROM "CatalogConversion" c WHERE c."productId" = p."id" AND c."unitId" = u."id" AND c."active"))
  ),'[]'::jsonb)
  FROM "CatalogProduct" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."active"
    AND purchase_scope(tenant_arg,company_arg,'view') IS TRUE
    AND (term_arg = '' OR strpos(lower(p."sku" || ' ' || p."name"),lower(term_arg)) > 0)
  ORDER BY p."sku",p."id" LIMIT 100
$options$;

CREATE FUNCTION purchase_supplier_options(tenant_arg uuid, company_arg uuid, term_arg text)
RETURNS TABLE(id uuid, code varchar, name varchar, days integer)
LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT c."id",c."code",c."name",c."paymentDays"
  FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."active" AND c."supplier"
    AND purchase_scope(tenant_arg,company_arg,'view') IS TRUE
    AND (term_arg = '' OR strpos(lower(c."code" || ' ' || c."name"),lower(term_arg)) > 0)
  ORDER BY c."code",c."id" LIMIT 100
$options$;

CREATE TABLE "PurchaseAudit" (
  "id" BIGSERIAL PRIMARY KEY,
  "tenantId" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "recordId" UUID NOT NULL,
  "previousStatus" VARCHAR(20),
  "status" VARCHAR(20) NOT NULL,
  "actorId" UUID,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseAudit_tenantId_companyId_fkey" FOREIGN KEY ("tenantId","companyId")
    REFERENCES "OrgCompany"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PurchaseAudit_tenantId_companyId_kind_recordId_id_idx" ON "PurchaseAudit"("tenantId","companyId","kind","recordId","id");
ALTER TABLE "PurchaseAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseAudit" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseAudit" TO erp_platform_organization;
CREATE POLICY purchase_audit_read ON "PurchaseAudit" FOR SELECT TO erp_platform_organization
  USING (purchase_scope("tenantId","companyId",'view'));

CREATE FUNCTION purchase_status_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $audit$
DECLARE previous text; current_status text;
BEGIN
  IF TG_OP = 'UPDATE' THEN previous := to_jsonb(OLD)->>'status'; END IF;
  current_status := coalesce(to_jsonb(NEW)->>'status','posted');
  IF previous IS DISTINCT FROM current_status THEN
    INSERT INTO "PurchaseAudit" ("tenantId","companyId","kind","recordId","previousStatus","status","actorId")
      VALUES (NEW."tenantId",NEW."companyId",TG_TABLE_NAME,NEW."id",previous,current_status,org_actor());
  END IF;
  RETURN NEW;
END
$audit$;

CREATE FUNCTION purchase_header_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['status','decidedAt','decidedById','decisionNote','quoteReference','expiration']) IS DISTINCT FROM
    (to_jsonb(OLD) - ARRAY['status','decidedAt','decidedById','decisionNote','quoteReference','expiration']) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Purchase document data is preserved after creation';
  END IF;
  RETURN NEW;
END
$guard$;

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION purchase_scope(uuid,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION document_number(uuid,uuid,text,date) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_product_line(uuid,uuid,uuid,uuid,numeric) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_new_request(uuid,uuid,uuid,text,date,date,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_new_quote(uuid,uuid,uuid,text,uuid,uuid,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_quote_receive(uuid,uuid,uuid,text,date,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_new_order(uuid,uuid,uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_decide(uuid,uuid,text,uuid,%I."PurchaseDecision",text) SET search_path TO pg_catalog, %I', ns, ns);
  EXECUTE format('ALTER FUNCTION purchase_quote_close(uuid,uuid,uuid,%I."SupplierQuoteStatus") SET search_path TO pg_catalog, %I', ns, ns);
  EXECUTE format('ALTER FUNCTION purchase_product_options(uuid,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_supplier_options(uuid,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_status_audit() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION purchase_scope(uuid,uuid,text), document_number(uuid,uuid,text,date), purchase_product_line(uuid,uuid,uuid,uuid,numeric),
  purchase_new_request(uuid,uuid,uuid,text,date,date,text,jsonb), purchase_new_quote(uuid,uuid,uuid,text,uuid,uuid,date,text,text,jsonb),
  purchase_quote_receive(uuid,uuid,uuid,text,date,jsonb), purchase_new_order(uuid,uuid,uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb),
  purchase_decide(uuid,uuid,text,uuid,"PurchaseDecision",text), purchase_quote_close(uuid,uuid,uuid,"SupplierQuoteStatus"),
  purchase_product_options(uuid,uuid,text), purchase_supplier_options(uuid,uuid,text), purchase_status_audit(), purchase_history_guard(), purchase_header_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purchase_scope(uuid,uuid,text), purchase_new_request(uuid,uuid,uuid,text,date,date,text,jsonb),
  purchase_new_quote(uuid,uuid,uuid,text,uuid,uuid,date,text,text,jsonb), purchase_quote_receive(uuid,uuid,uuid,text,date,jsonb),
  purchase_new_order(uuid,uuid,uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb), purchase_decide(uuid,uuid,text,uuid,"PurchaseDecision",text),
  purchase_quote_close(uuid,uuid,uuid,"SupplierQuoteStatus"), purchase_product_options(uuid,uuid,text), purchase_supplier_options(uuid,uuid,text)
  TO erp_platform_organization;

ALTER TABLE "PurchaseRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseRequest" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseRequest" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseRequest" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_header BEFORE UPDATE ON "PurchaseRequest" FOR EACH ROW EXECUTE FUNCTION purchase_header_guard();
CREATE TRIGGER purchase_audit AFTER INSERT OR UPDATE ON "PurchaseRequest" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();

ALTER TABLE "PurchaseRequestLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseRequestLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseRequestLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseRequestLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseRequestLine" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "SupplierQuote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierQuote" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "SupplierQuote" TO erp_platform_organization;
CREATE POLICY purchase_read ON "SupplierQuote" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_header BEFORE UPDATE ON "SupplierQuote" FOR EACH ROW EXECUTE FUNCTION purchase_header_guard();
CREATE TRIGGER purchase_audit AFTER INSERT OR UPDATE ON "SupplierQuote" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();

ALTER TABLE "SupplierQuoteLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierQuoteLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "SupplierQuoteLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "SupplierQuoteLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));

ALTER TABLE "PurchaseOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseOrder" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseOrder" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseOrder" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_header BEFORE UPDATE ON "PurchaseOrder" FOR EACH ROW EXECUTE FUNCTION purchase_header_guard();
CREATE TRIGGER purchase_audit AFTER INSERT OR UPDATE ON "PurchaseOrder" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();

ALTER TABLE "PurchaseOrderLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseOrderLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseOrderLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseOrderLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseOrderLine" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "PurchaseReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseReceipt" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseReceipt" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseReceipt" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER purchase_audit AFTER INSERT ON "PurchaseReceipt" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseReceipt" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "PurchaseReceiptLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseReceiptLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseReceiptLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseReceiptLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseReceiptLine" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "VendorBill" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorBill" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "VendorBill" TO erp_platform_organization;
CREATE POLICY purchase_read ON "VendorBill" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER purchase_audit AFTER INSERT ON "VendorBill" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "VendorBill" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "VendorBillLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorBillLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "VendorBillLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "VendorBillLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "VendorBillLine" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "PurchaseReturn" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseReturn" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseReturn" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseReturn" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER purchase_audit AFTER INSERT ON "PurchaseReturn" FOR EACH ROW EXECUTE FUNCTION purchase_status_audit();
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseReturn" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

ALTER TABLE "PurchaseReturnLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseReturnLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PurchaseReturnLine" TO erp_platform_organization;
CREATE POLICY purchase_read ON "PurchaseReturnLine" FOR SELECT TO erp_platform_organization USING (purchase_scope("tenantId","companyId",'view'));
CREATE TRIGGER preserve_purchase_history BEFORE UPDATE OR DELETE ON "PurchaseReturnLine" FOR EACH ROW EXECUTE FUNCTION purchase_history_guard();

COMMIT;
