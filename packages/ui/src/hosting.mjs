/**
 * @param {'ERP_API_ORIGIN' | 'ERP_WORKSPACE_ORIGIN' | 'ERP_PLATFORM_ORIGIN' | 'REPRESENTATIVE_WEB_ORIGIN'} key
 * @param {string} localOrigin
 * @param {NodeJS.ProcessEnv} [env]
 */
export function configuredOrigin(key, localOrigin, env = process.env) {
  const value = env[key];
  if (value === undefined) {
    if (env.VERCEL === '1') throw new Error('Missing ' + key);
    return localOrigin;
  }
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value) || !URL.canParse(value)) throw new Error('Invalid origin in ' + key);
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const permitted = env.VERCEL === '1' ? !loopback && url.protocol === 'https:' : loopback || url.protocol === 'https:';
  if (!permitted) {
    throw new Error('Invalid origin in ' + key);
  }
  return url.origin;
}

/** @param {NodeJS.ProcessEnv} [env] */
export function apiOrigin(env = process.env) {
  if (env.ERP_API_ORIGIN !== undefined || env.VERCEL === '1') return configuredOrigin('ERP_API_ORIGIN', '', env);
  const port = Number(env.API_PORT ?? '3401');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API_PORT');
  return 'http://127.0.0.1:' + port;
}
