import { MarketingPage } from '@erp/ui';
import { PublishedPlanPricing } from '@erp/ui/platform-billing';
import { configuredOrigin } from '@erp/ui/hosting';

export default function Page() {
  const origin = configuredOrigin('ERP_WORKSPACE_ORIGIN', 'http://127.0.0.1:3400');
  return <MarketingPage page="pricing"><PublishedPlanPricing enrollmentUrl={new URL('/sign-up',origin).href} /></MarketingPage>;
}
