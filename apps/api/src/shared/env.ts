import { z } from "zod";
import { loadMcpOAuthConfig, type McpOAuthConfig } from "./oauth-config.js";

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
  SESSION_COOKIE_NAME: z.string().optional().transform(emptyToUndefined).pipe(z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/).optional()),
  CSRF_SECRET: z.string().min(16).optional(),
  DATABASE_URL: z.string().url().startsWith("postgresql://"),
  GOOGLE_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  GOOGLE_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  GOOGLE_CALENDAR_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  GOOGLE_CALENDAR_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  GOOGLE_CALENDAR_WEBHOOK_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  GOOGLE_CALENDAR_POLL_MINUTES: z.coerce.number().int().positive().default(5),
  CRM_PUBLIC_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  ERP_PUBLIC_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional().transform(emptyToUndefined),
  META_APP_ID: z.string().optional().transform(emptyToUndefined),
  META_APP_SECRET: z.string().optional().transform(emptyToUndefined),
  META_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  META_SOCIAL_APP_ID: z.string().optional().transform(emptyToUndefined),
  META_SOCIAL_APP_SECRET: z.string().optional().transform(emptyToUndefined),
  META_SOCIAL_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional().transform(emptyToUndefined),
  SOCIAL_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  SOCIAL_META_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  SOCIAL_MEDIA_STORAGE: z.enum(["local", "s3"]).default("local"),
  SOCIAL_MEDIA_MAX_BYTES: z.coerce.number().int().positive().default(200 * 1024 * 1024),
  SOCIAL_MEDIA_DIR: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_PUBLIC_BASE_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  SOCIAL_MEDIA_SIGNING_SECRET: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_S3_ENDPOINT: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  SOCIAL_MEDIA_S3_REGION: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_S3_BUCKET: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_S3_ACCESS_KEY_ID: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_S3_SECRET_ACCESS_KEY: z.string().optional().transform(emptyToUndefined),
  SOCIAL_MEDIA_S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  SLACK_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  SLACK_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  SLACK_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  SLACK_SIGNING_SECRET: z.string().optional().transform(emptyToUndefined),
  JOBBER_CLIENT_ID: z.string().optional().transform(emptyToUndefined),
  JOBBER_CLIENT_SECRET: z.string().optional().transform(emptyToUndefined),
  JOBBER_REDIRECT_URI: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  JOBBER_SYNC_BATCH_SIZE: z.coerce.number().int().positive().default(3),
  JOBBER_SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(15),
  INTERNAL_JOB_TOKEN: z.string().optional().transform(emptyToUndefined),
  PLATFORM_EMAIL_FROM: z.string().optional().transform(emptyToUndefined).pipe(z.string().email().optional()),
  PLATFORM_EMAIL_FROM_NAME: z.string().optional().transform(emptyToUndefined),
  PLATFORM_EMAIL_REPLY_TO: z.string().optional().transform(emptyToUndefined).pipe(z.string().email().optional()),
  PLATFORM_SMTP_HOST: z.string().optional().transform(emptyToUndefined),
  PLATFORM_SMTP_PASSWORD: z.string().optional().transform(emptyToUndefined),
  PLATFORM_SMTP_PORT: z.coerce.number().int().positive().optional(),
  PLATFORM_SMTP_SECURE: z.string().optional().transform((value) => value === undefined || value === "" ? undefined : value === "true" || value === "1"),
  PLATFORM_SMTP_USERNAME: z.string().optional().transform(emptyToUndefined),
  SCALYNS_POSTAL_DEFAULT_DOMAIN: z.string().optional().transform(emptyToUndefined),
  SCALYNS_POSTAL_SMTP_HOST: z.string().optional().transform(emptyToUndefined),
  SCALYNS_POSTAL_SMTP_PASSWORD: z.string().optional().transform(emptyToUndefined),
  POSTAL_WEBHOOK_TOKEN: z.string().optional().transform(emptyToUndefined),
  SCALYNS_POSTAL_SMTP_PORT: z.coerce.number().int().positive().optional(),
  SCALYNS_POSTAL_SMTP_SECURE: z.string().optional().transform((value) => value === undefined || value === "" ? undefined : value === "true" || value === "1"),
  SCALYNS_POSTAL_SMTP_USERNAME: z.string().optional().transform(emptyToUndefined),
  PUBLIC_APP_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  WORKSPACE_PUBLIC_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  INTEGRATION_HUB_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  INTEGRATION_RUNTIME_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  MARKETING_SEQUENCES_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  DEMO_MODE: z.string().optional().transform((value) => value === undefined || value === "" ? false : value === "true" || value === "1"),
  DEMO_SESSION_MINUTES: z.coerce.number().int().positive().default(60),
  DEMO_APP: z.enum(["crm", "erp"]).default("crm"),
  DEMO_TOKEN_MINUTES: z.coerce.number().int().positive().default(15),
  DEMO_MAX_ACTIVE: z.coerce.number().int().positive().default(20),
  DEMO_FALLBACK_URL: z.string().optional().transform(emptyToUndefined).pipe(z.string().url().optional()),
  TURNSTILE_SECRET: z.string().optional().transform(emptyToUndefined),
  MAX_JSON_BODY_BYTES: z.coerce.number().int().positive().default(1_000_000),
  EMAIL_ASSET_DIR: z.string().optional().transform(emptyToUndefined),
  PRIVATE_FILE_DIR: z.string().optional().transform(emptyToUndefined),
  PRIVATE_FILE_MAX_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),
  PRIVATE_FILE_WORKSPACE_QUOTA_BYTES: z.coerce.number().int().positive().default(1024 * 1024 * 1024),
  EMAIL_MARKETING_MAX_RECIPIENTS: z.coerce.number().int().positive().default(50),
  NODE_ENV: z.string().default("development"),
  SECRETS_ENCRYPTION_KEY: z.string().optional().transform(emptyToUndefined),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  MCP_INTROSPECTION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
  MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60 * 1000),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
  TRUSTED_ORIGINS: z.string().optional().transform((value) => value?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? []),
});

