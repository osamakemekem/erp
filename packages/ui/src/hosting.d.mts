export function configuredOrigin(
  key: 'ERP_API_ORIGIN' | 'ERP_WORKSPACE_ORIGIN' | 'ERP_PLATFORM_ORIGIN' | 'REPRESENTATIVE_WEB_ORIGIN',
  localOrigin: string,
  env?: NodeJS.ProcessEnv,
): string;

export function apiOrigin(env?: NodeJS.ProcessEnv): string;
