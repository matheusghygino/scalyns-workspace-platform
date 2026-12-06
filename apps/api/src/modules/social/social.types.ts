export type SocialProviderKey = "meta";

export type SocialPlatform = "instagram_business" | "facebook_page";

export type SocialPostFormat =
  | "feed_image"
  | "feed_video"
  | "carousel"
  | "reel"
  | "story"
  | "facebook_post";

export interface SocialActor {
  workspaceId: string;
  membershipId: string;
  userId: string;
}

export interface SocialAccountRecord {
  id: string;
  workspaceId: string;
  connectionId: string;
  socialClientId: string;
  platform: string;
  externalAccountId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  accountType: string | null;
  accessTokenEncrypted: string | null;
  tokenExpiresAt: Date | null;
  status: string;
  capabilities: string[];
  metadata: Record<string, unknown>;
  archivedAt: Date | null;
}

export interface SocialMediaAssetRecord {
  id: string;
  workspaceId: string;
  storageProvider: string;
  storageKey: string;
  publicUrl: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  status: string;
}

export interface SocialPostRecord {
  id: string;
  workspaceId: string;
  socialClientId: string;
  title: string | null;
  body: string | null;
  firstComment: string | null;
  linkUrl: string | null;
  status: string;
  scheduledAt: Date | null;
  timezone: string;
  version: number;
}

export interface SocialPostTargetRecord {
  id: string;
  workspaceId: string;
  postId: string;
  accountId: string;
  platform: string;
  format: string;
  status: string;
  scheduledAt: Date | null;
  externalPostId: string | null;
  permalink: string | null;
  providerMetadata: Record<string, unknown>;
}

export interface DiscoveredSocialAccount {
  platform: SocialPlatform;
  externalAccountId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  accountType: string | null;
  accessToken: string | null;
  capabilities: string[];
  metadata: Record<string, unknown>;
}

export interface PublishMedia {
  asset: SocialMediaAssetRecord;
  publicUrl: string;
  role: string;
  altText: string | null;
}

export interface PublishInput {
  account: SocialAccountRecord;
  accessToken: string;
  post: SocialPostRecord;
  target: SocialPostTargetRecord;
  media: PublishMedia[];
}

export interface PublishResult {
  externalPostId: string;
  permalink: string | null;
  metadata?: Record<string, unknown>;
}

export interface EngagementPage {
  items: Array<{
    type: "comment" | "review";
    externalId: string;
    externalParentId: string | null;
    externalPostId: string | null;
    permalink: string | null;
    authorExternalId: string | null;
    authorName: string | null;
    authorAvatarUrl: string | null;
    body: string | null;
    rating: number | null;
    receivedAt: Date;
    raw: Record<string, unknown>;
  }>;
  nextCursor: string | null;
}

export interface SocialProviderAdapter {
  key: SocialProviderKey;
  supports(platform: string, capability: string): boolean;
  exchangeCode(code: string): Promise<{
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date | null;
    scopes: string;
    externalUserId: string;
    label: string;
  }>;
  refresh?(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: Date | null }>;
  discoverAccounts(accessToken: string): Promise<DiscoveredSocialAccount[]>;
  publish(input: PublishInput): Promise<PublishResult>;
  reply(
    account: SocialAccountRecord,
    accessToken: string,
    engagementType: "comment" | "review",
    externalId: string,
    message: string,
  ): Promise<{ externalId: string | null }>;
  fetchEngagement(
    account: SocialAccountRecord,
    accessToken: string,
    input: { cursor?: string | null; postExternalIds: string[] },
  ): Promise<EngagementPage>;
}

export class SocialProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable = false,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}
