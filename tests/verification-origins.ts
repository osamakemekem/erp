const base = Number(process.env.ERP_VERIFY_PORT_BASE ?? '3400');
if (!Number.isInteger(base) || base < 1024 || base > 65531) {
  throw new Error('ERP_VERIFY_PORT_BASE requires room for five unprivileged loopback ports.');
}

export const browserOrigin = {
  company: 'http://127.0.0.1:' + base,
  platform: 'http://127.0.0.1:' + (base + 2),
};
export const platformKeyOrigin = 'http://localhost:' + (base + 2);
export const marketingOrigin = 'http://127.0.0.1:' + (base + 3);
export const representativeOrigin = 'http://127.0.0.1:' + (base + 4);
export const apiOrigin = 'http://127.0.0.1:' + (process.env.API_PORT || base + 1);
