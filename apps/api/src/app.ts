import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost, Catch, HttpException, type ExceptionFilter, ConsoleLogger, Module,
  type OnApplicationShutdown, Injectable, type PipeTransform, BadRequestException, type ArgumentMetadata,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { CorsOptionsCallback } from '@nestjs/common/interfaces/external/cors-options.interface.js';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { ZodType } from 'zod';
import type { ApiEnv } from './env.js';
import { HealthController, readiness, type ReadinessProbe } from './health.js';
import { AuthController, authOriginAllowed, authService, type AuthRuntime } from './auth/controller.js';
import { OrganizationsController } from './organizations/controller.js';
import { OrganizationAccessController } from './organizations/access-controller.js';
import { PlatformController } from './platform/controller.js';
import { LedgerController } from './organizations/ledger-controller.js';
import { MasterDataController } from './organizations/master-data-controller.js';
import { InventoryController } from './organizations/inventory-controller.js';
import { PurchasingController } from './organizations/purchasing-controller.js';
import { SalesController } from './organizations/sales-controller.js';
import { TreasuryController } from './organizations/treasury-controller.js';
import { PosController } from './organizations/pos-controller.js';
import { CrmController } from './organizations/crm-controller.js';
import { RepresentativesController } from './organizations/representatives-controller.js';
import { CommerceController, CommerceProviderController } from './organizations/commerce-controller.js';
import { FixedAssetsController } from './organizations/fixed-assets-controller.js';
import { HrAttendanceDeviceController, HrController } from './organizations/hr-controller.js';
import { ProjectsController } from './organizations/projects-controller.js';
import { ManufacturingController } from './organizations/manufacturing-controller.js';
import { PaymentGatewayController, PaymentWebhookController, paymentRuntime } from './organizations/payment-gateway-controller.js';
import { PlatformBackupController,backupPolicy } from './platform/backup-controller.js';
import { AnalyticsController } from './organizations/analytics-controller.js';
import { PlatformBillingAdminController, PlatformBillingOwnerController, PlatformBillingPublicController,
  PlatformBillingWebhookController, platformBillingRuntime } from './platform/billing-controller.js';

const safeMessages: Record<number, string> = {
  400: 'Invalid request',
  401: 'Authentication required',
  403: 'Access denied',
  404: 'Resource unavailable',
  409: 'The request conflicts with an existing record',
  413: 'Request body exceeds 256 KB',
  429: 'Too many requests',
  503: 'Service unavailable',
};

const monitoredAuthActions = new Set([
  'login', 'sign-up', 'refresh', 'logout', 'logout-all', 'request-reset',
  'request-verification', 'verify-email', 'reset-password', 'change-password',
  'platform-key-login', 'platform-key-enroll', 'platform-key-register',
  'platform-recovery-codes', 'platform-recovery-request', 'platform-recovery-review',
  'platform-recovery-enroll', 'platform-recovery-register',
]);

function reply(response: Response, status: number) {
  response.status(status).json({
    error: { code: 'HTTP_' + status, message: safeMessages[status] ?? 'Request failed' },
    requestId: response.getHeader('x-request-id'),
  });
}

@Catch()
class SafeErrors implements ExceptionFilter {
  private readonly logger = new ConsoleLogger({ json: true });

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;
    if (!(error instanceof HttpException)) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      const meta = error instanceof Error && 'meta' in error ? error.meta : undefined;
      const sqlState = meta && typeof meta === 'object' && 'code' in meta ? meta.code : undefined;
      this.logger.error({
        requestId: response.getHeader('x-request-id'),
        code: typeof code === 'string' && /^P\d{4}$/.test(code) ? code : 'unexpected',
        sqlState: typeof sqlState === 'string' && /^(?:08|22|23|40|42|53|55|57)[A-Z0-9]{3}$/.test(sqlState) ? sqlState : undefined,
      }, 'RequestFailure');
    }
    reply(response, error instanceof HttpException ? error.getStatus() : 500);
  }
}

@Injectable()
class SchemaPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata) {
    const schema = (metadata.metatype as { schema?: ZodType } | undefined)?.schema;
    if (!schema) return value;
    const result = schema.safeParse(value);
    if (!result.success) throw new BadRequestException();
    return result.data;
  }
}

