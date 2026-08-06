import { z } from "zod";

const apiEnvSchema = z.object({
  API_PORT: z.coerce.number().int().positive().default(4000),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === "") return undefined;
      if (v === "true" || v === "1") return true;
      if (v === "false" || v === "0") return false;
      return undefined;
    }),
  COOKIE_DOMAIN: z.string().optional().transform(emptyToUndefined),
  CSRF_SECRET: z.string().min(16).optional(),
  DATABASE_URL: z.string().url().startsWith("postgresql://"),
  GOOGLE_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  GOOGLE_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional().transform(emptyToUndefined),
  META_APP_ID: z.string().optional().transform(emptyToUndefined),
  META_APP_SECRET: z.string().optional().transform(emptyToUndefined),
  META_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  SLACK_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  SLACK_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  SLACK_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  SLACK_SIGNING_SECRET: z.string().optional().transform(emptyToUndefined),
  JOBBER_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  JOBBER_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  JOBBER_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  PLATFORM_EMAIL_FROM: z.string().optional().transform(emptyToUndefined).pipe(z.string().email().optional()),
  PLATFORM_EMAIL_FROM_NAME: z.string().optional().transform(emptyToUndefined),
  PLATFORM_EMAIL_REPLY_TO: z.string().optional().transform(emptyToUndefined).pipe(z.string().email().optional()),
  PLATFORM_SMTP_HOST: z.string().optional().transform(emptyToUndefined),
  PLATFORM_SMTP_PASSWORD: z.string().optional().transform(emptyToUndefined),
  PLATFORM_SMTP_PORT: z.coerce.number().int().positive().optional(),
  PLATFORM_SMTP_SECURE: z.string().optional().transform((value) => value === undefined || value === "" ? undefined : value === "true" || value === "1"),
  PLATFORM_SMTP_USERNAME: z.string().optional().transform(emptyToUndefined),
  PUBLIC_APP_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  MAX_JSON_BODY_BYTES: z.coerce.number().int().positive().default(1_000_000),
  NODE_ENV: z.string().default("development"),
  SECRETS_ENCRYPTION_KEY: z.string().optional().transform(emptyToUndefined),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
  TRUSTED_ORIGINS: z.string().optional().transform((value) => value?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? []),
});

