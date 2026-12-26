# Security principles

The P01 API applies strict origin matching, Helmet headers, bounded request parsers and sanitized HTTP errors. It generates correlation IDs. Logs limit HTTP fields to method, status and duration alongside the correlation ID. Developer OpenAPI requires explicit opt-in in development and disables HSTS for local HTTP.

P02 adds local identity verification, password recovery, realm-specific access, rotating refresh sessions and authentication throttling. Tenant authorization, security audit retention and privileged production MFA are future work. Production operations require reviewed deployment configuration, secret stores, TLS and tested restore procedures. [Local authentication and production gates](AUTHENTICATION.md)
