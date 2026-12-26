# Database conventions

Use UUID keys, real foreign keys, constraints and indexed tenant/company scope. Store UTC event timestamps and distinct business dates. Use fixed precision decimals for money and stock; define scales for each field and transport decimal values as strings.

Review SQL migrations. Use separate application and migration roles when tenant schemas land. Keep published financial postings and completed inventory movements immutable. Use auditable reversals for corrections and use idempotency and transactions for coupled writes.
