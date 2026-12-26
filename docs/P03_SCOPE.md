# P03 scope and verification

Implement repeat-safe onboarding for verified company identities, an owner membership, multiple companies, branches, settings and a validated active context. Owner membership applies across the tenant's companies in this phase. P04 extends the membership model for individual assignments and delegated roles.

An additive migration creates organization records with composite tenant/company foreign keys. Business queries enter a single transaction, assume the restricted ERP organization role, and set an actor and requested context through transaction-local settings. Each request validates the selected scope before further operations. Organization exports use the same context entry point. Tenant jobs must carry explicit scope and revalidate it before reading or writing.

Verify duplicate and concurrent onboarding, ownership, independent organizations, scoped switching and writes, cross-tenant denials, pooled transaction isolation and direct database constraints. Scope any demo or test records to ERP resources.
