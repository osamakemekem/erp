BEGIN;

CREATE FUNCTION ledger_year_balances(tenant_arg uuid, company_arg uuid, year_arg uuid)
RETURNS TABLE ("accountId" uuid, "costCenterId" uuid, balance numeric)
LANGUAGE sql STABLE AS $balances$
  SELECT l."accountId", l."costCenterId", sum(l."baseDebit" - l."baseCredit")
  FROM "LedgerYear" y JOIN "LedgerPeriod" p ON p."tenantId" = y."tenantId" AND p."companyId" = y."companyId" AND p."yearId" = y.id
  JOIN "LedgerEntry" e ON e."tenantId" = p."tenantId" AND e."companyId" = p."companyId" AND e."periodId" = p.id
  JOIN "LedgerLine" l ON l."tenantId" = e."tenantId" AND l."companyId" = e."companyId" AND l."entryId" = e.id
  JOIN "LedgerAccount" a ON a."tenantId" = l."tenantId" AND a."companyId" = l."companyId" AND a.id = l."accountId"
  WHERE y."tenantId" = tenant_arg AND y."companyId" = company_arg AND y.id = year_arg
    AND e.status = 'posted' AND a.type IN ('revenue','expense')
  GROUP BY l."accountId", l."costCenterId"
  HAVING sum(l."baseDebit" - l."baseCredit") <> 0
$balances$;

