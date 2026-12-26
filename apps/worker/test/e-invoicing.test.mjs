import assert from 'node:assert/strict';
import test from 'node:test';
import { etaProvider } from '../dist/e-invoicing.js';

const credentials = { environment:'preprod',clientId:'fixture-client',clientSecret:'fixture-secret' };
const token = () => Response.json({ access_token:'test-token',expires_in:3600 });
const signed = '{ "internalID": "SI-2026-000001", "signatures": [] }';
const internalId = 'SI-2026-000001';
const submissionId = 'SUBMISSION123456';
const documentId = 'DOCUMENT123456';

test('ETA authorizes, preserves the signed JSON bytes, and polls its returned provider IDs', async () => {
  const calls = [];
  const adapter = etaProvider(credentials,async (url,options) => {
    calls.push({ url,options });
    if (url.endsWith('/connect/token')) return token();
    if (options.method === 'POST') {
      return Response.json({ submissionUUID:submissionId,acceptedDocuments:[{ internalId,uuid:documentId }] },{ status:202 });
    }
    return Response.json({ overallStatus:'valid',documentSummary:[{ uuid:documentId,status:'Valid' }] });
  });
  const submitted = await adapter.submit(internalId,signed);
  assert.deepEqual(submitted,{ state:'submitted',reference:{ submissionId,documentId } });
  assert.deepEqual(await adapter.status(submitted.reference),{ state:'valid' });
  assert.equal(calls.length,3);
  assert.equal(calls[0].url,'https://id.preprod.eta.gov.eg/connect/token');
  assert.equal(calls[0].options.body.get('grant_type'),'client_credentials');
  assert.equal(calls[1].options.body,'{"documents":[' + signed + ']}');
  assert.equal(calls[1].options.headers.authorization,'Bearer test-token');
  assert.equal(calls[2].url,'https://api.preprod.invoicing.eta.gov.eg/api/v1.0/documentsubmissions/' + submissionId + '?pageNo=1&pageSize=1');
});

test('ETA throttling can retry and an ambiguous outcome requires review', async () => {
  const throttled = etaProvider(credentials,async (url) =>
    url.endsWith('/connect/token') ? token() : new Response(null,{ status:429,headers:{ 'Retry-After':'120' } }));
  assert.deepEqual(await throttled.submit(internalId,signed),{ state:'retry',delaySeconds:120 });
  const ambiguous = etaProvider(credentials,async (url) => {
    if (url.endsWith('/connect/token')) return token();
    throw new Error('network dropped after request');
  });
  assert.deepEqual(await ambiguous.submit(internalId,signed),{ state:'review',reason:'eta_submission_outcome_unknown' });
});

test('ETA does not attach references for another internal document', async () => {
  const adapter = etaProvider(credentials,async (url) =>
    url.endsWith('/connect/token') ? token() :
      Response.json({ submissionUUID:submissionId,acceptedDocuments:[{ internalId:'OTHER',uuid:documentId }] },{ status:202 }));
  assert.deepEqual(await adapter.submit(internalId,signed),{ state:'review',reason:'eta_submission_reference_missing' });
});
