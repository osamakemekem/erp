# Synthetic Saudi distributor demo

The fixture represents a packaging distributor in Riyadh using SAR. The trade names, accounts and references are fictional. The fixture uses a configured 15% rate for standard-rated transactions. Pilot taxpayer scope, ZATCA issuance and approval of real documents are tracked in P03-001 through P03-003. [ZATCA VAT guidance](https://zatca.gov.sa/en/RulesRegulations/VAT/Pages/About-Vat.aspx)

Run `pnpm test:restricted-api saudi-distributor-api.spec.ts` after building the API and worker. The runner creates a fresh company and uses short-lived credentials in the isolated `erp_auth_verify` schema. The test exercises the same posting APIs used by the workspace. [Verification environment](../DEVELOPMENT_GUIDE.md#verification)

| Workflow | Fixture transactions | Expected outcome |
| --- | --- | --- |
| Purchase and receive | Approve an order for 10 boxes at SAR 40 each. Receive all 10 in lot `RUH-26-01`. Post the supplier bill | Stock of SAR 400, input VAT of SAR 60 and supplier bill of SAR 460 |
| Quote and deliver | Transfer eight boxes to dispatch. Convert a quotation for eight boxes at SAR 70 each, dispatch six, close the unshipped remainder, then post the invoice | Closing releases the reservation for two boxes. The transfer preserves company stock value. The invoice is SAR 483 including SAR 63 output VAT |
| Return and credit | Receive two boxes from the same dispatch and post the linked credit | Stock increases by SAR 80 and the customer credit is SAR 161 |
| Settle | Collect SAR 200 and pay the supplier SAR 250. Then collect the remaining SAR 122 | Customer receivables and the customer statement close at zero. The supplier is owed SAR 210 |
| Reconcile | Compare the stock valuation, open balances and general ledger for the same period | Two boxes at receiving and four at dispatch are worth SAR 240 in total. After the final collection, cash is SAR 572, input VAT is SAR 60, output VAT is SAR 42, and net profit is SAR 120 |

The opening entry funds the till with SAR 500. Before year-end close, assets of SAR 872 equal liabilities of SAR 252, opening equity of SAR 500 and current earnings of SAR 120. At close, one journal transfers the profit to retained earnings and equity rises to SAR 620. The trial balance stays balanced and the goods-received clearing account closes at zero.

The restricted fixture sends competing requests for the dispatch, invoice and linked credit. Each pair produces one posting and one conflict. Retrying the successful request returns the original record, and the expected stock and ledger totals still reconcile.

Present the purchase receipt, lot history, customer quotation, invoice and credit, and treasury allocations before reviewing the ledger tie-out. Design partner goals, training and feedback are pilot evidence under P11.

For the assisted setup drill, have the participant open **Setup checklist** and select one of the opening stock, general ledger or Treasury steps. Ask them to find the linked workspace, explain the source-to-ERP tie-out and record its evidence reference. Use **Support** in the same company to raise a synthetic discrepancy case. The operator changes the case status in the existing support queue and the participant refreshes the customer case list. Record the participant, reviewed checkpoint, evidence reference and case ID alongside the pilot notes. [Onboarding reconciliation](ONBOARDING-RECONCILIATION.md)
