# CRM API

The company workspace uses `/api/v1/workspace/tenants/:tenantId/companies/:companyId/crm`. CRM requires an active session, entitlement and a grant covering the relevant branch. Representatives see records assigned to them. Managers can manage assignments within their scope.

| Operation | Route |
| --- | --- |
| Read branches, capabilities, sources, segments and pipelines | `GET /setup` |
| Create or update a company-wide definition | `POST /configuration/:kind`, `PATCH /configuration/:kind/:id` |
| Create a stage in a pipeline | `POST /pipelines/:id/stages` |
| Read available assignees in a branch | `GET /members?branchId=UUID` |
| Look up customers or quotation items | `GET /options/customers`, `GET /options/products` with `branchId` and optional `search` |
| List, create, read, or update leads | `GET /leads`, `POST /leads`, `GET /leads/:id`, `PATCH /leads/:id` |
| Assign or remove a segment | `PATCH /leads/:id/segments/:segmentId` |
| Convert a qualified lead to a customer | `POST /leads/:id/convert` |
| List, create, read, or update opportunities | `GET /opportunities`, `POST /opportunities`, `GET /opportunities/:id`, `PATCH /opportunities/:id` |
| Generate a quotation from an opportunity | `POST /opportunities/:id/quote` |
| List or record activities and notes | `GET /activities`, `POST /activities` |
| Complete an activity | `PATCH /activities/:id/complete` |
| Read the forecast by month and currency | `GET /forecast?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| Read monthly totals and the pipeline stage breakdown in one response | `GET /forecast/detail?from=YYYY-MM-DD&to=YYYY-MM-DD&branchId=` |

Leads progress from new to qualified or disqualified. Qualified leads can convert. Conversion identifies existing contacts by tax number, email or phone, and by name when those identifiers are absent. An ambiguous or archived match requires review. Concurrent conversions of the same lead reuse the recorded customer.

Opportunities originate from a qualified prospect or an active customer. Stages define the probability and outcome. Forecasts use expected close dates and report open, weighted and won values by currency. Weighted value multiplies an open opportunity's expected value by the stage probability.

In **CRM → Forecast**, the pipeline stage breakdown groups the same visible opportunities by pipeline, current stage and currency. The stage's expected value includes opportunities at that stage, and its weighted open value applies only to open opportunities. Both views use the selected branch and expected close dates. CRM shows the linked quotation's status after it converts to an order. Order details continue to require Sales permissions.

Activities record calls, meetings, tasks and notes against a lead or opportunity. Meetings and tasks require a due date. The signed-in assignee can view due, incomplete reminders with `GET /activities?reminders=true`. Conversion, assignment, stage and activity events remain in record history.

A quotation requires a customer, dates and item lines. The API uses the opportunity currency and creates one linked Sales quotation. Repeating the same idempotency key and input returns that quotation. A changed replay or second conversion conflicts.