export interface ApiEnv {
  mcpOAuth?: McpOAuthConfig;
  assistantEnabled?: boolean;
  cookieDomain?: string;
  cookieSecure: boolean;
  sessionCookieName?: string;
  csrfSecret: string;
  databaseUrl: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  googleCalendarClientId?: string;
  googleCalendarClientSecret?: string;
  googleCalendarRedirectUri?: string;
  googleCalendarWebhookUrl?: string;
  googleCalendarPollMinutes: number;
  crmPublicUrl?: string;
  erpPublicUrl?: string;
  googleAdsDeveloperToken?: string;
  metaAppId?: string;
  metaAppSecret?: string;
  metaRedirectUri?: string;
  metaSocialAppId?: string;
  metaSocialAppSecret?: string;
  metaSocialRedirectUri?: string;
  metaWebhookVerifyToken?: string;
  socialEnabled: boolean;
  socialMetaEnabled: boolean;
  socialMediaStorage: "local" | "s3";
  socialMediaMaxBytes: number;
  socialMediaDir: string;
  socialMediaPublicBaseUrl?: string;
  socialMediaSigningSecret?: string;
  socialMediaS3Endpoint?: string;
  socialMediaS3Region?: string;
  socialMediaS3Bucket?: string;
  socialMediaS3AccessKeyId?: string;
  socialMediaS3SecretAccessKey?: string;
  socialMediaS3ForcePathStyle: boolean;
  slackClientId?: string;
  slackClientSecret?: string;
  slackRedirectUri?: string;
  slackSigningSecret?: string;
  jobberClientId?: string;
  jobberClientSecret?: string;
  jobberRedirectUri?: string;
  jobberSyncBatchSize: number;
  jobberSyncIntervalMinutes: number;
  internalJobToken?: string;
  platformEmailFrom?: string;
  platformEmailFromName?: string;
  platformEmailReplyTo?: string;
  platformSmtpHost?: string;
  platformSmtpPassword?: string;
  platformSmtpPort?: number;
  platformSmtpSecure?: boolean;
  platformSmtpUsername?: string;
  scalynsPostalDefaultDomain?: string;
  scalynsPostalSmtpHost?: string;
  scalynsPostalSmtpPassword?: string;
  postalWebhookToken?: string;
  scalynsPostalSmtpPort?: number;
  scalynsPostalSmtpSecure?: boolean;
  scalynsPostalSmtpUsername?: string;
  publicAppUrl?: string;
  workspacePublicUrl?: string;
  integrationHubEnabled: boolean;
  integrationRuntimeEnabled: boolean;
  marketingSequencesEnabled: boolean;
  demoMode: boolean;
  demoApp: "crm" | "erp";
  demoSessionMinutes: number;
  demoTokenMinutes: number;
  demoMaxActive: number;
  demoFallbackUrl?: string;
  turnstileSecret?: string;
  maxJsonBodyBytes: number;
  emailAssetDir: string;
  privateFileDir: string;
  privateFileMaxBytes: number;
  privateFileWorkspaceQuotaBytes: number;
  emailMarketingMaxRecipients: number;
  nodeEnv: string;
  secretsEncryptionKey?: string;
  authRateLimitMax: number;
  authRateLimitWindowMs: number;
  mcpIntrospectionRateLimitMax: number;
  mcpIntrospectionRateLimitWindowMs: number;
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
    SESSION_COOKIE_NAME: env.SESSION_COOKIE_NAME,
    CSRF_SECRET: env.CSRF_SECRET,
    DATABASE_URL: env.DATABASE_URL,
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI,
    GOOGLE_CALENDAR_CLIENT_ID: env.GOOGLE_CALENDAR_CLIENT_ID,
    GOOGLE_CALENDAR_CLIENT_SECRET: env.GOOGLE_CALENDAR_CLIENT_SECRET,
    GOOGLE_CALENDAR_REDIRECT_URI: env.GOOGLE_CALENDAR_REDIRECT_URI,
    GOOGLE_CALENDAR_WEBHOOK_URL: env.GOOGLE_CALENDAR_WEBHOOK_URL,
    GOOGLE_CALENDAR_POLL_MINUTES: env.GOOGLE_CALENDAR_POLL_MINUTES,
    CRM_PUBLIC_URL: env.CRM_PUBLIC_URL,
    ERP_PUBLIC_URL: env.ERP_PUBLIC_URL,
    GOOGLE_ADS_DEVELOPER_TOKEN: env.GOOGLE_ADS_DEVELOPER_TOKEN,
    META_APP_ID: env.META_APP_ID,
    META_APP_SECRET: env.META_APP_SECRET,
    META_REDIRECT_URI: env.META_REDIRECT_URI,
    META_SOCIAL_APP_ID: env.META_SOCIAL_APP_ID,
    META_SOCIAL_APP_SECRET: env.META_SOCIAL_APP_SECRET,
    META_SOCIAL_REDIRECT_URI: env.META_SOCIAL_REDIRECT_URI,
    META_WEBHOOK_VERIFY_TOKEN: env.META_WEBHOOK_VERIFY_TOKEN,
    SOCIAL_ENABLED: env.SOCIAL_ENABLED,
    SOCIAL_META_ENABLED: env.SOCIAL_META_ENABLED,
    SOCIAL_MEDIA_STORAGE: env.SOCIAL_MEDIA_STORAGE,
    SOCIAL_MEDIA_MAX_BYTES: env.SOCIAL_MEDIA_MAX_BYTES,
    SOCIAL_MEDIA_DIR: env.SOCIAL_MEDIA_DIR,
    SOCIAL_MEDIA_PUBLIC_BASE_URL: env.SOCIAL_MEDIA_PUBLIC_BASE_URL,
    SOCIAL_MEDIA_SIGNING_SECRET: env.SOCIAL_MEDIA_SIGNING_SECRET,
    SOCIAL_MEDIA_S3_ENDPOINT: env.SOCIAL_MEDIA_S3_ENDPOINT,
    SOCIAL_MEDIA_S3_REGION: env.SOCIAL_MEDIA_S3_REGION,
    SOCIAL_MEDIA_S3_BUCKET: env.SOCIAL_MEDIA_S3_BUCKET,
    SOCIAL_MEDIA_S3_ACCESS_KEY_ID: env.SOCIAL_MEDIA_S3_ACCESS_KEY_ID,
    SOCIAL_MEDIA_S3_SECRET_ACCESS_KEY: env.SOCIAL_MEDIA_S3_SECRET_ACCESS_KEY,
    SOCIAL_MEDIA_S3_FORCE_PATH_STYLE: env.SOCIAL_MEDIA_S3_FORCE_PATH_STYLE,
    SLACK_CLIENT_ID: env.SLACK_CLIENT_ID,
    SLACK_CLIENT_SECRET: env.SLACK_CLIENT_SECRET,
    SLACK_REDIRECT_URI: env.SLACK_REDIRECT_URI,
    SLACK_SIGNING_SECRET: env.SLACK_SIGNING_SECRET,
    JOBBER_CLIENT_ID: env.JOBBER_CLIENT_ID,
    JOBBER_CLIENT_SECRET: env.JOBBER_CLIENT_SECRET,
    JOBBER_REDIRECT_URI: env.JOBBER_REDIRECT_URI,
    JOBBER_SYNC_BATCH_SIZE: env.JOBBER_SYNC_BATCH_SIZE,
    JOBBER_SYNC_INTERVAL_MINUTES: env.JOBBER_SYNC_INTERVAL_MINUTES,
    INTERNAL_JOB_TOKEN: env.INTERNAL_JOB_TOKEN,
    PLATFORM_EMAIL_FROM: env.PLATFORM_EMAIL_FROM,
    PLATFORM_EMAIL_FROM_NAME: env.PLATFORM_EMAIL_FROM_NAME,
    PLATFORM_EMAIL_REPLY_TO: env.PLATFORM_EMAIL_REPLY_TO,
    PLATFORM_SMTP_HOST: env.PLATFORM_SMTP_HOST,
    PLATFORM_SMTP_PASSWORD: env.PLATFORM_SMTP_PASSWORD,
    PLATFORM_SMTP_PORT: env.PLATFORM_SMTP_PORT,
    PLATFORM_SMTP_SECURE: env.PLATFORM_SMTP_SECURE,
    PLATFORM_SMTP_USERNAME: env.PLATFORM_SMTP_USERNAME,
    SCALYNS_POSTAL_DEFAULT_DOMAIN: env.SCALYNS_POSTAL_DEFAULT_DOMAIN,
    SCALYNS_POSTAL_SMTP_HOST: env.SCALYNS_POSTAL_SMTP_HOST,
    SCALYNS_POSTAL_SMTP_PASSWORD: env.SCALYNS_POSTAL_SMTP_PASSWORD,
    POSTAL_WEBHOOK_TOKEN: env.POSTAL_WEBHOOK_TOKEN,
    SCALYNS_POSTAL_SMTP_PORT: env.SCALYNS_POSTAL_SMTP_PORT,
    SCALYNS_POSTAL_SMTP_SECURE: env.SCALYNS_POSTAL_SMTP_SECURE,
    SCALYNS_POSTAL_SMTP_USERNAME: env.SCALYNS_POSTAL_SMTP_USERNAME,
    PUBLIC_APP_URL: env.PUBLIC_APP_URL,
    WORKSPACE_PUBLIC_URL: env.WORKSPACE_PUBLIC_URL,
    INTEGRATION_HUB_ENABLED: env.INTEGRATION_HUB_ENABLED,
    INTEGRATION_RUNTIME_ENABLED: env.INTEGRATION_RUNTIME_ENABLED,
    MARKETING_SEQUENCES_ENABLED: env.MARKETING_SEQUENCES_ENABLED,
    DEMO_MODE: env.DEMO_MODE,
    DEMO_APP: env.DEMO_APP,
    DEMO_SESSION_MINUTES: env.DEMO_SESSION_MINUTES,
    DEMO_TOKEN_MINUTES: env.DEMO_TOKEN_MINUTES,
    DEMO_MAX_ACTIVE: env.DEMO_MAX_ACTIVE,
    DEMO_FALLBACK_URL: env.DEMO_FALLBACK_URL,
    TURNSTILE_SECRET: env.TURNSTILE_SECRET,
    MAX_JSON_BODY_BYTES: env.MAX_JSON_BODY_BYTES,
    EMAIL_ASSET_DIR: env.EMAIL_ASSET_DIR,
    PRIVATE_FILE_DIR: env.PRIVATE_FILE_DIR,
    PRIVATE_FILE_MAX_BYTES: env.PRIVATE_FILE_MAX_BYTES,
    PRIVATE_FILE_WORKSPACE_QUOTA_BYTES: env.PRIVATE_FILE_WORKSPACE_QUOTA_BYTES,
    EMAIL_MARKETING_MAX_RECIPIENTS: env.EMAIL_MARKETING_MAX_RECIPIENTS,
    NODE_ENV: env.NODE_ENV,
    SECRETS_ENCRYPTION_KEY: env.SECRETS_ENCRYPTION_KEY,
    AUTH_RATE_LIMIT_MAX: env.AUTH_RATE_LIMIT_MAX,
    AUTH_RATE_LIMIT_WINDOW_MS: env.AUTH_RATE_LIMIT_WINDOW_MS,
    MCP_INTROSPECTION_RATE_LIMIT_MAX: env.MCP_INTROSPECTION_RATE_LIMIT_MAX,
    MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS: env.MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS,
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
    mcpOAuth: loadMcpOAuthConfig(env),
    assistantEnabled: env.ASSISTANT_ENABLED === "true",
    cookieDomain: parsed.COOKIE_DOMAIN,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === "production",
    sessionCookieName: parsed.SESSION_COOKIE_NAME,
    csrfSecret: parsed.CSRF_SECRET ?? "development-csrf-secret-change-me",
    databaseUrl: parsed.DATABASE_URL,
    googleClientId: parsed.GOOGLE_CLIENT_ID,
    googleClientSecret: parsed.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: parsed.GOOGLE_REDIRECT_URI,
    googleCalendarClientId: parsed.GOOGLE_CALENDAR_CLIENT_ID ?? parsed.GOOGLE_CLIENT_ID,
    googleCalendarClientSecret: parsed.GOOGLE_CALENDAR_CLIENT_SECRET ?? parsed.GOOGLE_CLIENT_SECRET,
    googleCalendarRedirectUri: parsed.GOOGLE_CALENDAR_REDIRECT_URI ?? (parsed.CRM_PUBLIC_URL ? `${parsed.CRM_PUBLIC_URL.replace(/\/$/, "")}/api/calendar/oauth/callback` : undefined),
    googleCalendarWebhookUrl: parsed.GOOGLE_CALENDAR_WEBHOOK_URL,
    googleCalendarPollMinutes: parsed.GOOGLE_CALENDAR_POLL_MINUTES,
    crmPublicUrl: parsed.CRM_PUBLIC_URL,
    erpPublicUrl: parsed.ERP_PUBLIC_URL,
    googleAdsDeveloperToken: parsed.GOOGLE_ADS_DEVELOPER_TOKEN,
    metaAppId: parsed.META_APP_ID,
    metaAppSecret: parsed.META_APP_SECRET,
    metaRedirectUri: parsed.META_REDIRECT_URI,
    metaSocialAppId: parsed.META_SOCIAL_APP_ID ?? parsed.META_APP_ID,
    metaSocialAppSecret: parsed.META_SOCIAL_APP_SECRET ?? parsed.META_APP_SECRET,
    metaSocialRedirectUri: parsed.META_SOCIAL_REDIRECT_URI ?? (parsed.NODE_ENV === "production" && parsed.PUBLIC_APP_URL ? `${parsed.PUBLIC_APP_URL.replace(/\/$/, "")}/api/social/oauth/meta/callback` : "http://localhost:4000/social/oauth/meta/callback"),
    metaWebhookVerifyToken: parsed.META_WEBHOOK_VERIFY_TOKEN,
    socialEnabled: parsed.SOCIAL_ENABLED,
    socialMetaEnabled: parsed.SOCIAL_META_ENABLED,
    socialMediaStorage: parsed.SOCIAL_MEDIA_STORAGE,
    socialMediaMaxBytes: parsed.SOCIAL_MEDIA_MAX_BYTES,
    socialMediaDir: parsed.SOCIAL_MEDIA_DIR ?? (parsed.NODE_ENV === "production" ? "/app/uploads/social-media" : ".social-media"),
    socialMediaPublicBaseUrl: parsed.SOCIAL_MEDIA_PUBLIC_BASE_URL,
    socialMediaSigningSecret: parsed.SOCIAL_MEDIA_SIGNING_SECRET ?? parsed.SECRETS_ENCRYPTION_KEY,
    socialMediaS3Endpoint: parsed.SOCIAL_MEDIA_S3_ENDPOINT,
    socialMediaS3Region: parsed.SOCIAL_MEDIA_S3_REGION,
    socialMediaS3Bucket: parsed.SOCIAL_MEDIA_S3_BUCKET,
    socialMediaS3AccessKeyId: parsed.SOCIAL_MEDIA_S3_ACCESS_KEY_ID,
    socialMediaS3SecretAccessKey: parsed.SOCIAL_MEDIA_S3_SECRET_ACCESS_KEY,
    socialMediaS3ForcePathStyle: parsed.SOCIAL_MEDIA_S3_FORCE_PATH_STYLE,
    slackClientId: parsed.SLACK_CLIENT_ID,
    slackClientSecret: parsed.SLACK_CLIENT_SECRET,
    slackRedirectUri: parsed.SLACK_REDIRECT_URI,
    slackSigningSecret: parsed.SLACK_SIGNING_SECRET,
    jobberClientId: parsed.JOBBER_CLIENT_ID,
    jobberClientSecret: parsed.JOBBER_CLIENT_SECRET,
    jobberRedirectUri: parsed.JOBBER_REDIRECT_URI,
    jobberSyncBatchSize: parsed.JOBBER_SYNC_BATCH_SIZE,
    jobberSyncIntervalMinutes: parsed.JOBBER_SYNC_INTERVAL_MINUTES,
    internalJobToken: parsed.INTERNAL_JOB_TOKEN,
    platformEmailFrom: parsed.PLATFORM_EMAIL_FROM,
    platformEmailFromName: parsed.PLATFORM_EMAIL_FROM_NAME,
    platformEmailReplyTo: parsed.PLATFORM_EMAIL_REPLY_TO,
    platformSmtpHost: parsed.PLATFORM_SMTP_HOST,
    platformSmtpPassword: parsed.PLATFORM_SMTP_PASSWORD,
    platformSmtpPort: parsed.PLATFORM_SMTP_PORT,
    platformSmtpSecure: parsed.PLATFORM_SMTP_SECURE,
    platformSmtpUsername: parsed.PLATFORM_SMTP_USERNAME,
    scalynsPostalDefaultDomain: parsed.SCALYNS_POSTAL_DEFAULT_DOMAIN,
    scalynsPostalSmtpHost: parsed.SCALYNS_POSTAL_SMTP_HOST,
    scalynsPostalSmtpPassword: parsed.SCALYNS_POSTAL_SMTP_PASSWORD,
    postalWebhookToken: parsed.POSTAL_WEBHOOK_TOKEN,
    scalynsPostalSmtpPort: parsed.SCALYNS_POSTAL_SMTP_PORT,
    scalynsPostalSmtpSecure: parsed.SCALYNS_POSTAL_SMTP_SECURE,
    scalynsPostalSmtpUsername: parsed.SCALYNS_POSTAL_SMTP_USERNAME,
    publicAppUrl: parsed.PUBLIC_APP_URL,
    workspacePublicUrl: parsed.WORKSPACE_PUBLIC_URL,
    integrationHubEnabled: parsed.INTEGRATION_HUB_ENABLED,
    integrationRuntimeEnabled: parsed.INTEGRATION_RUNTIME_ENABLED,
    marketingSequencesEnabled: parsed.MARKETING_SEQUENCES_ENABLED,
    demoMode: parsed.DEMO_MODE,
    demoApp: parsed.DEMO_APP,
    demoSessionMinutes: parsed.DEMO_SESSION_MINUTES,
    demoTokenMinutes: parsed.DEMO_TOKEN_MINUTES,
    demoMaxActive: parsed.DEMO_MAX_ACTIVE,
    demoFallbackUrl: parsed.DEMO_FALLBACK_URL,
    turnstileSecret: parsed.TURNSTILE_SECRET,
    maxJsonBodyBytes: parsed.MAX_JSON_BODY_BYTES,
    emailAssetDir: parsed.EMAIL_ASSET_DIR ?? "/app/uploads/email-assets",
    privateFileDir: parsed.PRIVATE_FILE_DIR ?? "/app/uploads/crm-private",
    privateFileMaxBytes: parsed.PRIVATE_FILE_MAX_BYTES,
    privateFileWorkspaceQuotaBytes: parsed.PRIVATE_FILE_WORKSPACE_QUOTA_BYTES,
    emailMarketingMaxRecipients: parsed.EMAIL_MARKETING_MAX_RECIPIENTS,
    nodeEnv: parsed.NODE_ENV,
    secretsEncryptionKey: parsed.SECRETS_ENCRYPTION_KEY,
    authRateLimitMax: parsed.AUTH_RATE_LIMIT_MAX,
    authRateLimitWindowMs: parsed.AUTH_RATE_LIMIT_WINDOW_MS,
    mcpIntrospectionRateLimitMax: parsed.MCP_INTROSPECTION_RATE_LIMIT_MAX,
    mcpIntrospectionRateLimitWindowMs: parsed.MCP_INTROSPECTION_RATE_LIMIT_WINDOW_MS,
    port: parsed.API_PORT,
    sessionTtlDays: parsed.SESSION_TTL_DAYS,
    trustedOrigins: parsed.TRUSTED_ORIGINS,
  };
}
