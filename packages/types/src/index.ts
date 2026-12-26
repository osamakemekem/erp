export type HealthStatus = 'ok' | 'unavailable';

export interface Readiness {
  status: HealthStatus;
  checks: { postgres: HealthStatus; redis: HealthStatus };
}