export async function createApp(env: ApiEnv, probe: ReadinessProbe, shutdown: OnApplicationShutdown, auth?: AuthRuntime,
  paymentTransport: typeof fetch = fetch) {
  if (env.ERP_HOSTED_AUTH_ENABLED && !auth) throw new Error('Hosted authentication dependencies are unavailable');
  @Module({
    controllers: auth ? [HealthController, AuthController, OrganizationsController, OrganizationAccessController, PlatformController, LedgerController, MasterDataController, InventoryController, PurchasingController, SalesController, TreasuryController, PosController, CrmController, RepresentativesController, CommerceController, CommerceProviderController, FixedAssetsController, HrController, HrAttendanceDeviceController, ProjectsController, ManufacturingController, PaymentGatewayController, PaymentWebhookController, PlatformBillingAdminController, PlatformBillingOwnerController, PlatformBillingPublicController, PlatformBillingWebhookController,PlatformBackupController,AnalyticsController] : [HealthController],
    providers: [
      { provide: readiness, useValue: probe },
      { provide: 'dependencyLifecycle', useValue: shutdown },
      ...(auth ? [{ provide: authService, useValue: auth }] : []),
      { provide: paymentRuntime, useValue: { origin: env.PAYMENT_PUBLIC_API_ORIGIN, live: env.PAYMENT_LIVE_ENABLED, transport: paymentTransport } },
      { provide: backupPolicy,useValue: { enabled: env.ERP_BACKUP_ENABLED,restore: Boolean(env.ERP_BACKUP_RESTORE_DATABASE_URL) } },
      { provide: platformBillingRuntime, useValue: { secretKey: env.PLATFORM_BILLING_STRIPE_KEY,webhookSecret: env.PLATFORM_BILLING_WEBHOOK_SECRET,
        origin: env.PAYMENT_PUBLIC_API_ORIGIN,live: env.PAYMENT_LIVE_ENABLED,refundsEnabled: env.PLATFORM_BILLING_REFUNDS_ENABLED,
        transport: paymentTransport } },
    ],
  })
  class AppModule {}

  const logger = new ConsoleLogger({ json: true });
  const app = await NestFactory.create(AppModule, {
    bodyParser: false, logger, abortOnError: false,
  });
  const expressApp = app.getHttpAdapter().getInstance() as express.Express;
  expressApp.disable('x-powered-by');
  if (env.AUTH_TRUSTED_PROXY_IPS) expressApp.set('trust proxy', env.AUTH_TRUSTED_PROXY_IPS);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const started = Date.now();
    const authRoute = auth && req.method === 'POST'
      ? /^\/api\/v1\/auth\/(company|platform)\/([a-z-]+)\/?$/i.exec(req.path)
      : null;
    res.setHeader('x-request-id', requestId);
    res.on('finish', () => {
      logger.log({ requestId, method: req.method, status: res.statusCode, durationMs: Date.now() - started }, 'HTTP');
      const [, realm, action] = authRoute ?? [];
      if (realm && action && monitoredAuthActions.has(action)) {
        const event = { requestId, realm: realm.toLowerCase(), action, status: res.statusCode };
        if (res.statusCode >= 500) logger.error(event, 'Authentication');
        else if (res.statusCode >= 400) logger.warn(event, 'Authentication');
        else logger.log(event, 'Authentication');
      }
    });
    next();
  });
  const swagger = env.NODE_ENV === 'development' && env.OPENAPI_ENABLED;
  app.use(helmet(swagger ? { contentSecurityPolicy: {
    directives: { scriptSrc: ["'self'", "'unsafe-inline'"], upgradeInsecureRequests: null },
  }, strictTransportSecurity: false } : {
    strictTransportSecurity: env.NODE_ENV === 'production' ? undefined : false,
  }));
  app.use(['/api/v1/auth', '/api/v1/workspace', '/api/v1/platform', '/api/v1/commerce', '/api/v1/hr-attendance', '/api/v1/payment-webhooks', '/api/v1/platform-billing-webhook'], (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  if (env.ERP_HOSTED_AUTH_ENABLED) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const healthProbe = (req.method === 'GET' || req.method === 'HEAD') &&
        /^\/api\/v1\/health(?:\/(?:live|ready))?\/?$/i.test(req.path);
      if (healthProbe || (req.secure && req.get('x-forwarded-proto') === 'https')) next();
      else reply(res, 403);
    });
  }
  app.enableCors((request: Request, callback: CorsOptionsCallback) => {
    const origin = request.get('origin');
    const path = request.path.toLowerCase().split('/');
    const realm = path[3] === 'auth' ? path[4] : path[3] === 'workspace' ? 'company' : path[3] === 'platform' ? 'platform' : undefined;
    const allowed = realm === 'company' || realm === 'platform'
      ? !!auth && authOriginAllowed(auth, realm, origin)
      : origin !== undefined && env.CORS_ORIGINS.includes(origin);
    callback(null, { origin: allowed, credentials: true, exposedHeaders: ['x-request-id'] });
  });
  app.use(express.json({ limit: '256kb', verify(request, _response, body) {
    if (request.url?.startsWith('/api/v1/commerce/') || request.url?.startsWith('/api/v1/hr-attendance/') ||
      request.url?.startsWith('/api/v1/payment-webhooks/') || request.url?.split('?')[0] === '/api/v1/platform-billing-webhook') {
      (request as Request & { rawBody?: Buffer }).rawBody = body;
    }
  } }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    reply(res, (error as { status?: number }).status === 413 ? 413 : 400);
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new SafeErrors());
  app.useGlobalPipes(new SchemaPipe());
  app.enableShutdownHooks();
  if (swagger) {
    SwaggerModule.setup('api/v1/docs', app, () => SwaggerModule.createDocument(
      app, new DocumentBuilder().setTitle('ERP Platform API').setVersion('1').build(),
    ));
  }
  return app;
}
