import { bridge } from '../../bridge';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handle(request: Request, { params }: { params: Promise<{ segments: string[] }> }) {
  const { segments } = await params;
  if (request.method === 'GET' && segments.length === 1 && segments[0] === 'context') return bridge(request, 'workspace');
  const [tenants, tenantId, companies, companyId, resource, ...tail] = segments;
  if (tenants !== 'tenants' || companies !== 'companies' || resource !== 'representatives' || !tenantId || !uuid.test(tenantId) ||
    !companyId || !uuid.test(companyId) || tail.length === 0 || !tail.every((segment) => /^[a-z0-9-]{1,48}$/.test(segment))) {
    return new Response(null, { status: 404 });
  }
  return bridge(request, 'workspace/' + segments.join('/'));
}

export { handle as GET, handle as POST, handle as PATCH };
