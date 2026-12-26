export type ProviderReference = { submissionId: string; documentId: string };

type Retry = { state: 'retry'; delaySeconds: number };
type Review = { state: 'review'; reason: string };
type Rejected = { state: 'rejected'; reason: string };

export interface EInvoiceProvider {
  submit(internalId: string, signedDocument: string): Promise<{ state: 'submitted'; reference: ProviderReference } | Retry | Review | Rejected>;
  status(reference: ProviderReference): Promise<{ state: 'valid' } | { state: 'processing' } | Retry | Review | Rejected>;
}

const environments = {
  preprod: { identity: 'https://id.preprod.eta.gov.eg', api: 'https://api.preprod.invoicing.eta.gov.eg' },
  production: { identity: 'https://id.eta.gov.eg', api: 'https://api.invoicing.eta.gov.eg' },
} as const;

export type EtaEnvironment = keyof typeof environments;

const object = (value: unknown): Record<string,unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
const rows = (value: unknown): Record<string,unknown>[] =>
  Array.isArray(value) ? value.map(object).filter((item) => item !== undefined) : [];
const providerId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9]{8,64}$/.test(value);
const review = (reason: string): Review => ({ state:'review',reason });
const retry = (response?: Response): Retry => {
  const value = response?.headers.get('Retry-After');
  const seconds = value && /^\d+$/.test(value) ? Number(value) : 60;
  return { state:'retry',delaySeconds:Math.min(86400,Math.max(seconds,30)) };
};
async function read(response: Response) {
  return object(await response.json().catch(() => undefined));
}

export function etaProvider(settings: { environment: EtaEnvironment; clientId: string; clientSecret: string }, transport = fetch): EInvoiceProvider {
  const endpoints = environments[settings.environment];
  const collection = endpoints.api + '/api/v1.0/documentsubmissions/';
  let token: { value: string; expires: number } | undefined;
  async function authorize(): Promise<string | Retry | Review> {
    if (token && token.expires > Date.now()) return token.value;
    let response: Response;
    try {
      response = await transport(endpoints.identity + '/connect/token',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{
          authorization:'Basic ' + Buffer.from(settings.clientId + ':' + settings.clientSecret,'utf8').toString('base64'),
          'content-type':'application/x-www-form-urlencoded',
        },
        body:new URLSearchParams({ grant_type:'client_credentials',scope:'InvoicingAPI' }),
      });
    } catch {
      return retry();
    }
    if (response.status === 429 || response.status >= 500) return retry(response);
    const result = response.ok ? await read(response) : undefined;
    if (typeof result?.access_token !== 'string' || typeof result.expires_in !== 'number' ||
        !Number.isFinite(result.expires_in) || result.expires_in <= 0) return review('eta_authentication');
    token = { value:result.access_token,expires:Date.now() + Math.max(result.expires_in - 60,0) * 1000 };
    return token.value;
  }

  return {
    async submit(internalId, signedDocument) {
      const access = await authorize();
      if (typeof access !== 'string') return access;
      let response: Response;
      try {
        response = await transport(collection,{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
          headers:{ authorization:'Bearer ' + access,'content-type':'application/json' },
          body:'{"documents":[' + signedDocument + ']}',
        });
      } catch {
        return review('eta_submission_outcome_unknown');
      }
      if (response.status === 401) { token = undefined; return retry(response); }
      if (response.status === 429) return retry(response);
      if (response.status === 400) return { state:'rejected',reason:'eta_bad_structure' };
      if (response.status === 403) return review('eta_submitter_denied');
      if (response.status === 422) return review('eta_duplicate_submission');
      if (response.status !== 202) return review('eta_submission_outcome_unknown');
      const result = await read(response);
      const accepted = rows(result?.acceptedDocuments).find((entry) => entry.internalId === internalId);
      const submissionId = result?.submissionUUID;
      const documentId = accepted?.uuid;
      if (providerId(submissionId) && providerId(documentId)) return { state:'submitted',reference:{ submissionId,documentId } };
      if (rows(result?.rejectedDocuments).some((entry) => entry.internalId === internalId)) {
        return { state:'rejected',reason:'eta_rejected_document' };
      }
      return review('eta_submission_reference_missing');
    },
    async status(reference) {
      if (!providerId(reference.submissionId) || !providerId(reference.documentId)) return review('eta_submission_reference_missing');
      const access = await authorize();
      if (typeof access !== 'string') return access;
      let response: Response;
      try {
        response = await transport(collection + reference.submissionId + '?pageNo=1&pageSize=1',{
          redirect:'error',signal:AbortSignal.timeout(15000),headers:{ authorization:'Bearer ' + access },
        });
      } catch {
        return retry();
      }
      if (response.status === 401) { token = undefined; return retry(response); }
      if (response.status === 429 || response.status >= 500) return retry(response);
      if (!response.ok) return review('eta_status_unavailable');
      const result = await read(response);
      const item = rows(result?.documentSummary).find(({ uuid }) => uuid === reference.documentId);
      const status = typeof item?.status === 'string' ? item.status.toLowerCase() : undefined;
      if (status === 'valid') return { state:'valid' };
      if (status === 'submitted' || result?.overallStatus === 'in progress') return { state:'processing' };
      if (status === 'invalid' || status === 'rejected' || status === 'cancelled') return { state:'rejected',reason:'eta_' + status };
      return review('eta_status_unrecognized');
    },
  };
}
