BEGIN;

ALTER TABLE "OrgCompany"
  ADD COLUMN "addressStreet" VARCHAR(160),
  ADD COLUMN "addressDistrict" VARCHAR(120),
  ADD COLUMN "addressCity" VARCHAR(120),
  ADD COLUMN "addressBuilding" VARCHAR(24),
  ADD COLUMN "addressPostalCode" VARCHAR(24),
  ADD COLUMN "addressAdditionalNumber" VARCHAR(24);

ALTER TABLE "OrgBranch"
  ADD COLUMN "addressStreet" VARCHAR(160),
  ADD COLUMN "addressDistrict" VARCHAR(120),
  ADD COLUMN "addressCity" VARCHAR(120),
  ADD COLUMN "addressBuilding" VARCHAR(24),
  ADD COLUMN "addressPostalCode" VARCHAR(24),
  ADD COLUMN "addressAdditionalNumber" VARCHAR(24);

COMMIT;
