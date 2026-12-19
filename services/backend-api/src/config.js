import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export function loadConfig(overrides = {}) {
  return {
    port: Number(overrides.port ?? process.env.PORT ?? 4000),
    host: overrides.host ?? process.env.HOST ?? '127.0.0.1',
    nodeEnv: overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development',
    dbPath:
      overrides.dbPath ??
      process.env.DB_PATH ??
      path.join(rootDir, 'data', 'screenguardian.sqlite'),
    tokenSecret:
      overrides.tokenSecret ??
      process.env.TOKEN_SECRET ??
      'sg-dev-secret-change-in-production-64chars-recommended-2026',
    webhookSigningSecret:
      overrides.webhookSigningSecret ??
      process.env.WEBHOOK_SIGNING_SECRET ??
      'sg-webhook-dev-secret-2026',
    allowedOrigins: (
      overrides.allowedOrigins ??
      process.env.ALLOWED_ORIGINS ??
      'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4000,http://127.0.0.1:4000'
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    schedulerIntervalSeconds: Number(
      overrides.schedulerIntervalSeconds ?? process.env.SCHEDULER_INTERVAL_SECONDS ?? 30
    ),
    staleDeviceThresholdSeconds: Number(
      overrides.staleDeviceThresholdSeconds ?? process.env.STALE_DEVICE_THRESHOLD_SECONDS ?? 180
    ),
    rateLimitMaxRequests: Number(
      overrides.rateLimitMaxRequests ?? process.env.RATE_LIMIT_MAX_REQUESTS ?? 240
    ),
    rateLimitWindowSeconds: Number(
      overrides.rateLimitWindowSeconds ?? process.env.RATE_LIMIT_WINDOW_SECONDS ?? 60
    ),
    seedDemoData:
      overrides.seedDemoData ?? String(process.env.SEED_DEMO_DATA ?? 'true').toLowerCase() !== 'false',
    enableScheduler: overrides.enableScheduler ?? true,
  };
}