CREATE FUNCTION ledger_validate_year_closure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $check$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NEW."closedAt" IS NOT NULL AND OLD."closedAt" IS NULL
    AND EXISTS (SELECT 1 FROM ledger_year_balances(NEW."tenantId", NEW."companyId", NEW.id)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Close revenue and expense balances before finalizing the fiscal year';
  END IF;
  RETURN NEW;
END
$check$;

CREATE TRIGGER ledger_year_balance_check BEFORE UPDATE OF "closedAt" ON "LedgerYear"
  FOR EACH ROW EXECUTE FUNCTION ledger_validate_year_closure();

CREATE FUNCTION ledger_validate_final_period() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $check$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NEW."closedAt" IS NOT NULL AND OLD."closedAt" IS NULL
    AND EXISTS (SELECT FROM "LedgerYear" y WHERE y."tenantId" = NEW."tenantId" AND y."companyId" = NEW."companyId"
      AND y.id = NEW."yearId" AND y."end" = NEW."end")
    AND EXISTS (SELECT 1 FROM ledger_year_balances(NEW."tenantId", NEW."companyId", NEW."yearId")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Finalize the fiscal year to close its last period';
  END IF;
  RETURN NEW;
END
$check$;

CREATE TRIGGER ledger_period_balance_check BEFORE UPDATE OF "closedAt" ON "LedgerPeriod"
  FOR EACH ROW EXECUTE FUNCTION ledger_validate_final_period();

CREATE FUNCTION ledger_validate_closing_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $check$
DECLARE
  retained numeric;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NEW; END IF;
  IF NEW."reversesId" IS NOT NULL AND EXISTS (
    SELECT FROM "LedgerEntry" e WHERE e.id = NEW."reversesId" AND e."sourceType" = 'fiscalClose'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal closing entries are final';
  END IF;

  IF NEW."sourceType" IS DISTINCT FROM 'fiscalClose' THEN RETURN NEW; END IF;
  IF ledger_scope(NEW."tenantId", NEW."companyId", 'accounting.admin') IS NOT TRUE
    OR NEW."sourceEvent" IS DISTINCT FROM 'posted'
    OR NEW."reversesId" IS NOT NULL
    OR NEW.currency <> NEW."baseCurrency"
    OR NOT EXISTS (
      SELECT FROM "LedgerYear" y JOIN "LedgerJournal" j ON j."tenantId" = y."tenantId" AND j."companyId" = y."companyId"
      WHERE y."tenantId" = NEW."tenantId" AND y."companyId" = NEW."companyId"
        AND y.id = NEW."sourceId" AND y."end" = NEW.date AND y."closedAt" IS NULL
        AND j.id = NEW."journalId" AND j.type = 'general'
        AND NOT EXISTS (SELECT FROM "LedgerPeriod" p WHERE p."tenantId" = y."tenantId" AND p."companyId" = y."companyId"
          AND p."yearId" = y.id AND p."end" < y."end" AND p."closedAt" IS NULL)
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal closing requires a general journal and each prior period must be closed';
  END IF;

  IF EXISTS (
    WITH expected AS (
      SELECT "accountId", "costCenterId", -balance AS balance
      FROM ledger_year_balances(NEW."tenantId", NEW."companyId", NEW."sourceId")
    ), written AS (
      SELECT l."accountId", l."costCenterId", sum(l."baseDebit" - l."baseCredit") AS balance
      FROM "LedgerLine" l JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE l."entryId" = NEW.id AND a.type IN ('revenue','expense')
      GROUP BY l."accountId", l."costCenterId"
    )
    (SELECT * FROM expected EXCEPT SELECT * FROM written)
    UNION ALL (SELECT * FROM written EXCEPT SELECT * FROM expected)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Closing lines must offset the year balances by account and cost center';
  END IF;

  SELECT coalesce(sum(balance),0) INTO retained FROM ledger_year_balances(NEW."tenantId", NEW."companyId", NEW."sourceId");
  IF (SELECT count(*) FROM "LedgerLine" l JOIN "LedgerAccount" a ON a.id = l."accountId"
    WHERE l."entryId" = NEW.id AND a.type NOT IN ('revenue','expense')) <> (CASE WHEN retained = 0 THEN 0 ELSE 1 END)
    OR EXISTS (
      SELECT FROM "LedgerLine" l JOIN "LedgerAccount" a ON a.id = l."accountId"
      WHERE l."entryId" = NEW.id AND a.type NOT IN ('revenue','expense')
        AND (a.type <> 'equity' OR NOT a.active OR l."costCenterId" IS NOT NULL OR l."baseDebit" - l."baseCredit" <> retained)
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Net earnings must transfer to an active retained earnings account';
  END IF;
  RETURN NEW;
END
$check$;

CREATE TRIGGER ledger_zz_validate_closing_entry BEFORE UPDATE OF status ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION ledger_validate_closing_entry();

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION ledger_year_balances(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_validate_year_closure() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_validate_final_period() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_validate_closing_entry() SET search_path TO pg_catalog, %I', ns);
END $scope$;
REVOKE ALL ON FUNCTION ledger_year_balances(uuid,uuid,uuid),ledger_validate_year_closure(),ledger_validate_final_period(),ledger_validate_closing_entry() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ledger_year_balances(uuid,uuid,uuid) TO erp_platform_organization;

CREATE OR REPLACE FUNCTION ledger_post_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  valid_lines int;
  total_lines int;
  debit_total numeric;
  credit_total numeric;
  base_debit_total numeric;
  base_credit_total numeric;
  open_period uuid;
  journal_code text;
  allocated int;
  journal_kind "LedgerJournalType";
BEGIN
  PERFORM ledger_lock(CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END);
  IF TG_OP <> 'INSERT' AND OLD."status" = 'posted' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted ledger entries are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId", NEW."companyId", NEW."id", NEW."idempotencyKey") IS DISTINCT FROM
     (OLD."tenantId", OLD."companyId", OLD."id", OLD."idempotencyKey") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry identity is immutable';
  END IF;
  IF NEW."status" = 'draft' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW."postedById" IS DISTINCT FROM org_actor()
    OR (ledger_scope(NEW."tenantId", NEW."companyId", CASE WHEN NEW."reversesId" IS NULL THEN 'accounting.post' ELSE 'accounting.reverse' END)
      OR (NEW."sourceType" = 'inventory' AND NEW."sourceEvent" = 'posted' AND stock_trusted_writer()
        AND stock_document_post_permitted(NEW."tenantId", NEW."companyId", NEW."sourceId"))
      OR (NEW."sourceType" = 'treasurySettlement' AND NEW."sourceEvent" = 'posted'
        AND treasury_settlement_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" = 'treasuryTransfer' AND NEW."sourceEvent" = 'posted'
        AND treasury_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" = 'salesInvoice' AND NEW."sourceEvent" = 'posted'
        AND sales_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" IN ('vendorBill','purchaseReturn') AND NEW."sourceEvent" = 'posted'
        AND purchase_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceType",NEW."sourceId"))) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use authorized ledger posting';
  END IF;
  SELECT p."id" INTO open_period FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
    WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
    AND p."closedAt" IS NULL AND y."closedAt" IS NULL AND NEW."date" BETWEEN p."start" AND p."end";
  IF open_period IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No open fiscal period for entry date';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "OrgCompany" c WHERE c."tenantId" = NEW."tenantId"
    AND c."id" = NEW."companyId" AND c."baseCurrency" = NEW."baseCurrency") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger base currency does not match the company';
  END IF;
  IF (NEW."currency" = NEW."baseCurrency" AND NEW."rate" <> 1)
    OR (NEW."currency" <> NEW."baseCurrency" AND NEW."reversesId" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "LedgerRate" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r."from" = NEW."currency" AND r."to" = NEW."baseCurrency" AND r."date" = NEW."rateDate"
      AND r."rate" = NEW."rate" AND r."source" = NEW."rateSource"
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger exchange-rate snapshot is invalid';
  END IF;
  SELECT j."type" INTO journal_kind FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId"
    AND j."companyId" = NEW."companyId" AND j."id" = NEW."journalId";
  SELECT count(*), sum(l."debit"), sum(l."credit"), sum(l."baseDebit"), sum(l."baseCredit")
    INTO total_lines, debit_total, credit_total, base_debit_total, base_credit_total FROM "LedgerLine" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id";
  SELECT count(*) INTO valid_lines FROM "LedgerLine" l JOIN "LedgerAccount" a ON a."id" = l."accountId"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id"
    AND (a."active" OR NEW."reversesId" IS NOT NULL OR (NEW."sourceType" = 'fiscalClose' AND a.type IN ('revenue','expense'))) AND a."postable"
    AND l."baseDebit" = round(l."debit" * NEW."rate", 4) AND l."baseCredit" = round(l."credit" * NEW."rate", 4)
    AND (journal_kind <> 'opening' OR a."type" IN ('asset', 'liability', 'equity'));
  IF total_lines < 2 OR valid_lines <> total_lines THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid ledger lines';
  END IF;
  IF debit_total <> credit_total OR base_debit_total <> base_credit_total THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry is unbalanced';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND (
    NOT EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."id" = NEW."reversesId" AND e."status" = 'posted'
      AND e."journalId" = NEW."journalId" AND e."date" <= NEW."date" AND e."currency" = NEW."currency" AND e."rate" = NEW."rate"
      AND e."rateDate" = NEW."rateDate" AND e."rateSource" = NEW."rateSource" AND e."baseCurrency" = NEW."baseCurrency"
      AND e."reversesId" IS NULL)
    OR EXISTS (
      SELECT 1 FROM (SELECT "position", "accountId", "debit", "credit", "costCenterId" FROM "LedgerLine" WHERE "entryId" = NEW."reversesId") old_line
      FULL JOIN (SELECT "position", "accountId", "debit", "credit", "costCenterId" FROM "LedgerLine" WHERE "entryId" = NEW."id") new_line USING ("position")
      WHERE old_line."accountId" IS DISTINCT FROM new_line."accountId"
        OR old_line."costCenterId" IS DISTINCT FROM new_line."costCenterId"
        OR old_line."debit" IS DISTINCT FROM new_line."credit" OR old_line."credit" IS DISTINCT FROM new_line."debit"
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reversal does not match its original entry';
  END IF;
  UPDATE "LedgerJournal" SET "nextNumber" = "nextNumber" + 1
    WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId" AND "id" = NEW."journalId"
    RETURNING "code", "nextNumber" - 1 INTO journal_code, allocated;
  IF allocated IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal numbering is unavailable';
  END IF;
  NEW."periodId" = open_period;
  NEW."number" = journal_code || '-' || lpad(allocated::text, greatest(6, length(allocated::text)), '0');
  NEW."postedAt" = clock_timestamp();
  RETURN NEW;
END
$guard$;
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I',current_schema()); END $scope$;

COMMIT;
