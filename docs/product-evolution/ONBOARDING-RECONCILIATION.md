# Customer onboarding and opening data reconciliation

Use one record per company and cutover rehearsal. Keep the source files and signed evidence in the approved customer workspace. Use fictional identifiers and masked references in the engineering evidence.

| Record | Required evidence |
| --- | --- |
| Company and cutover | Tenant and company, base currency, cutover date, covered branches and locations, source owner and reference for the frozen source extract |
| Import | Template and file revision, preview counts, validation issues resolved, confirmation counts and evidence references for imported records |
| Financial review | Source control totals, ERP report or transaction references, differences and resolutions, qualified accounting reviewer, decision and date |
| Warehouse review | Source counts and valuations by location and product, lot or serial details where tracked, ERP evidence, stock reviewer, decision and date |

## Rehearsal procedure

1. Identify the company and branches, open period, catalog references, HR positions and user grants. Rehearse in two isolated company workspaces with synthetic data before loading a customer extract.
2. Import contacts and products, then employees if HR is in scope. Save preview and confirmation counts. Reconcile imported identifiers to the source and retry an unchanged file to confirm that existing records remain unchanged. [Contacts and products](../api/MASTER_DATA.md#import-file-formats) · [Employees](../api/HR_PAYROLL.md#employee-import)
3. Preview the opening general ledger file in company currency. Record debit and credit totals and compare the draft account and cost center amounts with the source. An authorized reviewer can post the draft using the normal journal action and capture the posting number and trial balance. [Opening balance import](../api/LEDGER.md#opening-balance-import)
4. Import opening receivables and payables through Treasury. Review the contact, original document number, original date, due date and remaining amount in company currency before posting. Reconcile aging and statements to the opening control accounts. Capture a later collection or payment and its remaining balance in the rehearsal. [Opening items](../api/TREASURY.md#opening-receivables-and-payables)
5. Import the opening stock file through Inventory and review SKU, location, base quantity, tracking and value before posting. Capture the resulting stock document and ledger numbers. Compare total valuation with the inventory control account and have the reviewer sign the stock reconciliation. [Opening stock import](../api/INVENTORY.md#opening-stock-import)
6. Record unresolved differences, owners and follow-up dates. Accept the company cutover after the required finance and warehouse approvals are recorded. The release gates also require independent deployment and applicable regulatory evidence. [Quality gates](QUALITY-GATES.md)
7. For a rehearsal blocker that needs operator follow-up, open **Support** in the affected company, submit the relevant import or document reference, and record the case ID beside the blocked checkpoint. Refresh the case status during the operator handoff. [Customer support](../api/ORGANIZATIONS.md)

Company managers record completed reviews and evidence references in **Setup checklist** for each company. Reopen a checkpoint after a source revision or an unresolved discrepancy. Retain the independent finance and warehouse sign-offs with the approved cutover evidence.

## قائمة المراجعة لمشغّل الشركة

1. حدد الشركة والفروع والمستودعات وتاريخ بدء العمل والعملة الأساسية والفترة المحاسبية المفتوحة.
2. نزّل القالب من شاشة الاستيراد، ثم عاين ملف العملاء والموردين أو الأصناف أو الموظفين. صحح الصفوف المرفوضة قبل التأكيد واحتفظ بأعداد السجلات المضافة والموجودة.
3. عاين الأرصدة الافتتاحية العامة وراجع تساوي إجمالي المدين والدائن. احفظ قيدًا مسودة وراجعه مع المحاسب المخوّل قبل ترحيله.
4. استورد الذمم الافتتاحية من شاشة الخزينة. راجع جهة الاتصال ورقم المستند الأصلي وتاريخ الاستحقاق والمبلغ المتبقي بعملة الشركة قبل الترحيل. طابق تقرير الأعمار وكشف الحساب مع حسابات الذمم، ثم اختبر تحصيلاً أو دفعةً وسجّل الرصيد المتبقي.
5. طابق المخزون حسب الموقع والصنف والدفعة أو الرقم التسلسلي والقيمة. سجّل الفروق ومراجع التقارير وتوقيع المسؤول عن كل مراجعة.
6. إذا تعثرت خطوة، افتح شاشة **الدعم** في الشركة المعنية، وأرسل مرجع الاستيراد أو المستند. سجّل معرّف الطلب بجانب الخطوة وتابع حالته أثناء التسليم لفريق الدعم.

## Current evidence

Local tests cover individual import permissions, preview, atomic confirmation and retries. The two-company rehearsal loaded contacts, products and employees with shared identifiers and reconciled independent opening ledger posts of SAR 125.2500 and SAR 842.7500. Opening stock added SAR 41.5000 and SAR 83.2500. The companies had receivables of SAR 20.0000 and SAR 75.0000, and payables of SAR 12.0000 and SAR 37.0000. Their final trial balances reconciled to SAR 198.7500 and SAR 1,038.0000. A separate fixture reconciled a collection and a supplier payment reversal against aging, statements and the control accounts. Signed customer acceptance remains open. [Progress](PROGRESS.md) · [Riyadh distributor fixture](SAUDI-DISTRIBUTOR-DEMO.md)
