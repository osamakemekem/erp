import { Pool } from 'pg';
export { OrganizationError, organizationStore, organizationTransaction } from './organizations.js';
export { organizationPermissions, organizationPermission, seedOrganizationRoles, type OrganizationPermission } from './organization-permissions.js';
export { acceptOrganizationInvitation, organizationAccess } from './organization-access.js';
export { PlatformPolicyError, platformStore, platformTransaction } from './platform.js';
export { claimAuthMail, settleAuthMail, verifyAuthMailLogin, type AuthMailClaim, type AuthMailKind, type AuthMailOutcome } from './auth-mail-delivery.js';
export { ledgerStore } from './ledger.js';
export { inventoryStore } from './inventory.js';
export { purchasingCollections, purchasingStore } from './purchasing.js';
export { salesStore } from './sales.js';
export { treasuryStore } from './treasury.js';
export { masterCollections, masterStore, type MasterCollection } from './master-data.js';
export { PrismaClient, type Prisma, type AuthChallengeKind, type AuthIdentity, type AuthRealm, type AuthSession, type PlatformKeyPurpose } from '@prisma/client';

export function createDatabase(connectionString: string) {
  return new Pool({
    connectionString, max: 3, connectionTimeoutMillis: 1500, query_timeout: 1500,
  }).on('error', () => undefined);
}
export { posStore } from './pos.js';
export { crmStore } from './crm.js';
export { representativeStore } from './representatives.js';
export { acceptCommerceWebhook, authenticateCommerce, commerceStore, processCommerceEvent, readCommerceFeed } from './commerce.js';
export { fixedAssetStore } from './fixed-assets.js';
export { authenticateHrDevice, hrDirectory } from './hr-directory.js';
export { hrPayroll } from './hr-payroll.js';
export { projectStore } from './projects.js';
export { productionPlanning } from './production-planning.js';
export { productionPosting } from './production-posting.js';
export { paymentGatewayStore, paymentCallbackCredential, recordPaymentNotice, finishPaymentCheckout, finishPaymentRefund } from './payment-gateways.js';
export { publicBillingPrices, platformBillingAdmin, platformBillingOwner, finishPlatformBillingCheckout,
  recordPlatformBillingEvent, runPlatformBillingCycle } from './platform-billing.js';
export { platformBackupStore, enqueueDailyBackup, claimBackupJob } from './platform-backups.js';
export { analyticsStore,runAnalyticsSchedules,type AnalyticsDefinition } from './analytics.js';
export { analyticsDatasets } from './analytics-datasets.js';
