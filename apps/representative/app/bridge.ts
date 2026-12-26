import { authBackend } from '@erp/ui/session';
import { configuredOrigin } from '@erp/ui/hosting';

export async function bridge(request: Request, path: string) {
  const browserOrigin = configuredOrigin('REPRESENTATIVE_WEB_ORIGIN', 'http://127.0.0.1:3404');
  const companyOrigin = configuredOrigin('ERP_WORKSPACE_ORIGIN', 'http://127.0.0.1:3400');
  const origin = request.headers.get('origin');
  if ((request.method !== 'GET' || origin) && origin !== browserOrigin) return new Response(null, { status: 403 });
  const headers = new Headers({ 'cache-control': 'no-store' });
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  let body: string | undefined;
  if (request.method !== 'GET') {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return new Response(null, { status: 400 });
    if (Number(request.headers.get('content-length')) > 262_144) return new Response(null, { status: 413 });
    body = await request.text();
    if (new TextEncoder().encode(body).length > 262_144) return new Response(null, { status: 413 });
    headers.set('origin', companyOrigin);
    headers.set('content-type', 'application/json');
  }
  const url = new URL(authBackend() + '/api/v1/' + path);
  url.search = new URL(request.url).search;
  try {
    const response = await fetch(url, { method: request.method, headers, body, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const result = new Headers({ 'cache-control': 'no-store' });
    const contentType = response.headers.get('content-type');
    const requestId = response.headers.get('x-request-id');
    if (contentType) result.set('content-type', contentType);
    if (requestId) result.set('x-request-id', requestId);
    for (const cookie of response.headers.getSetCookie()) result.append('set-cookie', cookie);
    return new Response(response.body, { status: response.status, headers: result });
  } catch {
    return new Response(null, { status: 503 });
  }
}