export interface ApiEnv {
  cookieDomain?: string;
  cookieSecure: boolean;
  csrfSecret: string;
  databaseUrl: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  googleAdsDeveloperToken?: string;
  metaAppId?: string;
  metaAppSecret?: string;
  metaRedirectUri?: string;
  slackClientId?: string;
  slackClientSecret?: string;
  slackRedirectUri?: string;
  slackSigningSecret?: string;
  jobberClientId?: string;
  jobberClientSecret?: string;
  jobberRedirectUri?: string;
  platformEmailFrom?: string;
  platformEmailFromName?: string;
  platformEmailReplyTo?: string;
  platformSmtpHost?: string;
  platformSmtpPassword?: string;
  platformSmtpPort?: number;
  platformSmtpSecure?: boolean;
  platformSmtpUsername?: string;
  publicAppUrl?: string;
  maxJsonBodyBytes: number;
  nodeEnv: string;
  secretsEncryptionKey?: string;
  authRateLimitMax: number;
  authRateLimitWindowMs: number;
  port: number;
  sessionTtlDays: number;
  trustedOrigins: string[];
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function loadApiEnv(env: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = apiEnvSchema.parse({
    API_PORT: env.API_PORT ?? env.PORT,
    COOKIE_SECURE: env.COOKIE_SECURE,
    COOKIE_DOMAIN: env.COOKIE_DOMAIN,
    CSRF_SECRET: env.CSRF_SECRET,
    DATABASE_URL: env.DATABASE_URL,
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI,
    GOOGLE_ADS_DEVELOPER_TOKEN: env.GOOGLE_ADS_DEVELOPER_TOKEN,
    META_APP_ID: env.META_APP_ID,
    META_APP_SECRET: env.META_APP_SECRET,
    META_REDIRECT_URI: env.META_REDIRECT_URI,
    SLACK_CLIENT_ID: env.SLACK_CLIENT_ID,
    SLACK_CLIENT_SECRET: env.SLACK_CLIENT_SECRET,
    SLACK_REDIRECT_URI: env.SLACK_REDIRECT_URI,
    SLACK_SIGNING_SECRET: env.SLACK_SIGNING_SECRET,
    JOBBER_CLIENT_ID: env.JOBBER_CLIENT_ID,
    JOBBER_CLIENT_SECRET: env.JOBBER_CLIENT_SECRET,
    JOBBER_REDIRECT_URI: env.JOBBER_REDIRECT_URI,
    PLATFORM_EMAIL_FROM: env.PLATFORM_EMAIL_FROM,
    PLATFORM_EMAIL_FROM_NAME: env.PLATFORM_EMAIL_FROM_NAME,
    PLATFORM_EMAIL_REPLY_TO: env.PLATFORM_EMAIL_REPLY_TO,
    PLATFORM_SMTP_HOST: env.PLATFORM_SMTP_HOST,
    PLATFORM_SMTP_PASSWORD: env.PLATFORM_SMTP_PASSWORD,
    PLATFORM_SMTP_PORT: env.PLATFORM_SMTP_PORT,
    PLATFORM_SMTP_SECURE: env.PLATFORM_SMTP_SECURE,
    PLATFORM_SMTP_USERNAME: env.PLATFORM_SMTP_USERNAME,
    PUBLIC_APP_URL: env.PUBLIC_APP_URL,
    MAX_JSON_BODY_BYTES: env.MAX_JSON_BODY_BYTES,
    NODE_ENV: env.NODE_ENV,
    SECRETS_ENCRYPTION_KEY: env.SECRETS_ENCRYPTION_KEY,
    AUTH_RATE_LIMIT_MAX: env.AUTH_RATE_LIMIT_MAX,
    AUTH_RATE_LIMIT_WINDOW_MS: env.AUTH_RATE_LIMIT_WINDOW_MS,
    SESSION_TTL_DAYS: env.SESSION_TTL_DAYS,
    TRUSTED_ORIGINS: env.TRUSTED_ORIGINS,
  });

  if (parsed.NODE_ENV === "production" && (!parsed.CSRF_SECRET || parsed.CSRF_SECRET === "development-csrf-secret-change-me")) {
    throw new Error("CSRF_SECRET must be set to a strong production secret");
  }

  if (parsed.NODE_ENV === "production" && parsed.TRUSTED_ORIGINS.length === 0) {
    throw new Error("TRUSTED_ORIGINS must be set in production");
  }

  if (parsed.NODE_ENV === "production" && !parsed.SECRETS_ENCRYPTION_KEY) {
    throw new Error("SECRETS_ENCRYPTION_KEY must be set in production");
  }

  return {
    cookieDomain: parsed.COOKIE_DOMAIN,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === "production",
    csrfSecret: parsed.CSRF_SECRET ?? "development-csrf-secret-change-me",
    databaseUrl: parsed.DATABASE_URL,
    googleClientId: parsed.GOOGLE_CLIENT_ID,
    googleClientSecret: parsed.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: parsed.GOOGLE_REDIRECT_URI,
    googleAdsDeveloperToken: parsed.GOOGLE_ADS_DEVELOPER_TOKEN,
    metaAppId: parsed.META_APP_ID,
    metaAppSecret: parsed.META_APP_SECRET,
    metaRedirectUri: parsed.META_REDIRECT_URI,
    slackClientId: parsed.SLACK_CLIENT_ID,
    slackClientSecret: parsed.SLACK_CLIENT_SECRET,
    slackRedirectUri: parsed.SLACK_REDIRECT_URI,
    slackSigningSecret: parsed.SLACK_SIGNING_SECRET,
    jobberClientId: parsed.JOBBER_CLIENT_ID,
    jobberClientSecret: parsed.JOBBER_CLIENT_SECRET,
    jobberRedirectUri: parsed.JOBBER_REDIRECT_URI,
    platformEmailFrom: parsed.PLATFORM_EMAIL_FROM,
    platformEmailFromName: parsed.PLATFORM_EMAIL_FROM_NAME,
    platformEmailReplyTo: parsed.PLATFORM_EMAIL_REPLY_TO,
    platformSmtpHost: parsed.PLATFORM_SMTP_HOST,
    platformSmtpPassword: parsed.PLATFORM_SMTP_PASSWORD,
    platformSmtpPort: parsed.PLATFORM_SMTP_PORT,
    platformSmtpSecure: parsed.PLATFORM_SMTP_SECURE,
    platformSmtpUsername: parsed.PLATFORM_SMTP_USERNAME,
    publicAppUrl: parsed.PUBLIC_APP_URL,
    maxJsonBodyBytes: parsed.MAX_JSON_BODY_BYTES,
    nodeEnv: parsed.NODE_ENV,
    secretsEncryptionKey: parsed.SECRETS_ENCRYPTION_KEY,
    authRateLimitMax: parsed.AUTH_RATE_LIMIT_MAX,
    authRateLimitWindowMs: parsed.AUTH_RATE_LIMIT_WINDOW_MS,
    port: parsed.API_PORT,
    sessionTtlDays: parsed.SESSION_TTL_DAYS,
    trustedOrigins: parsed.TRUSTED_ORIGINS,
  };
}
