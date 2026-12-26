import { cookies } from 'next/headers';
import { Console } from '@erp/ui';
import { AuthScreen } from '@erp/ui/auth';
import { accountSession } from '@erp/ui/session';
import { OrganizationWorkspace } from '@erp/ui/organizations';

export default async function Page() {
  const store = await cookies();
  const session = await accountSession('company', store.get('company_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="web" screen="unavailable" />;
  if (!session) return <AuthScreen surface="web" screen={store.has('company_refresh') ? 'resume' : 'sign-in'} />;
  return <Console surface="web"><OrganizationWorkspace /></Console>;
}
