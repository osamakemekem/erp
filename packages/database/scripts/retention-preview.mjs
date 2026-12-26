import { Client } from 'pg';

async function main() {
  const [cutoffValue, ...extra] = process.argv.slice(2);
  const cutoff = new Date(cutoffValue ?? '');
  if (extra.length || !Number.isFinite(cutoff.getTime()) || cutoff.toISOString() !== cutoffValue || cutoff > new Date()) {
    console.error('Supply one past UTC cutoff, for example 2026-01-01T00:00:00.000Z.');
    process.exitCode = 1;
    return;
  }
  const connection = new URL(process.env.DATABASE_URL ?? '');
  const schema = connection.searchParams.get('schema') ?? 'public';
  connection.searchParams.delete('schema');
  const client = new Client({ connectionString: connection.toString() });
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SELECT set_config('search_path', $1, true)", ['"' + schema.replaceAll('"', '""') + '"']);
    await client.query("SET LOCAL statement_timeout = '10s'");
    const { rows: [counts] } = await client.query(`
      SELECT
        (SELECT count(*)::text FROM "AuthSession" WHERE "expiresAt" <= $1::timestamptz) AS "expiredSessions",
        (SELECT count(*)::text FROM "AuthChallenge" WHERE "expiresAt" <= $1::timestamptz) AS "expiredChallenges",
        (SELECT count(*)::text FROM "AuthMailCapture" m JOIN "AuthChallenge" c ON c.hash = m."challengeHash"
          WHERE c."expiresAt" <= $1::timestamptz) AS "expiredChallengeEnvelopes",
        (SELECT count(*)::text FROM "OrgInvitation" WHERE "expiresAt" <= $1::timestamptz) AS "expiredInvitations",
        (SELECT count(*)::text FROM "PlatformAudit" WHERE "createdAt" <= $1::timestamptz) AS "platformAuditAtOrBeforeCutoff"
    `, [cutoff]);
    await client.query('COMMIT');
    console.log(JSON.stringify({ cutoff: cutoff.toISOString(), mode: 'read-only-inventory', counts }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch(() => {
  console.error('Retention inventory failed. Check database access and applied migrations.');
  process.exitCode = 1;
});
