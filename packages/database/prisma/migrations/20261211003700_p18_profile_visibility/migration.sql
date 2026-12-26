BEGIN;

ALTER POLICY rep_profile_read ON "RepresentativeProfile" USING (
  rep_scope("tenantId","companyId","branchId",'view')
  AND (rep_scope("tenantId","companyId","branchId",'admin') OR (active AND "actorId" = org_actor()))
);

COMMIT;
