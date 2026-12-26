# Treasury API

The base path is `/api/v1/workspace/tenants/:tenantId/companies/:companyId/treasury`. Access requires the payments and accounting entitlements plus company or branch permissions. Writes require a company session, the workspace origin and JSON.

| Operation | Path |
| --- | --- |
| Read available accounts, balances, methods, journals and capabilities | `GET /setup` |
| Configure a cash register or bank account | `POST /accounts` |
| Configure a payment method | `POST /methods` |
| List posted transfers | `GET /transfers?page=1` |
| Post a transfer | `POST /transfers` |
| Reverse a transfer | `POST /transfers/:id/reverse` |
| List or post cash movements | `GET /settlements?page=1`, `POST /settlements` |
| Reverse a cash movement | `POST /settlements/:id/reverse` |
| Read open documents and an as-of aging summary | `GET /open?kind=collection&date=YYYY-MM-DD&search=&page=1` |
| Search customers or suppliers for a statement | `GET /statement-parties?kind=collection&search=` |
| Read a contact statement | `GET /statements?kind=collection&contactId=&from=&to=&page=1` |
| List or read opening batches | `GET /opening-items?page=1`, `GET /opening-items/:id` |
| Download a template, preview and stage opening items | `GET /opening-items/import-template`, `POST /opening-items/import-preview`, `POST /opening-items/import` |
| Post or cancel an opening draft | `POST /opening-items/:id/post`, `POST /opening-items/:id/cancel` |
| Read cash closing and reconciliation history on scoped accounts | `GET /cash-controls` |
| Read book balance and available ledger matches on a bank account | `GET /cash-control-options?accountId=&date=YYYY-MM-DD&search=&page=1` |
| Close a counted cash register | `POST /cash-closings` |
| Match and post a bank statement | `POST /reconciliations` |

Use a dedicated postable asset ledger account for each cash or bank account. An optional `branchId` scopes that account to its branch. A transfer sends `sourceId`, `destinationId`, `methodId`, `journalId`, fiscal `date`, `reference`, `idempotencyKey` and an `amount` in base currency as a decimal string. Both accounts must be in scope. Posting checks dated available funds, then writes the transfer and ledger entry in one transaction. A reversal carries its own date, reference and idempotency key and posts the opposite original amounts in the same journal.

Treasury configuration requires `payments.admin`. Transfer posting and reversal require `payments.post` and `payments.reverse` respectively. A transfer remains visible to users with view permission on both linked accounts.

Movements support `collection`, `payment`, `expense` and `receipt`. Post in base currency with the treasury `accountId`, `methodId`, `journalId`, date, reference, amount and idempotency key. A collection or supplier payment applies its complete amount against eligible invoices or bills from one contact. Supply `allocations` with a document ID and base amount per line. Expense and cash receipt postings use an eligible expense or revenue `offsetAccountId`. Treasury cash registers can hold petty cash and post expenses. Reversals post an exact ledger reversal and release their original allocations.

Aging and contact statements use posted documents, credits, payments and reversals as of the requested date. Aging includes due-date buckets and credit balances. `kind=collection` selects receivables and `kind=payment` selects payables. The contact statement lists signed movements, a running balance, and opening and closing balances in company currency. These reports and counterparty allocations require company-wide scope.

## Opening receivables and payables

Open **Treasury → Opening items → Import opening items**. The CSV and Excel templates use `kind,contactCode,sourceNumber,sourceDate,dueDate,amount`. Use `receivable` or `payable`, an active contact with the corresponding role, the original document reference, and ISO dates. Amounts are the remaining balances in company base currency at the cutover date. Use positive amounts for outstanding documents and negative amounts for credit balances. Use text cells for references with leading zeroes. [Import file formats](MASTER_DATA.md#import-file-formats)

Preview and confirmation accept `date`, `reference`, `journalId`, `clearingAccountId`, `idempotencyKey` and either `csv` or `xlsx`. Choose an opening journal, an eligible equity clearing account and a current or past date in an open period. Each row uses the contact's control account override when set, or the company receivables or payables mapping. Posting rechecks contacts, control accounts and prior opening source references. Identical confirmation and posting retries return the existing records.

The importer needs company-wide Treasury view, accounting view and accounting create. Posting needs accounting post, and cancelling a draft needs accounting update. The batch records the importing and posting actors. When posted, opening items join the existing Treasury aging and party statements and their journal posts to the control accounts. Their original due dates drive aging. Statements recognize the opening movement on the cutover date.

Collect or pay positive open items through ordinary settlement and supply their IDs as `documentId`. A settlement cannot predate cutover. A Treasury reversal releases the allocation and posts an opposite cash entry. Credit balances remain visible as credits in aging and statements. Opening items add to customer credit exposure and carry the customer's opening receivable balance into sales approval.

Gateway collections and customer refunds appear in Treasury once posted from their confirmed provider records. A partial payment refund reduces the clearing account and reopens that amount on the customer invoice. The collection and refund retain their provider links and are reconciled through Payment gateways. [Payment gateways API](PAYMENT_GATEWAYS.md)

Cash closing and bank reconciliation require `payments.approve` on the account. A cash closing records the date, counted value and note, and validates the count against the ledger. Movements posted later must use a date after the closed date for that account. A bank statement carries statement dates, opening and closing balances, and matched lines with dates, amounts and references. A ledger line can be matched once. Unmatched book transactions remain available for later statements. Posted closings and matched statements are immutable.
