'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

const steps = [
  { code: 'company', section: 'settings', title: ['إعداد الشركة', 'Company setup'],
    guidance: ['راجع العملة الأساسية والفترة المالية والفروع.', 'Review the base currency, fiscal calendar and branches.'] },
  { code: 'access', section: 'team', title: ['الفريق والصلاحيات', 'Team and permissions'],
    guidance: ['راجع أدوار الأعضاء والصلاحيات لكل فرع.', 'Review member roles and which branches each person can access.'] },
  { code: 'masterData', section: 'catalog', title: ['الأصناف وجهات الاتصال', 'Items and contacts'],
    guidance: ['طابق رموز الأصناف والعملاء والموردين مع ملف المصدر.', 'Match item, customer and supplier codes to the source after import.'] },
  { code: 'ledger', section: 'accounting', title: ['الأرصدة المحاسبية الافتتاحية', 'Opening general ledger'],
    guidance: ['قارن إجمالي المدين والدائن في القيد الافتتاحي مع ملف المصدر.', 'Compare opening journal debit and credit totals with the source.'] },
  { code: 'stock', section: 'inventory', title: ['المخزون الافتتاحي', 'Opening stock'],
    guidance: ['طابق الكمية والقيمة حسب الموقع والصنف مع المستند الافتتاحي.', 'Match quantity and value by location and item to the opening stock document.'] },
  { code: 'trade', section: 'treasury', title: ['الذمم الافتتاحية', 'Opening receivables and payables'],
    guidance: ['طابق الذمم حسب المستند وتاريخ الاستحقاق ثم اختبر التسوية.', 'Match open balances by document and due date, then test a settlement.'] },
  { code: 'reconciliation', section: 'support', title: ['تسليم نتائج المطابقة', 'Reconciliation handoff'],
    guidance: ['سجّل مرجع مراجعة المحاسب ومسؤول المخزون. افتح طلب دعم عند الحاجة.', 'Record the accounting and warehouse review reference. Open a support case for a difference that needs follow-up.'] },
] as const satisfies readonly { code: string; section: string; title: Text; guidance: Text }[];
type StepCode = typeof steps[number]['code'];
type Checkpoint = { code: StepCode; reviewed: boolean; reference: string | null; updatedAt: string };

export function OnboardingChecklist({ companyPath }: { companyPath: string }) {
  const { t, preferences } = usePreferences();
  const path = '/workspace-api' + companyPath + '/onboarding-checkpoints';
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>();
  const [busy, setBusy] = useState<StepCode>();
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState<StepCode>();
  const format = new Intl.DateTimeFormat(preferences.locale, { dateStyle: 'medium' });
  const reviewedCount = checkpoints?.filter((step) => step.reviewed).length ?? 0;
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Checkpoints unavailable');
      const data: Checkpoint[] = await response.json();
      if (!controller.signal.aborted) setCheckpoints(data);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [path]);

  async function review(event: FormEvent<HTMLFormElement>, code: StepCode, reviewed: boolean) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(code); setError(false); setSaved(undefined);
    try {
      const response = await fetch(path + '/' + code, {
        method: 'PUT', cache: 'no-store', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewed, reference: reviewed ? String(fields.get('reference') ?? '').trim() || null : null }),
      });
      if (!response.ok) throw new Error('Checkpoint could not be saved');
      setCheckpoints(await response.json());
      setSaved(code);
    } catch { setError(true); }
    finally { setBusy(undefined); }
  }

  return <section className="enterprise-stack" aria-label={t(['قائمة الإعداد', 'Setup checklist'])}>
    <p>{t(['سجّل نتائج المراجعة لهذه الشركة. احتفظ بأدلة المطابقة في مساحة العمل المعتمدة.',
      'Track reviews for this company. Keep the reconciliation evidence in the approved workspace.'])}</p>
    {error && <p role="alert" className="enterprise-alert">{t(['تعذر تحميل قائمة الإعداد أو حفظها.', 'The setup checklist could not be loaded or saved.'])}</p>}
    {checkpoints && <p>{t(['تمت مراجعة ' + reviewedCount + ' من ' + steps.length + '.', reviewedCount + ' of ' + steps.length + ' reviewed.'])}</p>}
    {checkpoints && steps.map((step) => {
      const current = checkpoints.find(({ code }) => code === step.code);
      return <details key={step.code} className="enterprise-form">
        <summary>{t(step.title)} · {t(current?.reviewed ? ['تمت المراجعة', 'Reviewed'] : ['بانتظار المراجعة', 'Awaiting review'])}</summary>
        <div className="enterprise-stack">
          <p>{t(step.guidance)}</p>
          <a className="enterprise-row-link" href={'#' + step.section}>{t(['فتح مساحة العمل', 'Open workspace'])}</a>
          <form aria-label={t(step.title)} onSubmit={(event) => void review(event, step.code, !current?.reviewed)}>
            {current?.reviewed ? <p><bdi>{format.format(new Date(current.updatedAt))}</bdi>{current.reference && <> · <bdi>{current.reference}</bdi></>}</p>
              : <label>{t(['مرجع المراجعة (اختياري)', 'Review reference (optional)'])}<input name="reference" maxLength={160} /></label>}
            <button type="submit" className="button button-subtle" disabled={Boolean(busy)}>
              {t(current?.reviewed ? ['إعادة فتح المراجعة', 'Reopen review'] : ['تسجيل المراجعة', 'Mark reviewed'])}
            </button>
            {saved === step.code && <p role="status">{t(['حُفظت حالة المراجعة.', 'Review status saved.'])}</p>}
          </form>
        </div>
      </details>;
    })}
  </section>;
}
