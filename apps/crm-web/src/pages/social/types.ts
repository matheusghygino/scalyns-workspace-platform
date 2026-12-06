export interface SocialConfig {
  enabled: boolean;
  maxMediaBytes: number;
  mediaStorage: "local" | "s3";
  metaConfigured: boolean;
  webhookConfigured: boolean;
}

export interface SocialClient {
  accountCount: number;
  color: string | null;
  createdAt: string;
  id: string;
  name: string;
  organizationId: string | null;
  organizationName: string | null;
  status: string;
  timezone: string;
}

export interface SocialAccount {
  accountType: string | null;
  avatarUrl: string | null;
  capabilities: string[];
  clientName: string;
  connectedAt: string;
  displayName: string;
  externalAccountId: string;
  id: string;
  lastEngagementAt: string | null;
  lastError: string | null;
  lastSyncedAt: string | null;
  organizationId: string | null;
  platform: string;
  socialClientId: string;
  status: string;
  tokenExpiresAt: string | null;
  username: string | null;
}

export interface SocialPostTarget {
  account: {
    avatarUrl: string | null;
    displayName: string;
    id: string;
    platform: string;
    username: string | null;
  };
  accountId: string;
  errorCode: string | null;
  errorMessage: string | null;
  externalPostId: string | null;
  format: string;
  id: string;
  permalink: string | null;
  platform: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  status: string;
}

export interface SocialPostMedia {
  altText: string | null;
  contentType: string;
  fileName: string;
  id: string;
  position: number;
  previewUrl: string;
  role: string;
  sizeBytes: number;
}

export interface SocialPost {
  approvedAt: string | null;
  body: string | null;
  client: {
    color: string | null;
    id: string;
    name: string;
    organizationId: string | null;
    timezone: string;
  };
  createdAt: string;
  firstComment: string | null;
  id: string;
  linkUrl: string | null;
  media: SocialPostMedia[];
  publishedAt: string | null;
  rejectionReason: string | null;
  scheduledAt: string | null;
  status: string;
  targets: SocialPostTarget[];
  timezone: string;
  title: string | null;
  updatedAt: string;
  version: number;
}

export interface SocialEngagementItem {
  account: {
    avatarUrl: string | null;
    displayName: string;
    id: string;
    platform: string;
    username: string | null;
  };
  assignedToMembershipId: string | null;
  authorAvatarUrl: string | null;
  authorName: string | null;
  body: string | null;
  client: { color: string | null; id: string; name: string };
  contactId: string | null;
  externalId: string;
  externalPostId: string | null;
  id: string;
  leadId: string | null;
  permalink: string | null;
  platform: string;
  rating: number | null;
  receivedAt: string;
  repliedAt: string | null;
  status: string;
  type: string;
}

export interface SocialEngagementDetail {
  account: SocialEngagementItem["account"];
  client: { color: string | null; id: string; name: string };
  item: {
    assignedToMembershipId: string | null;
    authorAvatarUrl: string | null;
    authorName: string | null;
    body: string | null;
    contactId: string | null;
    createdAt: string;
    externalId: string;
    externalPostId: string | null;
    id: string;
    leadId: string | null;
    permalink: string | null;
    platform: string;
    rating: number | null;
    receivedAt: string;
    repliedAt: string | null;
    status: string;
    type: string;
  };
  replies: Array<{
    body: string;
    createdAt: string;
    errorCode: string | null;
    errorMessage: string | null;
    externalId: string | null;
    id: string;
    sentAt: string | null;
    status: string;
  }>;
}

export interface SocialOverview {
  accounts: SocialAccount[];
  clients: SocialClient[];
  counts: {
    approved: number;
    drafts: number;
    failed: number;
    pendingApproval: number;
    published: number;
    scheduled: number;
    total: number;
  };
  engagement: {
    counts: { open: number; reviews: number; total: number; unread: number };
    items: SocialEngagementItem[];
  };
  metaConfigured: boolean;
  upcoming: SocialPost[];
}

export interface SocialDiscovery {
  accounts: Array<{
    accountType: string | null;
    avatarUrl: string | null;
    capabilities: string[];
    displayName: string;
    externalAccountId: string;
    key: string;
    platform: string;
    username: string | null;
  }>;
  existingAccounts: SocialAccount[];
  expiresAt: string;
  externalUserId: string;
  id: string;
  label: string;
  provider: string;
}

export function platformLabel(platform: string): [string, string] {
  if (platform === "instagram_business") return ["Instagram", "Instagram"];
  if (platform === "facebook_page") return ["Facebook Page", "Página do Facebook"];
  return [platform, platform];
}

export function socialStatusLabel(status: string): [string, string] {
  const labels: Record<string, [string, string]> = {
    approved: ["Approved", "Aprovado"],
    cancelled: ["Cancelled", "Cancelado"],
    connected: ["Connected", "Conectada"],
    disconnected: ["Disconnected", "Desconectada"],
    draft: ["Draft", "Rascunho"],
    failed: ["Failed", "Falhou"],
    ignored: ["Ignored", "Ignorado"],
    needs_reauth: ["Reconnect needed", "Reconexão necessária"],
    partially_published: ["Partially published", "Publicado parcialmente"],
    paused: ["Paused", "Pausada"],
    pending: ["Pending", "Pendente"],
    pending_approval: ["Pending approval", "Aguardando aprovação"],
    publishing: ["Publishing", "Publicando"],
    published: ["Published", "Publicado"],
    read: ["Read", "Lido"],
    rejected: ["Rejected", "Rejeitado"],
    replied: ["Replied", "Respondido"],
    resolved: ["Resolved", "Resolvido"],
    scheduled: ["Scheduled", "Agendado"],
    unread: ["Unread", "Não lido"],
  };
  return labels[status] ?? [status, status];
}

export function capabilityLabel(capability: string): [string, string] {
  const labels: Record<string, [string, string]> = {
    comments_read: ["Read comments", "Ler comentários"],
    comments_reply: ["Reply to comments", "Responder comentários"],
    publish_carousel: ["Carousel", "Carrossel"],
    publish_image: ["Image", "Imagem"],
    publish_photo: ["Photo", "Foto"],
    publish_reel: ["Reel", "Reel"],
    publish_story: ["Story", "Story"],
    publish_text: ["Text", "Texto"],
    publish_video: ["Video", "Vídeo"],
    reviews_read: ["Read reviews", "Ler avaliações"],
    reviews_reply: ["Reply to reviews", "Responder avaliações"],
  };
  return labels[capability] ?? [capability, capability];
}

export function formatLabel(format: string): [string, string] {
  const labels: Record<string, [string, string]> = {
    carousel: ["Carousel", "Carrossel"],
    facebook_post: ["Facebook post", "Post no Facebook"],
    feed_image: ["Image", "Imagem"],
    feed_video: ["Video", "Vídeo"],
    reel: ["Reel", "Reel"],
    story: ["Story", "Story"],
  };
  return labels[format] ?? [format, format];
}
