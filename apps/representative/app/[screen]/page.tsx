import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { AuthScreen } from '@erp/ui/auth';
import { accountSession, authScreens, type AuthScreenName } from '@erp/ui/session';

export default async function Page({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (!(authScreens as readonly string[]).includes(screen)) notFound();
  if (screen !== 'account') return <AuthScreen surface="web" screen={screen as AuthScreenName} />;
  const store = await cookies();
  const session = await accountSession('company', store.get('company_access')?.value);
  if (session === 'unavailable') return <AuthScreen surface="web" screen="unavailable" />;
  if (!session) return <AuthScreen surface="web" screen={store.has('company_refresh') ? 'resume' : 'sign-in'} />;
  return <AuthScreen surface="web" screen="account" email={session.email} />;
}
