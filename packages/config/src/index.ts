import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { databaseUrl, originList, redisUrl } from '@erp/validation';

export function loadProjectEnv({ localAuth = false } = {}) {
  const load = (name: string) => {
    try {
      loadEnvFile(fileURLToPath(new URL('../../../' + name, import.meta.url)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  };
  load('.env');
  if (localAuth && (process.env.NODE_ENV === undefined || process.env.NODE_ENV === 'development')) {
    load('.env.auth');
  }
}

export { databaseUrl, originList, redisUrl };
