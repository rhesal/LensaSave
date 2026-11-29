export type MediaKind = 'post' | 'reel' | 'carousel' | 'story' | 'threads';

export interface MediaVariant {
  id: string;
  label: string;
  url: string;
  width?: number;
  height?: number;
}

export interface MediaItem {
  id: string;
  index: number;
  type: 'image' | 'video';
  mediaUrl: string;
  thumbnailUrl: string;
  audioUrl?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  mimeType?: string;
  codecs?: string;
  streamType?: 'hls' | 'dash' | 'mp4' | 'unknown';
  variants?: MediaVariant[];
}

export interface ResolveAttemptLog {
  strategy:
    | 'api_v1'
    | 'embed_ssr'
    | 'embed_desktop'
    | 'graphql'
    | 'direct_html'
    | 'share_redirect'
    | 'story_api'
    | 'threads_html'
    | 'threads_graphql';
  endpoint?: string;
  status: 'matched' | 'partial_video_blocked' | 'empty' | 'error';
  httpStatus?: number;
  hasVideoUrl?: boolean;
  hasThumbnailUrl?: boolean;
  copyrightBlocked?: boolean;
  musicAttribution?: string;
  note?: string;
}

export type ReelAccessStatus = 'public' | 'private' | 'restricted';

export interface ResolveDiagnostics {
  resolvedAt: string;
  requestedUrl: string;
  canonicalUrl?: string;
  shortcode?: string;
  mediaId?: string;
  kind?: string;
  sourceStrategy: string;
  usedSessionCookie: boolean;
  copyrightBlocked: boolean;
  videoBlocked: boolean;
  embedUnavailable: boolean;
  accessStatus?: ReelAccessStatus;
  accessReason?: string;
  musicAttribution?: string;
  rawTypename?: string;
  rawProductType?: string;
  hasVideoUrl: boolean;
  hasThumbnailUrl: boolean;
  thumbnailUrl?: string;
  authorUsername?: string;
  attempts: ResolveAttemptLog[];
  rawServerMeta?: Record<string, unknown>;
}

export interface ForceStreamCandidate {
  id: string;
  label: string;
  source: string;
  directUrl: string;
  proxyUrl: string;
  mimeType?: string;
  codecs?: string;
  streamType?: 'hls' | 'dash' | 'mp4' | 'unknown';
}

export interface ForceStreamResult {
  found: boolean;
  shortcode?: string;
  canonicalUrl?: string;
  thumbnailUrl?: string;
  candidates: ForceStreamCandidate[];
  attempts: ResolveAttemptLog[];
  note: string;
}

export interface ResolvedMedia {
  id: string;
  platform?: 'instagram' | 'threads';
  sourceUrl: string;
  mediaType: MediaKind;
  shortcode?: string;
  authorUsername: string;
  authorFullName?: string;
  authorAvatarUrl?: string;
  caption: string;
  timestamp?: string;
  items: MediaItem[];
  targetSlideIndex?: number;
  diagnostics?: ResolveDiagnostics;
}

export interface HistoryEntry {
  id: string;
  sourceUrl: string;
  mediaType: MediaKind;
  authorUsername: string;
  captionPreview: string;
  thumbnailUrl: string;
  itemCount: number;
  savedAt: string;
  data: ResolvedMedia;
}

export interface ResolveApiError {
  error: string;
  code?: 'INVALID_URL' | 'AUTH_REQUIRED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'EXTRACTION_FAILED';
  diagnostics?: ResolveDiagnostics;
}
