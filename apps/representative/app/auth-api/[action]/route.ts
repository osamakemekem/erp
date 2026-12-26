import { bridge } from '../../bridge';

async function handle(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (!/^[a-z-]{1,32}$/.test(action)) return new Response(null, { status: 404 });
  return bridge(request, 'auth/company/' + action);
}

export { handle as GET, handle as POST };
