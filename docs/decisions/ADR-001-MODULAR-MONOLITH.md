# ADR 001 — Modular monolith

Accepted. Use one NestJS API with explicit domain boundaries and one background worker. This keeps cross-module writes inside controlled transactions and reduces operation overhead. Independent domain services would require distributed consistency from the first MVP release.
