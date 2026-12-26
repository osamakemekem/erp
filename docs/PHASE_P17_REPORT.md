# P17 customer relationship management

P17 passed `pnpm verify` with 38 migrations in both ERP schemas, six Jest tests, three ETA fixture tests, 10 builds, 17 browser tests, 17 API tests and BullMQ readiness.

Local verification covered lead sources, segmentation, pipelines and stages, qualification, assignment, customer conversion, calls, meetings, tasks, notes, reminders, forecasting, and conversion to Sales quotations. It checked company and branch access, weighted forecasts, reuse of an existing contact under concurrent conversion, and a branch-scoped representative creating a quotation without access to the general Sales workspace. Quotation replay returned the original and a second conversion with a different key was rejected.

Reminders appear in the CRM workspace for the assigned user. Forecasts use opportunity values and probabilities by expected close month and currency.

[CRM API](api/CRM.md)
