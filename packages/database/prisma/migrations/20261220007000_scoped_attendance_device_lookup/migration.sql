BEGIN;

CREATE FUNCTION hr_attendance_delivery_device(device_id uuid)
RETURNS TABLE ("tenantId" uuid, "companyId" uuid, "actorId" uuid, version integer, credential text)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT d."tenantId", d."companyId", d."actorId", d.version, d.credential::text
  FROM "HrAttendanceDevice" d
  WHERE d.id = device_id AND d.active
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION hr_attendance_delivery_device(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION hr_attendance_delivery_device(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hr_attendance_delivery_device(uuid) TO erp_platform_api;

COMMIT;
