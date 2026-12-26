BEGIN;

ALTER TABLE "TreasurySettlement" DROP CONSTRAINT treasury_settlement_values;
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT treasury_settlement_values CHECK (
  amount > 0 AND (kind IN ('collection','payment','customerRefund')) = ("contactId" IS NOT NULL)
  AND (kind IN ('expense','receipt','payroll','employeeLoan')) = ("offsetAccountId" IS NOT NULL)
);

COMMIT;
