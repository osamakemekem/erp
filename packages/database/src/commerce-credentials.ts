import { sealSecret, verifySignedDelivery } from './sealed-secrets.js';

const purpose = 'erp:commerce:connection-credential:v1';

export function sealCommerceCredential(secret: string, connectionId: string, credential: string) {
  return sealSecret(secret, purpose, connectionId, credential);
}

export function verifyCommerceSignature(secret: string, connectionId: string, envelope: string, timestamp: string, signature: string, body: Buffer) {
  return verifySignedDelivery(secret, purpose, connectionId, envelope, timestamp, signature, body);
}
