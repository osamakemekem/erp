import { cookies } from 'next/headers';
import { AuthScreen } from '@erp/ui/auth';
import { accountSession } from '@erp/ui/session';
import { FieldApp } from './field-app';

export default async function Page() {
  const store = await cookies();
  const session = await accountSession('company', store.get('company_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="web" screen="unavailable" />;
  if (!session) return <AuthScreen surface="web" screen={store.has('company_refresh') ? 'resume' : 'sign-in'} />;
  return <FieldApp email={session.email} />;
}
