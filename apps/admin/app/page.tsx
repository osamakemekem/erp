import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Console } from '@erp/ui';
import { AuthScreen } from '@erp/ui/auth';
import { PlatformWorkspace } from '@erp/ui/platform';
import { accountSession } from '@erp/ui/session';
import { configuredOrigin } from '@erp/ui/hosting';

export default async function Page() {
  const store = await cookies();
  const session = await accountSession('platform', store.get('platform_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="admin" screen="unavailable" />;
  if (!session) return <AuthScreen surface="admin" screen={store.has('platform_refresh') ? 'resume' : 'sign-in'}
    recoveryUrl={configuredOrigin('ERP_PLATFORM_ORIGIN', 'http://localhost:3402') + '/platform-recovery'} />;
  if (session.enrollmentRequired) redirect('/account');
  return <Console surface="admin"><PlatformWorkspace /></Console>;
}
