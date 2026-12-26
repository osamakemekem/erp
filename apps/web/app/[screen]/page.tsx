import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { AuthScreen } from '@erp/ui/auth';
import { AcceptOrganizationInvitation } from '@erp/ui/team';
import { accountSession, authScreens, type AuthScreenName } from '@erp/ui/session';
import { Console } from '@erp/ui';
import { BillingOwnerWorkspace } from '@erp/ui/platform-billing';

export default async function Page({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (screen === 'accept-invitation') return <AcceptOrganizationInvitation />;
  if (screen !== 'billing' && !authScreens.includes(screen as AuthScreenName)) notFound();
  if (screen !== 'account' && screen !== 'billing') return <AuthScreen surface="web" screen={screen as AuthScreenName} />;

  const store = await cookies();
  const session = await accountSession('company', store.get('company_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="web" screen="unavailable" />;
  if (!session) redirect(store.has('company_refresh') ? '/' : '/sign-in');
  if (screen === 'billing') return <Console surface="web"><BillingOwnerWorkspace /></Console>;

  return <AuthScreen surface="web" screen="account" email={session.email} />;
}
