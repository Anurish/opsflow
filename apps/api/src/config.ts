import { z } from 'zod';

const boolean = z.enum(['true', 'false']).default('false').transform(value => value === 'true');
const schema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url().default('redis://localhost:6379'),
  APP_ORIGIN: z.url().default('http://localhost:3000'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  COOKIE_SECURE: boolean,
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: boolean,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('OpsFlow <workspace@opsflow.local>'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  SIMULATOR_WEBHOOK_SECRET: z.string().min(32).or(z.literal('')).optional()
}).superRefine((config, ctx) => {
  if (new URL(config.APP_ORIGIN).origin !== config.APP_ORIGIN) {
    ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'Use an origin without a path or trailing slash' });
  }
  if (new URL(config.APP_ORIGIN).protocol === 'https:' && !config.COOKIE_SECURE) {
    ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Set COOKIE_SECURE=true for HTTPS' });
  }
  for (const [user, secret] of [['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], ['SMTP_USER', 'SMTP_PASSWORD']] as const) {
    if (Boolean(config[user]) !== Boolean(config[secret])) {
      ctx.addIssue({ code: 'custom', path: [user], message: 'Both credential fields must be configured' });
    }
  }
});
const result = schema.safeParse(process.env);
if (!result.success) {
  throw new Error('Invalid configuration in ' + result.error.issues.map(issue => issue.path.join('.')).join(', '));
}
export const config = result.data;
