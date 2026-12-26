BEGIN;

CREATE TABLE "HrEmployeeCreation" (
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  "employeeId" uuid NOT NULL,
  "actorId" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("tenantId", "companyId", "employeeId"),
  FOREIGN KEY ("tenantId", "companyId", "employeeId")
    REFERENCES "HrEmployee" ("tenantId", "companyId", id) ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "HrEmployeeCreation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrEmployeeCreation" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "HrEmployeeCreation" TO erp_platform_organization;
CREATE POLICY hr_employee_creation_read ON "HrEmployeeCreation" FOR SELECT TO erp_platform_organization
  USING (hr_employee_scope("tenantId", "companyId", "employeeId", 'manage'));

CREATE FUNCTION hr_record_employee_creation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE actor uuid := org_actor();
BEGIN
  IF actor IS NOT NULL THEN
    INSERT INTO "HrEmployeeCreation" ("tenantId", "companyId", "employeeId", "actorId")
      VALUES (NEW."tenantId", NEW."companyId", NEW.id, actor);
  END IF;
  RETURN NEW;
END
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION hr_record_employee_creation() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;
REVOKE ALL ON FUNCTION hr_record_employee_creation() FROM PUBLIC;
CREATE TRIGGER hr_employee_creation AFTER INSERT ON "HrEmployee"
  FOR EACH ROW EXECUTE FUNCTION hr_record_employee_creation();

COMMIT;
