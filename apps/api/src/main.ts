import { loadProjectEnv } from '@erp/config';
import { createApp } from './app.js';
import { parseEnv } from './env.js';
import { createDependencies } from './dependencies.js';

async function main() {
  loadProjectEnv({ localAuth: true });
  const env = parseEnv(process.env);
  const dependencies = createDependencies(env);
  try {
    if (env.ERP_HOSTED_AUTH_ENABLED && (await dependencies.probe()).status !== 'ok') {
      throw new Error('Hosted authentication dependencies are unavailable');
    }
    const app = await createApp(env, dependencies.probe, dependencies, dependencies.auth);
    await app.listen(env.API_PORT, env.API_HOST);
  } catch {
    await dependencies.onApplicationShutdown();
    throw new Error('API could not bind or initialize.');
  }
}

main().catch((error: Error) => {
  console.error(JSON.stringify({ level: 'error', message: error.message }));
  process.exitCode = 1;
});
