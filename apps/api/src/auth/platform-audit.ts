import type { Prisma } from '@erp/database';

export async function platformSecurityAudit(tx: Prisma.TransactionClient, data: Prisma.PlatformAuditCreateManyInput) {
  await tx.$executeRaw`SET LOCAL ROLE erp_platform_operator`;
  await tx.platformAudit.createMany({ data });
  await tx.$executeRaw`SET LOCAL ROLE NONE`;
}
