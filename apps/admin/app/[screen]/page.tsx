import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { AuthScreen } from '@erp/ui/auth';
import { accountSession, authScreens, type AuthScreenName } from '@erp/ui/session';
import { Console } from '@erp/ui';
import { BillingAdminWorkspace } from '@erp/ui/platform-billing';
import { PlatformBackupWorkspace } from '@erp/ui/platform-backups';
import { PlatformRecoveryScreen } from '@erp/ui/platform-recovery';
import { configuredOrigin } from '@erp/ui/hosting';

export default async function Page({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (screen === 'platform-recovery') return <PlatformRecoveryScreen />;
  const operations = screen === 'billing' || screen === 'backups';
  if (!operations && (screen === 'sign-up' || !authScreens.includes(screen as AuthScreenName))) notFound();
  if (screen !== 'account' && !operations) return <AuthScreen surface="admin" screen={screen as AuthScreenName}
    recoveryUrl={configuredOrigin('ERP_PLATFORM_ORIGIN', 'http://localhost:3402') + '/platform-recovery'} />;

  const store = await cookies();
  const session = await accountSession('platform', store.get('platform_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="admin" screen="unavailable" />;
  if (!session) redirect(store.has('platform_refresh') ? '/' : '/sign-in');
  if (operations && session.enrollmentRequired) redirect('/account');
  if (screen === 'billing') return <Console surface="admin"><BillingAdminWorkspace /></Console>;
  if (screen === 'backups') return <Console surface="admin"><PlatformBackupWorkspace /></Console>;

  return <AuthScreen surface="admin" screen="account" email={session.email} enrollmentRequired={session.enrollmentRequired} />;
}
