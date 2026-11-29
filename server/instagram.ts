import net from 'node:net';
import type {
  ForceStreamCandidate,
  ForceStreamResult,
  MediaItem,
  MediaKind,
  MediaVariant,
  ReelAccessStatus,
  ResolveAttemptLog,
  ResolveDiagnostics,
  ResolvedMedia,
} from '../src/types/instagram.ts';

const IG_APP_ID = '936619743392459';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SHORTCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export class InstagramResolveError extends Error {
  status: number;
  code: 'INVALID_URL' | 'AUTH_REQUIRED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'EXTRACTION_FAILED';
  diagnostics?: ResolveDiagnostics;

  constructor(
    message: string,
    status: number,
    code: 'INVALID_URL' | 'AUTH_REQUIRED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'EXTRACTION_FAILED',
    diagnostics?: ResolveDiagnostics
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

export interface ParsedInstagramTarget {
  kind: 'post' | 'reel' | 'story' | 'highlight' | 'share' | 'threads';
  canonicalUrl: string;
  originalUrl?: string;
  shortcode?: string;
  username?: string;
  storyId?: string;
  highlightId?: string;
  shareCode?: string;
  targetSlideIndex?: number;
}

const ALLOWED_IG_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'i.instagram.com',
  'instagr.am',
  'www.instagr.am',
]);

const ALLOWED_THREADS_HOSTS = new Set([
  'threads.net',
  'www.threads.net',
  'm.threads.net',
  'threads.com',
  'www.threads.com',
  'm.threads.com',
]);

export function isAllowedMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (net.isIP(host) !== 0) return false;
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    return (
      host === 'instagram.com' ||
      host.endsWith('.instagram.com') ||
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net') ||
      host === 'threads.net' ||
      host.endsWith('.threads.net') ||
      host === 'threads.com' ||
      host.endsWith('.threads.com')
    );
  } catch {
    return false;
  }
}

export function isRealMediaAssetUrl(rawUrl: string): boolean {
  if (!isAllowedMediaUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();

    if (host === 'static.cdninstagram.com' || host.startsWith('static.')) {
      return false;
    }
    if (
      pathname.includes('/rsrc.php') ||
      pathname.startsWith('/images/') ||
      pathname.startsWith('/static/') ||
      pathname.startsWith('/accounts/') ||
      pathname.endsWith('.ico') ||
      pathname.endsWith('.svg')
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'lensasave_media';
}

export function parseInstagramUrl(rawUrl: string): ParsedInstagramTarget {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new InstagramResolveError('Masukkan tautan URL Instagram terlebih dahulu.', 400, 'INVALID_URL');
  }

  let normalizedInput = trimmed;
  if (!/^https?:\/\//i.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    throw new InstagramResolveError(
      'Format URL tidak valid. Contoh: https://www.instagram.com/reel/...',
      400,
      'INVALID_URL'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new InstagramResolveError('Hanya tautan HTTP/HTTPS Instagram yang didukung.', 400, 'INVALID_URL');
  }
  if (parsed.username || parsed.password) {
    throw new InstagramResolveError('Format URL tidak diizinkan.', 400, 'INVALID_URL');
  }

  const host = parsed.hostname.toLowerCase();
  const isIgHost = ALLOWED_IG_HOSTS.has(host);
  const isThreadsHost = ALLOWED_THREADS_HOSTS.has(host);
  if (!isIgHost && !isThreadsHost) {
    throw new InstagramResolveError(
      'Tautan harus berasal dari domain resmi instagram.com, instagr.am, threads.net, atau threads.com.',
      400,
      'INVALID_URL'
    );
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new InstagramResolveError(
      isThreadsHost
        ? 'Tautan mengarah ke beranda Threads. Tempel tautan postingan Threads spesifik (/@username/post/...).'
        : 'Tautan mengarah ke beranda Instagram. Tempel tautan Post, Reels, atau Story spesifik.',
      400,
      'INVALID_URL'
    );
  }

  // Threads post & share URLs: /@{username}/post/{shortcode}, /{username}/post/{shortcode}, /t/{shortcode}, /post/{shortcode}, /share/{code}
  if (isThreadsHost) {
    if (segments[0] === 'share' && segments[1]) {
      const shareCode = (segments[2] || segments[1]).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!shareCode) {
        throw new InstagramResolveError('Kode tautan bagikan Threads tidak valid.', 400, 'INVALID_URL');
      }
      return {
        kind: 'share',
        shareCode,
        canonicalUrl: `https://www.threads.com/share/${shareCode}`,
        originalUrl: `https://${host}${parsed.pathname}${parsed.search}`,
      };
    }

    let shortcode = '';
    let username: string | undefined;

    if (segments.length >= 3 && segments[1] === 'post' && segments[2]) {
      username = segments[0].replace(/^@/, '').replace(/[^a-zA-Z0-9._]/g, '') || undefined;
      shortcode = segments[2].replace(/[^a-zA-Z0-9_-]/g, '');
    } else if ((segments[0] === 't' || segments[0] === 'post') && segments[1]) {
      shortcode = segments[1].replace(/[^a-zA-Z0-9_-]/g, '');
    }

    if (!shortcode) {
      throw new InstagramResolveError(
        'Format tautan Threads belum dikenali. Contoh: https://www.threads.net/@username/post/KODE atau https://www.threads.com/share/KODE',
        400,
        'INVALID_URL'
      );
    }

    const canonicalUrl = username
      ? `https://www.threads.com/@${username}/post/${shortcode}`
      : `https://www.threads.com/t/${shortcode}`;

    return {
      kind: 'threads',
      username,
      shortcode,
      canonicalUrl,
      originalUrl: `https://${host}${parsed.pathname}${parsed.search}`,
    };
  }

  // /stories/highlights/{id}
  if (segments[0] === 'stories' && segments[1] === 'highlights' && segments[2]) {
    const highlightId = segments[2].replace(/[^0-9]/g, '');
    if (!highlightId) {
      throw new InstagramResolveError('ID Highlight Instagram tidak valid.', 400, 'INVALID_URL');
    }
    return {
      kind: 'highlight',
      highlightId,
      canonicalUrl: `https://www.instagram.com/stories/highlights/${highlightId}/`,
    };
  }

  // /stories/{username}/{storyId?}
  if (segments[0] === 'stories' && segments[1]) {
    const username = segments[1].replace(/[^a-zA-Z0-9._]/g, '');
    const storyId = segments[2] ? segments[2].replace(/[^0-9]/g, '') : undefined;
    if (!username) {
      throw new InstagramResolveError('Nama pengguna pada tautan Story tidak valid.', 400, 'INVALID_URL');
    }
    return {
      kind: 'story',
      username,
      storyId: storyId || undefined,
      canonicalUrl: storyId
        ? `https://www.instagram.com/stories/${username}/${storyId}/`
        : `https://www.instagram.com/stories/${username}/`,
    };
  }

  // /share/{code} or /share/{type}/{code}
  if (segments[0] === 'share' && segments[1]) {
    const shareCode = (segments[2] || segments[1]).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!shareCode) {
      throw new InstagramResolveError('Kode tautan bagikan Instagram tidak valid.', 400, 'INVALID_URL');
    }
    return {
      kind: 'share',
      shareCode,
      canonicalUrl: `https://${host}${parsed.pathname}${parsed.search}`,
      originalUrl: `https://${host}${parsed.pathname}${parsed.search}`,
    };
  }

  // /p/{shortcode}, /reel/{shortcode}, /reels/{shortcode}, /tv/{shortcode}
  // or /{username}/p/{shortcode}, /{username}/reel/{shortcode}
  let typeSegmentIndex = -1;
  if (['p', 'reel', 'reels', 'tv'].includes(segments[0])) {
    typeSegmentIndex = 0;
  } else if (segments.length >= 3 && ['p', 'reel', 'reels', 'tv'].includes(segments[1])) {
    typeSegmentIndex = 1;
  }

  if (typeSegmentIndex !== -1 && segments[typeSegmentIndex + 1]) {
    const segType = segments[typeSegmentIndex];
    const shortcode = segments[typeSegmentIndex + 1].replace(/[^a-zA-Z0-9_-]/g, '');
    if (!shortcode) {
      throw new InstagramResolveError('Kode postingan Instagram tidak ditemukan dalam tautan.', 400, 'INVALID_URL');
    }
    const rawImgIndex = parsed.searchParams.get('img_index');
    const parsedImgIndex = rawImgIndex ? Number(rawImgIndex) : NaN;
    const targetSlideIndex =
      Number.isInteger(parsedImgIndex) && parsedImgIndex >= 1 ? parsedImgIndex - 1 : undefined;
    const kind = segType === 'p' ? 'post' : 'reel';
    return {
      kind,
      shortcode,
      targetSlideIndex,
      canonicalUrl: `https://www.instagram.com/${segType === 'p' ? 'p' : 'reel'}/${shortcode}/`,
      originalUrl: parsed.toString(),
    };
  }

  throw new InstagramResolveError(
    'Format tautan belum dikenali. Gunakan tautan Post (/p/...), Reels (/reel/...), Share (/share/...), atau Story (/stories/...).',
    400,
    'INVALID_URL'
  );
}

export function shortcodeToMediaId(shortcode: string): string {
  // Instagram media shortcodes represent the first 11 chars if standard; strip suffix if any
  const clean = shortcode.slice(0, 11);
  let id = 0n;
  for (const char of clean) {
    const idx = SHORTCODE_ALPHABET.indexOf(char);
    if (idx === -1) break;
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

export function sanitizeSessionCookie(rawCookie?: string): string | undefined {
  if (!rawCookie) return undefined;
  const trimmed = rawCookie.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return undefined;

  // Allow user to paste either raw sessionid value or full "sessionid=...;" cookie
  const match = trimmed.match(/sessionid=([^;\s]+)/i);
  const value = (match ? match[1] : trimmed).replace(/[;\s]+/g, '');
  if (!value || value.length < 10) return undefined;
  return `sessionid=${value}`;
}

export async function safeFetchWithRedirectCheck(
  initialUrl: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 15000, ...fetchInit } = init;
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= 5; hop += 1) {
    if (!isAllowedMediaUrl(currentUrl)) {
      throw new InstagramResolveError('Domain tujuan tidak termasuk daftar host yang diizinkan.', 400, 'INVALID_URL');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        ...fetchInit,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return response;
        const resolved = new URL(location, currentUrl).toString();
        if (!isAllowedMediaUrl(resolved)) {
          throw new InstagramResolveError('Pengalihan URL menuju host di luar batas aman.', 400, 'INVALID_URL');
        }
        currentUrl = resolved;
        continue;
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new InstagramResolveError('Terlalu banyak pengalihan saat menghubungi server Instagram.', 502, 'EXTRACTION_FAILED');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function decodeJsonStringEscapes(input: string): string {
  return input
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\n/g, '\n');
}

function extractBalancedJsonObject(text: string, markerRegex: RegExp): Record<string, any> | null {
  const match = markerRegex.exec(text);
  if (!match) return null;
  const startSearch = match.index + match[0].length;
  const braceStart = text.indexOf('{', startSearch);
  if (braceStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = braceStart; i < text.length; i += 1) {
    const ch = text[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = text.slice(braceStart, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function extractDashAudioUrl(dashXml?: string): string | undefined {
  if (!dashXml) return undefined;
  const audioSetMatch = dashXml.match(/<AdaptationSet[^>]*contentType="audio"[\s\S]*?<\/AdaptationSet>/i)
    || dashXml.match(/<Representation[^>]*mimeType="audio\/mp4"[\s\S]*?<\/Representation>/i);
  if (!audioSetMatch) return undefined;
  const baseUrlMatch = audioSetMatch[0].match(/<BaseURL>([\s\S]*?)<\/BaseURL>/i);
  if (!baseUrlMatch?.[1]) return undefined;
  const url = decodeHtmlEntities(baseUrlMatch[1].trim());
  return isRealMediaAssetUrl(url) ? url : undefined;
}

function extractDashVideoUrls(dashXml?: string): string[] {
  if (!dashXml) return [];
  const results: string[] = [];
  const videoSetMatch =
    dashXml.match(/<AdaptationSet[^>]*contentType="video"[\s\S]*?<\/AdaptationSet>/i) ||
    dashXml.match(/<Representation[^>]*mimeType="video\/mp4"[\s\S]*?<\/Representation>/i);
  const scope = videoSetMatch?.[0] || dashXml;
  const baseMatches = scope.matchAll(/<BaseURL>([\s\S]*?)<\/BaseURL>/gi);
  for (const m of baseMatches) {
    if (!m[1]) continue;
    const url = decodeHtmlEntities(m[1].trim());
    if (isRealMediaAssetUrl(url)) {
      results.push(url);
    }
  }
  return results;
}

function pickBestCandidate(candidates?: Array<{ url?: string; width?: number; height?: number }>) {
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  const sorted = [...candidates]
    .filter((c) => c?.url && isRealMediaAssetUrl(c.url))
    .sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
  return sorted[0];
}

function buildVariantsFromCandidates(
  candidates?: Array<{ url?: string; width?: number; height?: number }>
): MediaVariant[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const sorted = [...candidates]
    .filter((c): c is { url: string; width?: number; height?: number } => Boolean(c?.url && isRealMediaAssetUrl(c.url)))
    .sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));

  const seenKeys = new Set<string>();
  const variants: MediaVariant[] = [];

  for (const cand of sorted) {
    const dimsKey = cand.width && cand.height ? `${cand.width}x${cand.height}` : cand.url;
    if (seenKeys.has(dimsKey)) continue;
    seenKeys.add(dimsKey);
    const dimsLabel = cand.width && cand.height ? `${cand.width}×${cand.height}` : `Opsi ${variants.length + 1}`;
    variants.push({
      id: `v_${variants.length}`,
      label: variants.length === 0 ? `HD (${dimsLabel})` : dimsLabel,
      url: cand.url,
      width: cand.width,
      height: cand.height,
    });
    if (variants.length >= 4) break;
  }

  return variants;
}

function buildVariantsFromDisplayResources(
  resources?: Array<{ src?: string; config_width?: number; config_height?: number }>,
  fallbackUrl?: string,
  fallbackW?: number,
  fallbackH?: number
): MediaVariant[] {
  const candidates: Array<{ url?: string; width?: number; height?: number }> = Array.isArray(resources)
    ? resources.map((r) => ({ url: r.src, width: r.config_width, height: r.config_height }))
    : [];
  if (fallbackUrl) {
    candidates.push({ url: fallbackUrl, width: fallbackW, height: fallbackH });
  }
  return buildVariantsFromCandidates(candidates);
}

function mapApiV1ItemToResolved(
  item: Record<string, any>,
  target: ParsedInstagramTarget
): ResolvedMedia | null {
  if (!item) return null;

  const username = item.user?.username || target.username || 'instagram_user';
  const fullName = item.user?.full_name || undefined;
  const avatar = item.user?.profile_pic_url && isRealMediaAssetUrl(item.user.profile_pic_url)
    ? item.user.profile_pic_url
    : undefined;
  const caption = item.caption?.text || '';
  const timestamp = item.taken_at ? new Date(Number(item.taken_at) * 1000).toISOString() : undefined;

  const items: MediaItem[] = [];

  if (Array.isArray(item.carousel_media) && item.carousel_media.length > 0) {
    item.carousel_media.forEach((slide: Record<string, any>, idx: number) => {
      const bestVideo = pickBestCandidate(slide.video_versions);
      const bestImg = pickBestCandidate(slide.image_versions2?.candidates);
      if (bestVideo?.url) {
        const streamMeta = inspectStreamMetadata(
          bestVideo.url,
          slide.video_dash_manifest,
          undefined,
          typeof slide.video_codec === 'string' ? slide.video_codec : undefined
        );
        items.push({
          id: String(slide.id || `${item.id}_${idx}`),
          index: idx,
          type: 'video',
          mediaUrl: bestVideo.url,
          thumbnailUrl: bestImg?.url || bestVideo.url,
          audioUrl: extractDashAudioUrl(slide.video_dash_manifest),
          width: bestVideo.width || slide.original_width,
          height: bestVideo.height || slide.original_height,
          durationSec: slide.video_duration ? Number(slide.video_duration) : undefined,
          mimeType: streamMeta.mimeType,
          codecs: streamMeta.codecs,
          streamType: streamMeta.streamType,
          variants: buildVariantsFromCandidates(slide.video_versions),
        });
      } else if (bestImg?.url) {
        items.push({
          id: String(slide.id || `${item.id}_${idx}`),
          index: idx,
          type: 'image',
          mediaUrl: bestImg.url,
          thumbnailUrl: bestImg.url,
          width: bestImg.width || slide.original_width,
          height: bestImg.height || slide.original_height,
          variants: buildVariantsFromCandidates(slide.image_versions2?.candidates),
        });
      }
    });
  } else {
    const bestVideo = pickBestCandidate(item.video_versions);
    const bestImg = pickBestCandidate(item.image_versions2?.candidates);
    if (bestVideo?.url) {
      const streamMeta = inspectStreamMetadata(
        bestVideo.url,
        item.video_dash_manifest,
        undefined,
        typeof item.video_codec === 'string' ? item.video_codec : undefined
      );
      items.push({
        id: String(item.id || item.pk || '0'),
        index: 0,
        type: 'video',
        mediaUrl: bestVideo.url,
        thumbnailUrl: bestImg?.url || bestVideo.url,
        audioUrl: extractDashAudioUrl(item.video_dash_manifest),
        width: bestVideo.width || item.original_width,
        height: bestVideo.height || item.original_height,
        durationSec: item.video_duration ? Number(item.video_duration) : undefined,
        mimeType: streamMeta.mimeType,
        codecs: streamMeta.codecs,
        streamType: streamMeta.streamType,
        variants: buildVariantsFromCandidates(item.video_versions),
      });
    } else if (bestImg?.url) {
      items.push({
        id: String(item.id || item.pk || '0'),
        index: 0,
        type: 'image',
        mediaUrl: bestImg.url,
        thumbnailUrl: bestImg.url,
        width: bestImg.width || item.original_width,
        height: bestImg.height || item.original_height,
        variants: buildVariantsFromCandidates(item.image_versions2?.candidates),
      });
    }
  }

  if (items.length === 0) return null;

  let mediaType: MediaKind = 'post';
  if (target.kind === 'story' || target.kind === 'highlight') {
    mediaType = 'story';
  } else if (items.length > 1) {
    mediaType = 'carousel';
  } else if (items[0].type === 'video' || target.kind === 'reel' || item.product_type === 'clips') {
    mediaType = 'reel';
  }

  return {
    id: String(item.id || item.pk || target.shortcode || Date.now()),
    sourceUrl: target.canonicalUrl,
    mediaType,
    shortcode: item.code || target.shortcode,
    authorUsername: username,
    authorFullName: fullName,
    authorAvatarUrl: avatar,
    caption,
    timestamp,
    items,
    targetSlideIndex:
      typeof target.targetSlideIndex === 'number' && target.targetSlideIndex < items.length
        ? target.targetSlideIndex
        : undefined,
  };
}

function mapShortcodeMediaToResolved(
  media: Record<string, any>,
  target: ParsedInstagramTarget
): ResolvedMedia | null {
  if (!media) return null;

  const username = media.owner?.username || 'instagram_user';
  const fullName = media.owner?.full_name || undefined;
  const avatar =
    media.owner?.profile_pic_url && isRealMediaAssetUrl(media.owner.profile_pic_url)
      ? media.owner.profile_pic_url
      : undefined;
  const caption =
    media.edge_media_to_caption?.edges?.[0]?.node?.text ||
    media.caption?.text ||
    '';
  const timestamp = media.taken_at_timestamp
    ? new Date(Number(media.taken_at_timestamp) * 1000).toISOString()
    : undefined;

  const items: MediaItem[] = [];
  const sidecarEdges = media.edge_sidecar_to_children?.edges;

  if (Array.isArray(sidecarEdges) && sidecarEdges.length > 0) {
    sidecarEdges.forEach((edge: { node?: Record<string, any> }, idx: number) => {
      const node = edge?.node;
      if (!node) return;
      const expectsVid = Boolean(node.is_video || node.__typename === 'GraphVideo');
      if (expectsVid && !node.video_url) {
        return;
      }
      const isVid = Boolean(expectsVid && node.video_url);
      const mediaUrl = isVid ? node.video_url : node.display_url;
      const thumbUrl = node.display_url || mediaUrl;
      if (mediaUrl && isRealMediaAssetUrl(mediaUrl)) {
        const w = node.dimensions?.width;
        const h = node.dimensions?.height;
        const streamMeta = isVid
          ? inspectStreamMetadata(
              mediaUrl,
              node.dash_info?.video_dash_manifest,
              undefined,
              typeof node.video_codec === 'string' ? node.video_codec : undefined
            )
          : undefined;
        items.push({
          id: String(node.id || `${media.id || 's'}_${idx}`),
          index: idx,
          type: isVid ? 'video' : 'image',
          mediaUrl,
          thumbnailUrl: isRealMediaAssetUrl(thumbUrl) ? thumbUrl : mediaUrl,
          audioUrl: extractDashAudioUrl(node.dash_info?.video_dash_manifest),
          width: w,
          height: h,
          durationSec: node.video_duration ? Number(node.video_duration) : undefined,
          mimeType: streamMeta?.mimeType,
          codecs: streamMeta?.codecs,
          streamType: streamMeta?.streamType,
          variants: isVid
            ? buildVariantsFromCandidates([{ url: mediaUrl, width: w, height: h }])
            : buildVariantsFromDisplayResources(node.display_resources, mediaUrl, w, h),
        });
      }
    });
  } else {
    const expectsVid = Boolean(
      media.is_video || media.__typename === 'GraphVideo' || media.product_type === 'clips'
    );
    if (expectsVid && !media.video_url) {
      return null;
    }
    const isVid = Boolean(expectsVid && media.video_url);
    const mediaUrl = isVid ? media.video_url : media.display_url;
    const thumbUrl = media.display_url || mediaUrl;
    if (mediaUrl && isRealMediaAssetUrl(mediaUrl)) {
      const w = media.dimensions?.width;
      const h = media.dimensions?.height;
      const streamMeta = isVid
        ? inspectStreamMetadata(
            mediaUrl,
            media.dash_info?.video_dash_manifest,
            undefined,
            typeof media.video_codec === 'string' ? media.video_codec : undefined
          )
        : undefined;
      items.push({
        id: String(media.id || target.shortcode || '0'),
        index: 0,
        type: isVid ? 'video' : 'image',
        mediaUrl,
        thumbnailUrl: isRealMediaAssetUrl(thumbUrl) ? thumbUrl : mediaUrl,
        audioUrl: extractDashAudioUrl(media.dash_info?.video_dash_manifest),
        width: w,
        height: h,
        durationSec: media.video_duration ? Number(media.video_duration) : undefined,
        mimeType: streamMeta?.mimeType,
        codecs: streamMeta?.codecs,
        streamType: streamMeta?.streamType,
        variants: isVid
          ? buildVariantsFromCandidates([{ url: mediaUrl, width: w, height: h }])
          : buildVariantsFromDisplayResources(media.display_resources, mediaUrl, w, h),
      });
    }
  }

  if (items.length === 0) return null;

  let mediaType: MediaKind = 'post';
  if (items.length > 1) mediaType = 'carousel';
  else if (items[0].type === 'video' || target.kind === 'reel' || media.product_type === 'clips') {
    mediaType = 'reel';
  }

  return {
    id: String(media.id || target.shortcode || Date.now()),
    sourceUrl: target.canonicalUrl,
    mediaType,
    shortcode: media.shortcode || target.shortcode,
    authorUsername: username,
    authorFullName: fullName,
    authorAvatarUrl: avatar,
    caption,
    timestamp,
    items,
    targetSlideIndex:
      typeof target.targetSlideIndex === 'number' && target.targetSlideIndex < items.length
        ? target.targetSlideIndex
        : undefined,
  };
}

function buildHeaders(cookie?: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
    'Sec-Fetch-Site': 'same-origin',
    ...extra,
  };
  if (cookie) {
    headers.Cookie = cookie;
  }
  return headers;
}

async function tryApiV1MediaInfo(
  target: ParsedInstagramTarget,
  cookie?: string,
  attempts?: ResolveAttemptLog[]
): Promise<{ media: ResolvedMedia; rawMeta: Record<string, unknown> } | null> {
  if (!cookie || !target.shortcode) return null;
  const mediaId = shortcodeToMediaId(target.shortcode);
  if (!mediaId || mediaId === '0') return null;

  const endpoints = [
    `https://www.instagram.com/api/v1/media/${mediaId}/info/`,
    `https://i.instagram.com/api/v1/media/${mediaId}/info/`,
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await safeFetchWithRedirectCheck(endpoint, {
        headers: buildHeaders(cookie, {
          'X-IG-App-ID': IG_APP_ID,
          Accept: '*/*',
          Referer: target.canonicalUrl,
        }),
      });

      if (!res.ok) {
        attempts?.push({
          strategy: 'api_v1',
          endpoint,
          status: 'error',
          httpStatus: res.status,
          note: `HTTP ${res.status}`,
        });
        continue;
      }

      const json = (await res.json()) as { items?: Array<Record<string, any>> };
      const first = json?.items?.[0];
      if (!first) {
        attempts?.push({
          strategy: 'api_v1',
          endpoint,
          status: 'empty',
          httpStatus: res.status,
          note: 'Response JSON tidak memiliki items[0]',
        });
        continue;
      }

      const mapped = mapApiV1ItemToResolved(first, {
        ...target,
        kind: first.product_type === 'clips' ? 'reel' : target.kind,
      });
      const hasVideoUrl = Array.isArray(first.video_versions) && first.video_versions.length > 0;
      const hasThumbnailUrl = Boolean(first.image_versions2?.candidates?.length);

      if (mapped) {
        attempts?.push({
          strategy: 'api_v1',
          endpoint,
          status: 'matched',
          httpStatus: res.status,
          hasVideoUrl,
          hasThumbnailUrl,
          note: `media_type=${first.media_type}, product_type=${first.product_type || 'none'}`,
        });
        return {
          media: mapped,
          rawMeta: {
            source: 'api_v1',
            media_id: String(first.id || first.pk || mediaId),
            media_type: first.media_type,
            product_type: first.product_type,
            video_versions_count: Array.isArray(first.video_versions) ? first.video_versions.length : 0,
            image_versions_count: Array.isArray(first.image_versions2?.candidates)
              ? first.image_versions2.candidates.length
              : 0,
            has_dash_manifest: Boolean(first.video_dash_manifest),
            video_duration: first.video_duration,
            original_width: first.original_width,
            original_height: first.original_height,
          },
        };
      }
    } catch (err) {
      attempts?.push({
        strategy: 'api_v1',
        endpoint,
        status: 'error',
        note: err instanceof Error ? err.message : 'Request gagal',
      });
    }
  }

  return null;
}

const EMBED_SSR_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

function isEmbedUnavailableHtml(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes('the link to this photo or video may be broken') ||
    lower.includes('post may have been removed') ||
    lower.includes("sorry, this page isn't available") ||
    lower.includes('embeds are disabled')
  );
}

function isPrivateAccountHtml(html: string, finalUrl?: string): boolean {
  const lower = html.toLowerCase();
  if (finalUrl && /\/accounts\/login/i.test(finalUrl)) {
    return true;
  }
  return (
    lower.includes('this account is private') ||
    lower.includes('user is private') ||
    lower.includes('akun ini bersifat privat') ||
    lower.includes('"is_private":true')
  );
}

function isRestrictedGatingHtml(html: string): string | undefined {
  const lower = html.toLowerCase();
  if (lower.includes('you must be 18') || lower.includes('age-restricted') || lower.includes('gating_type')) {
    return 'Konten Reels dibatasi usia oleh Instagram';
  }
  if (lower.includes('not available in your country') || lower.includes('geoblock')) {
    return 'Konten Reels dibatasi wilayah oleh Instagram';
  }
  if (lower.includes('"copyright_blocked":true')) {
    return 'Konten Reels menggunakan audio berhak cipta';
  }
  return undefined;
}

interface EmbedBlockMeta {
  videoBlocked: boolean;
  copyrightBlocked: boolean;
  geoblocked?: boolean;
  privateBlocked?: boolean;
  loginWallDetected?: boolean;
  gatingReason?: string;
  musicInfo?: string;
  authorUsername?: string;
  rawTypename?: string;
  rawProductType?: string;
  hasVideoUrl?: boolean;
  hasThumbnailUrl?: boolean;
  thumbnailUrl?: string;
  rawMeta?: Record<string, unknown>;
}

interface ParsedEmbedOutcome {
  media: ResolvedMedia | null;
  fromStructuredJson: boolean;
  blockMeta: EmbedBlockMeta;
}

function inspectStreamMetadata(
  videoUrl?: string,
  dashManifest?: string,
  explicitMime?: string,
  explicitCodec?: string
): {
  streamType: 'hls' | 'dash' | 'mp4' | 'unknown';
  mimeType?: string;
  codecs?: string;
} {
  const normalizedUrl = (videoUrl || '').toLowerCase();
  const normalizedMime = (explicitMime || '').toLowerCase();
  const codecSet = new Set<string>();

  if (explicitCodec) {
    codecSet.add(explicitCodec.trim());
  }

  let dashMime: string | undefined;
  if (typeof dashManifest === 'string' && dashManifest.length > 0) {
    const repMatches = dashManifest.matchAll(/<Representation\b([^>]+)>/gi);
    for (const m of repMatches) {
      const attrs = m[1] || '';
      const ctMatch = attrs.match(/mimeType=["']([^"']+)["']/i);
      const codecMatch = attrs.match(/codecs=["']([^"']+)["']/i);
      if (!dashMime && ctMatch?.[1]) {
        dashMime = ctMatch[1];
      }
      if (codecMatch?.[1]) {
        codecSet.add(codecMatch[1]);
      }
    }
  }

  let streamType: 'hls' | 'dash' | 'mp4' | 'unknown' = 'unknown';
  if (
    /\.m3u8(\?|$|#)/i.test(normalizedUrl) ||
    normalizedMime.includes('mpegurl') ||
    normalizedUrl.includes('playlist.m3u8')
  ) {
    streamType = 'hls';
  } else if (/\.mpd(\?|$|#)/i.test(normalizedUrl) || normalizedMime.includes('dash+xml')) {
    streamType = 'dash';
  } else if (/\.mp4(\?|$|#)/i.test(normalizedUrl) || normalizedMime.includes('video/mp4')) {
    streamType = 'mp4';
  } else if (typeof dashManifest === 'string' && dashManifest.includes('<MPD')) {
    streamType = 'dash';
  }

  const mimeType =
    explicitMime ||
    (streamType === 'hls'
      ? 'application/vnd.apple.mpegurl'
      : streamType === 'dash'
        ? dashMime || 'application/dash+xml'
        : streamType === 'mp4'
          ? 'video/mp4'
          : dashMime);

  const codecs = codecSet.size > 0 ? Array.from(codecSet).join(', ') : undefined;
  return { streamType, mimeType, codecs };
}

function summarizeShortcodeMediaRawMeta(
  media: Record<string, any> | null,
  context?: Record<string, any> | null
): Record<string, unknown> {
  const dashManifest =
    typeof media?.dash_info?.video_dash_manifest === 'string'
      ? media.dash_info.video_dash_manifest
      : typeof media?.video_dash_manifest === 'string'
        ? media.video_dash_manifest
        : undefined;
  const streamMeta = inspectStreamMetadata(
    typeof media?.video_url === 'string' ? media.video_url : undefined,
    dashManifest,
    undefined,
    typeof media?.video_codec === 'string' ? media.video_codec : undefined
  );

  return {
    source: 'embed_context_json',
    context: context || null,
    __typename: media?.__typename ?? null,
    id: media?.id ?? null,
    shortcode: media?.shortcode ?? null,
    product_type: media?.product_type ?? null,
    is_video: media?.is_video ?? null,
    has_video_url: Boolean(media?.video_url),
    has_display_url: Boolean(media?.display_url),
    has_dash_manifest: Boolean(dashManifest),
    stream_format: streamMeta.streamType,
    mime_type: streamMeta.mimeType ?? null,
    codecs: streamMeta.codecs ?? null,
    video_duration: media?.video_duration ?? null,
    video_view_count: media?.video_view_count ?? null,
    dimensions: media?.dimensions ?? null,
    owner_username: media?.owner?.username ?? null,
    clips_music_attribution_info: media?.clips_music_attribution_info ?? null,
    sidecar_children_count: Array.isArray(media?.edge_sidecar_to_children?.edges)
      ? media.edge_sidecar_to_children.edges.length
      : 0,
    shortcode_media_keys: media ? Object.keys(media) : [],
  };
}

function inspectShortcodeMediaBlockMeta(
  media: Record<string, any> | null,
  context?: Record<string, any> | null
): EmbedBlockMeta {
  const copyrightBlocked = Boolean(context?.copyright_blocked);
  const musicArtist = media?.clips_music_attribution_info?.artist_name;
  const musicSong = media?.clips_music_attribution_info?.song_name;
  const musicInfo =
    musicArtist && musicSong
      ? `${musicArtist} – ${musicSong}`
      : musicSong || musicArtist || undefined;
  const expectsVideo = Boolean(
    media?.is_video ||
      media?.__typename === 'GraphVideo' ||
      media?.product_type === 'clips' ||
      context?.type === 'GraphVideo'
  );
  const hasVideoUrl = Boolean(media?.video_url);
  const rawThumb =
    (typeof media?.display_url === 'string' && media.display_url) ||
    (typeof media?.thumbnail_src === 'string' && media.thumbnail_src) ||
    undefined;
  const thumbnailUrl = rawThumb && isRealMediaAssetUrl(rawThumb) ? rawThumb : undefined;
  const hasThumbnailUrl = Boolean(thumbnailUrl || media?.display_url || media?.thumbnail_src);
  const videoBlocked = copyrightBlocked || (expectsVideo && !hasVideoUrl);
  return {
    videoBlocked,
    copyrightBlocked,
    musicInfo,
    authorUsername: media?.owner?.username || undefined,
    rawTypename: media?.__typename || context?.type || undefined,
    rawProductType: media?.product_type || undefined,
    hasVideoUrl,
    hasThumbnailUrl,
    thumbnailUrl,
    rawMeta: summarizeShortcodeMediaRawMeta(media, context),
  };
}

function extractContextJsonPayload(html: string): {
  shortcodeMedia: Record<string, any> | null;
  context: Record<string, any> | null;
} {
  const ctxMatch = html.match(/"contextJSON"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!ctxMatch?.[1]) return { shortcodeMedia: null, context: null };
  try {
    const unescaped = JSON.parse(`"${ctxMatch[1]}"`) as string;
    const parsed = JSON.parse(unescaped) as Record<string, any>;
    const shortcodeMedia =
      parsed?.gql_data?.shortcode_media ||
      parsed?.shortcode_media ||
      null;
    const context = parsed?.context && typeof parsed.context === 'object' ? parsed.context : null;
    return {
      shortcodeMedia: shortcodeMedia && typeof shortcodeMedia === 'object' ? shortcodeMedia : null,
      context,
    };
  } catch {
    return { shortcodeMedia: null, context: null };
  }
}

function parseEmbedHtmlToResolved(
  html: string,
  target: ParsedInstagramTarget
): ParsedEmbedOutcome | null {
  const { shortcodeMedia: contextMedia, context } = extractContextJsonPayload(html);
  if (contextMedia || context) {
    const blockMeta = inspectShortcodeMediaBlockMeta(contextMedia, context);
    const mapped = contextMedia ? mapShortcodeMediaToResolved(contextMedia, target) : null;
    if (mapped) {
      return { media: mapped, fromStructuredJson: true, blockMeta };
    }
    if (blockMeta.videoBlocked) {
      return { media: null, fromStructuredJson: false, blockMeta };
    }
  }

  // Check for unescaped JSON payloads inside embed script tags
  const xdtItems = extractBalancedJsonObject(html, /"xdt_api__v1__media__shortcode__web_info"\s*:/);
  if (Array.isArray(xdtItems?.items) && xdtItems.items[0]) {
    const first = xdtItems.items[0];
    const mapped = mapApiV1ItemToResolved(first, target);
    if (mapped) {
      return {
        media: mapped,
        fromStructuredJson: true,
        blockMeta: {
          videoBlocked: false,
          copyrightBlocked: false,
          rawProductType: first.product_type,
          hasVideoUrl: Boolean(first.video_versions?.length),
          hasThumbnailUrl: Boolean(first.image_versions2?.candidates?.length),
          rawMeta: {
            source: 'embed_xdt_web_info',
            product_type: first.product_type,
            media_type: first.media_type,
            video_versions_count: Array.isArray(first.video_versions) ? first.video_versions.length : 0,
            image_versions_count: Array.isArray(first.image_versions2?.candidates)
              ? first.image_versions2.candidates.length
              : 0,
          },
        },
      };
    }
  }

  const additionalData = extractBalancedJsonObject(
    html,
    /window\.__additionalDataLoaded\s*\(\s*['"]extra['"]\s*,/
  );
  if (additionalData?.shortcode_media) {
    const blockMeta = inspectShortcodeMediaBlockMeta(additionalData.shortcode_media, null);
    const mapped = mapShortcodeMediaToResolved(additionalData.shortcode_media, target);
    if (mapped) return { media: mapped, fromStructuredJson: true, blockMeta };
    if (blockMeta.videoBlocked) return { media: null, fromStructuredJson: false, blockMeta };
  }

  const gqlData = extractBalancedJsonObject(html, /"gql_data"\s*:/);
  if (gqlData?.shortcode_media) {
    const blockMeta = inspectShortcodeMediaBlockMeta(gqlData.shortcode_media, null);
    const mapped = mapShortcodeMediaToResolved(gqlData.shortcode_media, target);
    if (mapped) return { media: mapped, fromStructuredJson: true, blockMeta };
    if (blockMeta.videoBlocked) return { media: null, fromStructuredJson: false, blockMeta };
  }

  const directShortcodeMedia = extractBalancedJsonObject(html, /"shortcode_media"\s*:/);
  if (directShortcodeMedia) {
    const blockMeta = inspectShortcodeMediaBlockMeta(directShortcodeMedia, null);
    const mapped = mapShortcodeMediaToResolved(directShortcodeMedia, target);
    if (mapped) return { media: mapped, fromStructuredJson: true, blockMeta };
    if (blockMeta.videoBlocked) return { media: null, fromStructuredJson: false, blockMeta };
  }

  // Fallback: Parse embedded DOM tags from embed/captioned HTML
  const videoMatch = html.match(/<video[^>]+src="([^"]+)"/i)
    || html.match(/"video_url"\s*:\s*"([^"]+)"/i);
  const imgMatch = html.match(/<img[^>]+class="[^"]*EmbeddedMediaImage[^"]*"[^>]+src="([^"]+)"/i)
    || html.match(/"display_url"\s*:\s*"([^"]+)"/i);

  const rawVideoUrl = videoMatch?.[1] ? decodeJsonStringEscapes(decodeHtmlEntities(videoMatch[1])) : undefined;
  const rawImgUrl = imgMatch?.[1] ? decodeJsonStringEscapes(decodeHtmlEntities(imgMatch[1])) : undefined;

  const validVideoUrl = rawVideoUrl && isRealMediaAssetUrl(rawVideoUrl) ? rawVideoUrl : undefined;
  const validImgUrl = rawImgUrl && isRealMediaAssetUrl(rawImgUrl) ? rawImgUrl : undefined;

  const isHtmlVideoPost =
    target.kind === 'reel' ||
    html.includes('"GraphVideo"') ||
    html.includes('"is_video":true') ||
    html.includes('"product_type":"clips"');

  const usernameMatch = html.match(/class="[^"]*UsernameText[^"]*"[^>]*>([^<]+)</i);

  if (isHtmlVideoPost && !validVideoUrl) {
    return {
      media: null,
      fromStructuredJson: false,
      blockMeta: {
        videoBlocked: true,
        copyrightBlocked: html.includes('"copyright_blocked":true'),
        authorUsername: usernameMatch?.[1]?.trim() || undefined,
        hasVideoUrl: false,
        hasThumbnailUrl: Boolean(validImgUrl),
        thumbnailUrl: validImgUrl,
        rawMeta: {
          source: 'embed_dom_fallback',
          is_html_video_post: true,
          has_video_url: false,
          has_thumbnail_url: Boolean(validImgUrl),
          copyright_blocked: html.includes('"copyright_blocked":true'),
        },
      },
    };
  }

  if (!validVideoUrl && !validImgUrl) return null;

  const captionMatch = html.match(/<div class="Caption"[\s\S]*?<a class="CaptionUsername"[\s\S]*?<\/a>([\s\S]*?)<div class="CaptionComments"/i);

  const captionText = captionMatch?.[1]
    ? decodeHtmlEntities(captionMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim())
    : '';

  const mediaUrl = validVideoUrl || validImgUrl!;
  const thumbUrl = validImgUrl || mediaUrl;

  return {
    fromStructuredJson: false,
    blockMeta: {
      videoBlocked: false,
      copyrightBlocked: false,
      hasVideoUrl: Boolean(validVideoUrl),
      hasThumbnailUrl: Boolean(validImgUrl),
      rawMeta: {
        source: 'embed_dom_fallback',
        has_video_url: Boolean(validVideoUrl),
        has_thumbnail_url: Boolean(validImgUrl),
      },
    },
    media: {
      id: target.shortcode || 'post',
      sourceUrl: target.canonicalUrl,
      mediaType: validVideoUrl ? (target.kind === 'reel' ? 'reel' : 'post') : 'post',
      shortcode: target.shortcode,
      authorUsername: usernameMatch?.[1]?.trim() || 'instagram_user',
      caption: captionText,
      items: [
        {
          id: `${target.shortcode || 'post'}_0`,
          index: 0,
          type: validVideoUrl ? 'video' : 'image',
          mediaUrl,
          thumbnailUrl: thumbUrl,
        },
      ],
    },
  };
}

async function tryEmbedExtraction(
  target: ParsedInstagramTarget,
  cookie?: string,
  attempts?: ResolveAttemptLog[]
): Promise<{
  result: { media: ResolvedMedia; fromStructuredJson: boolean } | null;
  unavailable: boolean;
  blockMeta: EmbedBlockMeta;
}> {
  const emptyBlockMeta: EmbedBlockMeta = { videoBlocked: false, copyrightBlocked: false };
  if (!target.shortcode) return { result: null, unavailable: false, blockMeta: emptyBlockMeta };

  const embedUrls =
    target.kind === 'reel'
      ? [
          `https://www.instagram.com/reel/${target.shortcode}/embed/captioned/`,
          `https://www.instagram.com/p/${target.shortcode}/embed/captioned/`,
          `https://www.instagram.com/reel/${target.shortcode}/embed/`,
        ]
      : [
          `https://www.instagram.com/p/${target.shortcode}/embed/captioned/`,
          `https://www.instagram.com/p/${target.shortcode}/embed/`,
        ];

  const ssrHeaders: Record<string, string> = {
    'User-Agent': EMBED_SSR_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
  };
  if (cookie) {
    ssrHeaders.Cookie = cookie;
  }

  let fallbackResult: { media: ResolvedMedia; fromStructuredJson: boolean } | null = null;
  let unavailable = false;
  let blockMeta: EmbedBlockMeta = emptyBlockMeta;

  const mergeBlockMeta = (next?: EmbedBlockMeta) => {
    if (!next) return;
    blockMeta = {
      videoBlocked: blockMeta.videoBlocked || next.videoBlocked,
      copyrightBlocked: blockMeta.copyrightBlocked || next.copyrightBlocked,
      geoblocked: blockMeta.geoblocked || next.geoblocked,
      privateBlocked: blockMeta.privateBlocked || next.privateBlocked,
      loginWallDetected: blockMeta.loginWallDetected || next.loginWallDetected,
      gatingReason: blockMeta.gatingReason || next.gatingReason,
      musicInfo: blockMeta.musicInfo || next.musicInfo,
      authorUsername: blockMeta.authorUsername || next.authorUsername,
      rawTypename: blockMeta.rawTypename || next.rawTypename,
      rawProductType: blockMeta.rawProductType || next.rawProductType,
      hasVideoUrl: blockMeta.hasVideoUrl || next.hasVideoUrl,
      hasThumbnailUrl: blockMeta.hasThumbnailUrl || next.hasThumbnailUrl,
      thumbnailUrl: blockMeta.thumbnailUrl || next.thumbnailUrl,
      rawMeta: next.rawMeta || blockMeta.rawMeta,
    };
  };

  // 1. Request SSR embed HTML across prioritized Reel/Post embed URLs
  for (const embedUrl of embedUrls) {
    const ssrRes = await safeFetchWithRedirectCheck(embedUrl, { headers: ssrHeaders }).catch(() => null);
    if (!ssrRes?.ok) {
      attempts?.push({
        strategy: 'embed_ssr',
        endpoint: embedUrl,
        status: 'error',
        httpStatus: ssrRes?.status,
        note: ssrRes ? `HTTP ${ssrRes.status}` : 'Koneksi gagal',
      });
      continue;
    }

    const ssrHtml = await ssrRes.text();
    const isUnavailable = isEmbedUnavailableHtml(ssrHtml);
    if (isUnavailable) {
      unavailable = true;
    }
    if (isPrivateAccountHtml(ssrHtml, ssrRes.url)) {
      blockMeta.privateBlocked = true;
      blockMeta.loginWallDetected = true;
    }
    const ssrRestrictedReason = isRestrictedGatingHtml(ssrHtml);
    if (ssrRestrictedReason && !blockMeta.gatingReason) {
      blockMeta.geoblocked = true;
      blockMeta.gatingReason = ssrRestrictedReason;
    }

    const parsedSsr = parseEmbedHtmlToResolved(ssrHtml, target);
    mergeBlockMeta(parsedSsr?.blockMeta);
    if (parsedSsr?.media && parsedSsr.fromStructuredJson) {
      attempts?.push({
        strategy: 'embed_ssr',
        endpoint: embedUrl,
        status: 'matched',
        httpStatus: ssrRes.status,
        hasVideoUrl: parsedSsr.blockMeta.hasVideoUrl,
        hasThumbnailUrl: parsedSsr.blockMeta.hasThumbnailUrl,
        copyrightBlocked: parsedSsr.blockMeta.copyrightBlocked,
        musicAttribution: parsedSsr.blockMeta.musicInfo,
        note: `Berhasil (${parsedSsr.blockMeta.rawTypename || parsedSsr.media.mediaType})`,
      });
      return {
        result: { media: parsedSsr.media, fromStructuredJson: true },
        unavailable: false,
        blockMeta: parsedSsr.blockMeta,
      };
    }

    attempts?.push({
      strategy: 'embed_ssr',
      endpoint: embedUrl,
      status: parsedSsr?.blockMeta.videoBlocked ? 'partial_video_blocked' : 'empty',
      httpStatus: ssrRes.status,
      hasVideoUrl: parsedSsr?.blockMeta.hasVideoUrl ?? false,
      hasThumbnailUrl: parsedSsr?.blockMeta.hasThumbnailUrl ?? false,
      copyrightBlocked: parsedSsr?.blockMeta.copyrightBlocked ?? false,
      musicAttribution: parsedSsr?.blockMeta.musicInfo,
      note: isUnavailable
        ? 'Halaman embed menandai postingan tidak tersedia / dihapus / privat'
        : parsedSsr?.blockMeta.videoBlocked
          ? parsedSsr.blockMeta.copyrightBlocked
            ? 'Aliran video diblokir hak cipta audio (hanya thumbnail)'
            : 'Tipe video terdeteksi tetapi video_url kosong (hanya thumbnail)'
          : 'Tidak ada data media valid pada HTML SSR embed',
    });

    if (!fallbackResult && parsedSsr?.media) {
      fallbackResult = { media: parsedSsr.media, fromStructuredJson: parsedSsr.fromStructuredJson };
    }
    if (parsedSsr?.blockMeta.videoBlocked) {
      break;
    }
  }

  // 2. Fallback to standard desktop embed request if SSR probes didn't yield structured JSON
  const desktopRes = await safeFetchWithRedirectCheck(embedUrls[0], {
    headers: buildHeaders(cookie, {
      Referer: 'https://www.instagram.com/',
    }),
  }).catch(() => null);

  if (desktopRes?.ok) {
    const desktopHtml = await desktopRes.text();
    const isUnavailable = isEmbedUnavailableHtml(desktopHtml);
    if (isUnavailable) {
      unavailable = true;
    }
    if (isPrivateAccountHtml(desktopHtml, desktopRes.url)) {
      blockMeta.privateBlocked = true;
      blockMeta.loginWallDetected = true;
    }
    const desktopRestrictedReason = isRestrictedGatingHtml(desktopHtml);
    if (desktopRestrictedReason && !blockMeta.gatingReason) {
      blockMeta.geoblocked = true;
      blockMeta.gatingReason = desktopRestrictedReason;
    }
    const parsedDesktop = parseEmbedHtmlToResolved(desktopHtml, target);
    mergeBlockMeta(parsedDesktop?.blockMeta);
    if (parsedDesktop?.media && parsedDesktop.fromStructuredJson) {
      attempts?.push({
        strategy: 'embed_desktop',
        endpoint: embedUrls[0],
        status: 'matched',
        httpStatus: desktopRes.status,
        hasVideoUrl: parsedDesktop.blockMeta.hasVideoUrl,
        hasThumbnailUrl: parsedDesktop.blockMeta.hasThumbnailUrl,
        copyrightBlocked: parsedDesktop.blockMeta.copyrightBlocked,
        musicAttribution: parsedDesktop.blockMeta.musicInfo,
        note: 'Berhasil melalui desktop embed',
      });
      return {
        result: { media: parsedDesktop.media, fromStructuredJson: true },
        unavailable: false,
        blockMeta: parsedDesktop.blockMeta,
      };
    }

    attempts?.push({
      strategy: 'embed_desktop',
      endpoint: embedUrls[0],
      status: parsedDesktop?.blockMeta.videoBlocked ? 'partial_video_blocked' : 'empty',
      httpStatus: desktopRes.status,
      hasVideoUrl: parsedDesktop?.blockMeta.hasVideoUrl ?? false,
      hasThumbnailUrl: parsedDesktop?.blockMeta.hasThumbnailUrl ?? false,
      copyrightBlocked: parsedDesktop?.blockMeta.copyrightBlocked ?? false,
      note: isUnavailable
        ? 'Desktop embed menandai konten tidak tersedia'
        : 'Desktop embed hanya memuat shell login / tanpa video_url',
    });

    if (!fallbackResult && parsedDesktop?.media) {
      fallbackResult = { media: parsedDesktop.media, fromStructuredJson: parsedDesktop.fromStructuredJson };
    }
  }

  return { result: fallbackResult, unavailable, blockMeta };
}

async function tryPublicGraphQL(
  target: ParsedInstagramTarget,
  cookie?: string,
  attempts?: ResolveAttemptLog[]
): Promise<{ media: ResolvedMedia; rawMeta: Record<string, unknown> } | null> {
  if (!target.shortcode) return null;
  const docIds = ['8845758582119845', '10015901848480474', '9496392173716084'];
  const endpoints = [
    'https://www.instagram.com/api/graphql',
    'https://www.instagram.com/graphql/query',
  ];

  for (const endpoint of endpoints) {
    for (const docId of docIds) {
      try {
        const body = new URLSearchParams({
          lsd: 'AVqbxe3J_YA',
          variables: JSON.stringify({ shortcode: target.shortcode }),
          doc_id: docId,
        });

        const res = await safeFetchWithRedirectCheck(endpoint, {
          method: 'POST',
          headers: buildHeaders(cookie, {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-IG-App-ID': IG_APP_ID,
            'X-FB-LSD': 'AVqbxe3J_YA',
            'X-FB-Friendly-Name': 'PolarisPostActionLoadPostQueryQuery',
            Referer: target.canonicalUrl,
            Accept: '*/*',
          }),
          body: body.toString(),
        });

        if (!res.ok) {
          attempts?.push({
            strategy: 'graphql',
            endpoint: `${endpoint} (doc_id=${docId})`,
            status: 'error',
            httpStatus: res.status,
            note: `HTTP ${res.status}`,
          });
          continue;
        }
        const contentType = res.headers.get('content-type') || '';
        const rawBody = await res.text();
        const cleanedBody = rawBody.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
        let json: {
          data?: {
            xdt_shortcode_media?: Record<string, any>;
            shortcode_media?: Record<string, any>;
            xdt_api__v1__media__shortcode__web_info?: { items?: Array<Record<string, any>> };
          };
          errors?: Array<{ message?: string; code?: number }>;
        } | null = null;

        if (cleanedBody.startsWith('{')) {
          try {
            json = JSON.parse(cleanedBody);
          } catch {
            json = null;
          }
        }

        if (!json) {
          attempts?.push({
            strategy: 'graphql',
            endpoint: `${endpoint} (doc_id=${docId})`,
            status: 'empty',
            httpStatus: res.status,
            note: `Respons non-JSON (${contentType || 'unknown'})`,
          });
          continue;
        }

        const xdtItem = json?.data?.xdt_api__v1__media__shortcode__web_info?.items?.[0];
        if (xdtItem) {
          const mapped = mapApiV1ItemToResolved(xdtItem, target);
          if (mapped) {
            attempts?.push({
              strategy: 'graphql',
              endpoint: `${endpoint} (doc_id=${docId})`,
              status: 'matched',
              httpStatus: res.status,
              hasVideoUrl: Boolean(xdtItem.video_versions?.length),
              hasThumbnailUrl: Boolean(xdtItem.image_versions2?.candidates?.length),
              note: 'Berhasil via xdt_api__v1__media__shortcode__web_info',
            });
            return {
              media: mapped,
              rawMeta: {
                source: 'graphql_xdt_web_info',
                doc_id: docId,
                product_type: xdtItem.product_type,
                media_type: xdtItem.media_type,
                video_versions_count: Array.isArray(xdtItem.video_versions) ? xdtItem.video_versions.length : 0,
              },
            };
          }
        }

        const media = json?.data?.xdt_shortcode_media || json?.data?.shortcode_media;
        if (media) {
          const mapped = mapShortcodeMediaToResolved(media, target);
          if (mapped) {
            attempts?.push({
              strategy: 'graphql',
              endpoint: `${endpoint} (doc_id=${docId})`,
              status: 'matched',
              httpStatus: res.status,
              hasVideoUrl: Boolean(media.video_url),
              hasThumbnailUrl: Boolean(media.display_url),
              note: `Berhasil (${media.__typename || 'shortcode_media'})`,
            });
            return {
              media: mapped,
              rawMeta: summarizeShortcodeMediaRawMeta(media, { graphql_doc_id: docId }),
            };
          }
        }

        const firstErr = json?.errors?.[0];
        attempts?.push({
          strategy: 'graphql',
          endpoint: `${endpoint} (doc_id=${docId})`,
          status: firstErr ? 'error' : 'empty',
          httpStatus: res.status,
          note: firstErr ? `${firstErr.message || 'GraphQL error'} (code ${firstErr.code ?? 'n/a'})` : 'Payload kosong',
        });
        if (firstErr?.code === 1675004) {
          break;
        }
      } catch (err) {
        attempts?.push({
          strategy: 'graphql',
          endpoint: `${endpoint} (doc_id=${docId})`,
          status: 'error',
          note: err instanceof Error ? err.message : 'Request gagal',
        });
      }
    }
  }
  return null;
}

async function tryDirectHtmlPageExtraction(
  target: ParsedInstagramTarget,
  cookie?: string,
  attempts?: ResolveAttemptLog[],
  partialMeta?: {
    thumbnailUrl?: string;
    authorUsername?: string;
    privateBlocked?: boolean;
    loginWallDetected?: boolean;
    restricted?: boolean;
    gatingReason?: string;
  }
): Promise<{ media: ResolvedMedia; rawMeta: Record<string, unknown> } | null> {
  if (!target.shortcode) return null;

  const candidateUrls = Array.from(
    new Set([target.originalUrl, target.canonicalUrl].filter((u): u is string => Boolean(u)))
  );

  for (const pageUrl of candidateUrls) {
    const res = await safeFetchWithRedirectCheck(pageUrl, {
      headers: buildHeaders(cookie, {
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
      }),
    }).catch(() => null);

    if (!res?.ok) {
      attempts?.push({
        strategy: 'direct_html',
        endpoint: pageUrl,
        status: 'error',
        httpStatus: res?.status,
        note: res ? `HTTP ${res.status}` : 'Koneksi gagal',
      });
      continue;
    }
    const html = await res.text();
    if (partialMeta) {
      if (res.url && /\/accounts\/login/i.test(res.url)) {
        partialMeta.loginWallDetected = true;
      }
      if (isPrivateAccountHtml(html, res.url)) {
        partialMeta.privateBlocked = true;
        partialMeta.loginWallDetected = true;
      }
      const htmlRestrictedReason = isRestrictedGatingHtml(html);
      if (htmlRestrictedReason) {
        partialMeta.restricted = true;
        partialMeta.gatingReason = partialMeta.gatingReason || htmlRestrictedReason;
      }
    }

    const xdtItems = extractBalancedJsonObject(html, /"xdt_api__v1__media__shortcode__web_info"\s*:/);
    if (Array.isArray(xdtItems?.items) && xdtItems.items[0]) {
      const first = xdtItems.items[0];
      const mapped = mapApiV1ItemToResolved(first, target);
      if (mapped) {
        attempts?.push({
          strategy: 'direct_html',
          endpoint: pageUrl,
          status: 'matched',
          httpStatus: res.status,
          hasVideoUrl: Boolean(first.video_versions?.length),
          hasThumbnailUrl: Boolean(first.image_versions2?.candidates?.length),
          note: 'Berhasil via inline xdt_api__v1__media__shortcode__web_info',
        });
        return {
          media: mapped,
          rawMeta: {
            source: 'direct_html_xdt',
            product_type: first.product_type,
            video_versions_count: Array.isArray(first.video_versions) ? first.video_versions.length : 0,
          },
        };
      }
    }

    const shortcodeMedia = extractBalancedJsonObject(html, /"shortcode_media"\s*:/);
    if (shortcodeMedia) {
      const mapped = mapShortcodeMediaToResolved(shortcodeMedia, target);
      if (mapped) {
        attempts?.push({
          strategy: 'direct_html',
          endpoint: pageUrl,
          status: 'matched',
          httpStatus: res.status,
          hasVideoUrl: Boolean(shortcodeMedia.video_url),
          hasThumbnailUrl: Boolean(shortcodeMedia.display_url),
          note: 'Berhasil via inline shortcode_media',
        });
        return {
          media: mapped,
          rawMeta: summarizeShortcodeMediaRawMeta(shortcodeMedia, { source: 'direct_html_shortcode_media' }),
        };
      }
    }

    // OpenGraph meta tag fallback (strictly filtering out static rsrc.php logos)
    const ogVideo = html.match(/<meta[^>]+property="og:video(?::secure_url)?"[^>]+content="([^"]+)"/i)?.[1];
    const ogImage = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
    const ogDesc = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]+)"/i)?.[1];
    const ogTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1];

    const cleanVideo = ogVideo ? decodeHtmlEntities(ogVideo) : undefined;
    const cleanImage = ogImage ? decodeHtmlEntities(ogImage) : undefined;
    const validVideo = cleanVideo && isRealMediaAssetUrl(cleanVideo) ? cleanVideo : undefined;
    const validImage = cleanImage && isRealMediaAssetUrl(cleanImage) ? cleanImage : undefined;

    if (!validVideo && !validImage) {
      attempts?.push({
        strategy: 'direct_html',
        endpoint: pageUrl,
        status: 'empty',
        httpStatus: res.status,
        hasVideoUrl: false,
        hasThumbnailUrl: false,
        note: 'Halaman HTML tidak berisi payload media atau tag OpenGraph valid',
      });
      continue;
    }

    const authorMatch =
      ogTitle?.match(/@([a-zA-Z0-9._]+)/) ||
      ogDesc?.match(/-\s*([a-zA-Z0-9._]+)\s+on\s+/i);

    if (target.kind === 'reel' && !validVideo) {
      if (partialMeta) {
        if (validImage && !partialMeta.thumbnailUrl) partialMeta.thumbnailUrl = validImage;
        if (authorMatch?.[1] && !partialMeta.authorUsername) {
          partialMeta.authorUsername = authorMatch[1];
        }
      }
      attempts?.push({
        strategy: 'direct_html',
        endpoint: pageUrl,
        status: 'partial_video_blocked',
        httpStatus: res.status,
        hasVideoUrl: false,
        hasThumbnailUrl: true,
        note: 'Hanya og:image ditemukan untuk tautan Reel (tanpa og:video)',
      });
      continue;
    }

    attempts?.push({
      strategy: 'direct_html',
      endpoint: pageUrl,
      status: 'matched',
      httpStatus: res.status,
      hasVideoUrl: Boolean(validVideo),
      hasThumbnailUrl: Boolean(validImage),
      note: 'Berhasil via tag OpenGraph HTML',
    });

    return {
      media: {
        id: target.shortcode,
        sourceUrl: target.canonicalUrl,
        mediaType: validVideo ? (target.kind === 'reel' ? 'reel' : 'post') : 'post',
        shortcode: target.shortcode,
        authorUsername: authorMatch?.[1] || 'instagram_user',
        caption: ogDesc ? decodeHtmlEntities(ogDesc) : '',
        items: [
          {
            id: `${target.shortcode}_0`,
            index: 0,
            type: validVideo ? 'video' : 'image',
            mediaUrl: validVideo || validImage!,
            thumbnailUrl: validImage || validVideo!,
          },
        ],
      },
      rawMeta: {
        source: 'direct_html_opengraph',
        has_og_video: Boolean(validVideo),
        has_og_image: Boolean(validImage),
      },
    };
  }

  return null;
}

async function resolveStoryOrHighlight(
  target: ParsedInstagramTarget,
  cookie?: string
): Promise<ResolvedMedia> {
  if (!cookie) {
    throw new InstagramResolveError(
      'Instagram Story memerlukan Session Cookie (sessionid) opsional agar dapat diakses. Buka Pengaturan Sesi untuk menambahkan sessionid Anda.',
      401,
      'AUTH_REQUIRED'
    );
  }

  let reelId = '';
  let resolvedUsername = target.username || 'instagram_user';
  let resolvedFullName: string | undefined;
  let resolvedAvatar: string | undefined;

  if (target.kind === 'highlight' && target.highlightId) {
    reelId = `highlight:${target.highlightId}`;
  } else if (target.username) {
    const profileRes = await safeFetchWithRedirectCheck(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(target.username)}`,
      {
        headers: buildHeaders(cookie, {
          'X-IG-App-ID': IG_APP_ID,
          Accept: '*/*',
          Referer: 'https://www.instagram.com/',
        }),
      }
    );

    if (profileRes.status === 401 || profileRes.status === 403) {
      throw new InstagramResolveError(
        'Session Cookie kedaluwarsa atau tidak valid. Perbarui sessionid di Pengaturan Sesi.',
        401,
        'AUTH_REQUIRED'
      );
    }

    if (!profileRes.ok) {
      throw new InstagramResolveError(
        `Tidak dapat menemukan profil @${target.username} di Instagram.`,
        404,
        'NOT_FOUND'
      );
    }

    const profileJson = (await profileRes.json()) as {
      data?: { user?: { id?: string; username?: string; full_name?: string; profile_pic_url?: string } };
    };
    const user = profileJson?.data?.user;
    if (!user?.id) {
      throw new InstagramResolveError(
        `Akun @${target.username} tidak ditemukan atau sesi tidak memiliki akses.`,
        404,
        'NOT_FOUND'
      );
    }

    reelId = user.id;
    resolvedUsername = user.username || target.username;
    resolvedFullName = user.full_name;
    if (user.profile_pic_url && isAllowedMediaUrl(user.profile_pic_url)) {
      resolvedAvatar = user.profile_pic_url;
    }
  }

  const storyRes = await safeFetchWithRedirectCheck(
    `https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`,
    {
      headers: buildHeaders(cookie, {
        'X-IG-App-ID': IG_APP_ID,
        Accept: '*/*',
        Referer: target.canonicalUrl,
      }),
    }
  );

  if (storyRes.status === 401 || storyRes.status === 403) {
    throw new InstagramResolveError(
      'Sesi tidak diizinkan mengakses Story ini. Pastikan Session Cookie valid dan akun tidak dikunci.',
      401,
      'AUTH_REQUIRED'
    );
  }

  if (!storyRes.ok) {
    throw new InstagramResolveError(
      'Gagal mengambil data Instagram Story saat ini. Coba lagi beberapa saat.',
      502,
      'EXTRACTION_FAILED'
    );
  }

  const storyJson = (await storyRes.json()) as {
    reels_media?: Array<{
      user?: { username?: string; full_name?: string; profile_pic_url?: string };
      items?: Array<Record<string, any>>;
    }>;
    reels?: Record<string, { items?: Array<Record<string, any>> }>;
  };

  const reelObj = storyJson?.reels_media?.[0] || storyJson?.reels?.[reelId];
  const rawItems = reelObj?.items || [];

  if (rawItems.length === 0) {
    throw new InstagramResolveError(
      `Tidak ada Story aktif yang tersedia untuk @${resolvedUsername} (atau akun bersifat privat dan belum Anda ikuti).`,
      404,
      'NOT_FOUND'
    );
  }

  const mappedItems: MediaItem[] = [];
  let targetSlideIndex = 0;

  rawItems.forEach((rawItem: Record<string, any>, idx: number) => {
    const bestVideo = pickBestCandidate(rawItem.video_versions);
    const bestImg = pickBestCandidate(rawItem.image_versions2?.candidates);
    const pk = String(rawItem.pk || rawItem.id || idx);
    if (target.storyId && pk.startsWith(target.storyId)) {
      targetSlideIndex = mappedItems.length;
    }

    if (bestVideo?.url) {
      const streamMeta = inspectStreamMetadata(
        bestVideo.url,
        rawItem.video_dash_manifest,
        undefined,
        typeof rawItem.video_codec === 'string' ? rawItem.video_codec : undefined
      );
      mappedItems.push({
        id: pk,
        index: mappedItems.length,
        type: 'video',
        mediaUrl: bestVideo.url,
        thumbnailUrl: bestImg?.url || bestVideo.url,
        audioUrl: extractDashAudioUrl(rawItem.video_dash_manifest),
        width: bestVideo.width || rawItem.original_width,
        height: bestVideo.height || rawItem.original_height,
        durationSec: rawItem.video_duration ? Number(rawItem.video_duration) : undefined,
        mimeType: streamMeta.mimeType,
        codecs: streamMeta.codecs,
        streamType: streamMeta.streamType,
        variants: buildVariantsFromCandidates(rawItem.video_versions),
      });
    } else if (bestImg?.url) {
      mappedItems.push({
        id: pk,
        index: mappedItems.length,
        type: 'image',
        mediaUrl: bestImg.url,
        thumbnailUrl: bestImg.url,
        width: bestImg.width || rawItem.original_width,
        height: bestImg.height || rawItem.original_height,
        variants: buildVariantsFromCandidates(rawItem.image_versions2?.candidates),
      });
    }
  });

  if (mappedItems.length === 0) {
    throw new InstagramResolveError('Media Story tidak ditemukan atau format belum didukung.', 404, 'NOT_FOUND');
  }

  return {
    id: target.storyId || reelId,
    sourceUrl: target.canonicalUrl,
    mediaType: 'story',
    authorUsername: storyJson?.reels_media?.[0]?.user?.username || resolvedUsername,
    authorFullName: storyJson?.reels_media?.[0]?.user?.full_name || resolvedFullName,
    authorAvatarUrl: resolvedAvatar,
    caption: `Story @${resolvedUsername}`,
    timestamp: rawItems[targetSlideIndex]?.taken_at
      ? new Date(Number(rawItems[targetSlideIndex].taken_at) * 1000).toISOString()
      : undefined,
    items: mappedItems,
    targetSlideIndex,
  };
}

async function resolveShareTarget(
  target: ParsedInstagramTarget,
  cookie?: string
): Promise<ParsedInstagramTarget> {
  const isThreadsShare =
    target.canonicalUrl.includes('threads.com') || target.canonicalUrl.includes('threads.net');

  const ssrHeaders: Record<string, string> = {
    'User-Agent': EMBED_SSR_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const desktopHeaders = buildHeaders(cookie, {
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Dest': 'document',
  });

  // Threads /share/ links resolve via HTTP redirect or og:url when fetched with crawler UA (desktop UA returns JS shell).
  const headerStrategies = isThreadsShare
    ? [ssrHeaders, desktopHeaders]
    : [desktopHeaders, ssrHeaders];

  const shareFetchUrls = Array.from(
    new Set([target.canonicalUrl, target.originalUrl].filter((u): u is string => Boolean(u)))
  );

  for (const shareUrl of shareFetchUrls) {
    for (const headers of headerStrategies) {
      const res = await safeFetchWithRedirectCheck(shareUrl, {
        headers,
        timeoutMs: 15000,
      }).catch(() => null);

      if (!res) continue;

      // Check final URL after redirects first
      if (res.url && !res.url.includes('/share/')) {
        try {
          const reparsed = parseInstagramUrl(res.url);
          if (reparsed.kind !== 'share') return reparsed;
        } catch {
          // Ignore and inspect HTML canonical
        }
      }

      if (res.ok) {
        const html = await res.text();
        const canonicalHref =
          html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] ||
          html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i)?.[1] ||
          html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url["']/i)?.[1] ||
          html.match(/"canonical_url"\s*:\s*"([^"]+)"/i)?.[1];

        if (canonicalHref) {
          const cleaned = decodeJsonStringEscapes(decodeHtmlEntities(canonicalHref));
          if (!cleaned.includes('/share/')) {
            try {
              const reparsed = parseInstagramUrl(cleaned);
              if (reparsed.kind !== 'share') return reparsed;
            } catch {
              // Fall through
            }
          }
        }
      }
    }
  }

  throw new InstagramResolveError(
    isThreadsShare
      ? 'Tautan bagikan (/share/) Threads tidak dapat diarahkan ke postingan target. Buka tautan di Threads lalu salin tautan postingan (/@username/post/...).'
      : 'Tautan bagikan (/share/) Instagram tidak dapat diarahkan ke postingan target. Buka tautan di Instagram lalu salin tautan Reels/Post (/reel/... atau /p/...).',
    404,
    'NOT_FOUND'
  );
}

function getServerSessionCookies(): string[] {
  const rawSources = [
    process.env.IG_SESSION_COOKIES,
    process.env.IG_SESSION_COOKIE,
    process.env.INSTAGRAM_SESSION_COOKIE,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  const tokens = rawSources
    .flatMap((entry) => entry.split(/[\n,]+/))
    .map((entry) => sanitizeSessionCookie(entry))
    .filter((cookie): cookie is string => Boolean(cookie));

  return Array.from(new Set(tokens));
}

async function resolvePostOrReelAttempt(
  target: ParsedInstagramTarget,
  cookie?: string
): Promise<{
  media: ResolvedMedia | null;
  embedUnavailable: boolean;
  blockMeta: EmbedBlockMeta;
  sourceStrategy: string;
  rawMeta?: Record<string, unknown>;
  attempts: ResolveAttemptLog[];
}> {
  const attempts: ResolveAttemptLog[] = [];

  // 1. Authenticated API v1 when session cookie is provided
  if (cookie) {
    const apiV1 = await tryApiV1MediaInfo(target, cookie, attempts).catch(() => null);
    if (apiV1) {
      return {
        media: apiV1.media,
        embedUnavailable: false,
        blockMeta: {
          videoBlocked: false,
          copyrightBlocked: false,
          rawProductType: String(apiV1.rawMeta.product_type || ''),
          hasVideoUrl: Number(apiV1.rawMeta.video_versions_count || 0) > 0,
          hasThumbnailUrl: Number(apiV1.rawMeta.image_versions_count || 0) > 0,
          rawMeta: apiV1.rawMeta,
        },
        sourceStrategy: 'api_v1',
        rawMeta: apiV1.rawMeta,
        attempts,
      };
    }
  }

  // 2. Public Embed endpoint (works cleanly for public Posts, Carousels, Reels)
  const embedOutcome = await tryEmbedExtraction(target, cookie, attempts).catch(() => ({
    result: null,
    unavailable: false,
    blockMeta: { videoBlocked: false, copyrightBlocked: false } as EmbedBlockMeta,
  }));
  const fromEmbed = embedOutcome.result;
  if (fromEmbed && (fromEmbed.fromStructuredJson || fromEmbed.media.items.length > 1)) {
    return {
      media: fromEmbed.media,
      embedUnavailable: false,
      blockMeta: embedOutcome.blockMeta,
      sourceStrategy: 'embed_ssr',
      rawMeta: embedOutcome.blockMeta.rawMeta,
      attempts,
    };
  }

  // 3. Public GraphQL endpoint (preserves full multi-slide edge_sidecar_to_children)
  const fromGraphql = await tryPublicGraphQL(target, cookie, attempts).catch(() => null);
  if (fromGraphql) {
    return {
      media: fromGraphql.media,
      embedUnavailable: false,
      blockMeta: embedOutcome.blockMeta,
      sourceStrategy: 'graphql',
      rawMeta: fromGraphql.rawMeta,
      attempts,
    };
  }

  // 4. Direct HTML page & OpenGraph fallback
  const htmlPartialMeta: {
    thumbnailUrl?: string;
    authorUsername?: string;
    privateBlocked?: boolean;
    loginWallDetected?: boolean;
    restricted?: boolean;
    gatingReason?: string;
  } = {};
  const fromHtml = await tryDirectHtmlPageExtraction(
    target,
    cookie,
    attempts,
    htmlPartialMeta
  ).catch(() => null);
  if (fromHtml) {
    return {
      media: fromHtml.media,
      embedUnavailable: false,
      blockMeta: embedOutcome.blockMeta,
      sourceStrategy: 'direct_html',
      rawMeta: fromHtml.rawMeta,
      attempts,
    };
  }

  if (htmlPartialMeta.thumbnailUrl && !embedOutcome.blockMeta.thumbnailUrl) {
    embedOutcome.blockMeta.thumbnailUrl = htmlPartialMeta.thumbnailUrl;
    embedOutcome.blockMeta.hasThumbnailUrl = true;
  }
  if (htmlPartialMeta.authorUsername && !embedOutcome.blockMeta.authorUsername) {
    embedOutcome.blockMeta.authorUsername = htmlPartialMeta.authorUsername;
  }
  if (htmlPartialMeta.privateBlocked) {
    embedOutcome.blockMeta.privateBlocked = true;
  }
  if (htmlPartialMeta.loginWallDetected) {
    embedOutcome.blockMeta.loginWallDetected = true;
  }
  if (htmlPartialMeta.restricted) {
    embedOutcome.blockMeta.geoblocked = true;
    embedOutcome.blockMeta.gatingReason =
      embedOutcome.blockMeta.gatingReason || htmlPartialMeta.gatingReason;
  }

  // 5. Fallback to 1-item DOM embed match if GraphQL & HTML did not resolve
  if (fromEmbed) {
    return {
      media: fromEmbed.media,
      embedUnavailable: false,
      blockMeta: embedOutcome.blockMeta,
      sourceStrategy: 'embed_dom_fallback',
      rawMeta: embedOutcome.blockMeta.rawMeta,
      attempts,
    };
  }

  // 6. Lightweight oEmbed gating check so geoblocked / age-gated reels report the exact Instagram reason
  if (!cookie && target.canonicalUrl) {
    try {
      const oembedUrl = `https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(target.canonicalUrl)}`;
      const oembedRes = await safeFetchWithRedirectCheck(oembedUrl, {
        headers: buildHeaders(undefined, { Accept: 'application/json' }),
        timeoutMs: 8000,
      }).catch(() => null);
      if (oembedRes && !oembedRes.ok) {
        const oembedBody = (await oembedRes.json().catch(() => null)) as
          | { message?: string; gating_type?: string; title?: string; description?: string }
          | null;
        if (oembedBody?.message === 'geoblock_required' || oembedBody?.gating_type) {
          embedOutcome.blockMeta.geoblocked = true;
          embedOutcome.blockMeta.gatingReason =
            oembedBody.title || oembedBody.description || oembedBody.message;
          attempts.push({
            strategy: 'direct_html',
            endpoint: oembedUrl,
            status: 'partial_video_blocked',
            httpStatus: oembedRes.status,
            hasVideoUrl: false,
            hasThumbnailUrl: Boolean(embedOutcome.blockMeta.thumbnailUrl),
            note: `Instagram oEmbed: ${oembedBody.message || 'gated'} (${embedOutcome.blockMeta.gatingReason || 'restricted'})`,
          });
        }
      }
    } catch {
      // Optional gating check
    }
  }

  return {
    media: null,
    embedUnavailable: embedOutcome.unavailable,
    blockMeta: embedOutcome.blockMeta,
    sourceStrategy: 'none',
    rawMeta: embedOutcome.blockMeta.rawMeta,
    attempts,
  };
}

function buildResolveDiagnostics(params: {
  rawUrl: string;
  target: ParsedInstagramTarget;
  sourceStrategy: string;
  usedSessionCookie: boolean;
  embedUnavailable: boolean;
  blockMeta: EmbedBlockMeta;
  attempts: ResolveAttemptLog[];
  rawMeta?: Record<string, unknown>;
  resolvedMedia?: ResolvedMedia | null;
}): ResolveDiagnostics {
  const {
    rawUrl,
    target,
    sourceStrategy,
    usedSessionCookie,
    embedUnavailable,
    blockMeta,
    attempts,
    rawMeta,
    resolvedMedia,
  } = params;
  const firstItem = resolvedMedia?.items?.[0];
  const hasVideoUrl = Boolean(
    resolvedMedia?.items?.some((item) => item.type === 'video' && Boolean(item.mediaUrl)) ||
      blockMeta.hasVideoUrl
  );
  const hasThumbnailUrl = Boolean(
    resolvedMedia?.items?.some((item) => Boolean(item.thumbnailUrl)) || blockMeta.hasThumbnailUrl
  );

  let accessStatus: ReelAccessStatus = 'public';
  let accessReason: string | undefined;

  if (resolvedMedia && (target.kind !== 'reel' || hasVideoUrl)) {
    accessStatus = 'public';
  } else if (
    blockMeta.privateBlocked ||
    (blockMeta.loginWallDetected &&
      !blockMeta.geoblocked &&
      !blockMeta.copyrightBlocked &&
      !blockMeta.videoBlocked)
  ) {
    accessStatus = 'private';
    accessReason =
      'Reels atau akun ini bersifat privat / dilindungi dinding login Instagram sehingga metadata tidak tersedia tanpa Session Cookie.';
  } else if (
    blockMeta.geoblocked ||
    blockMeta.copyrightBlocked ||
    blockMeta.videoBlocked ||
    embedUnavailable ||
    (target.kind === 'reel' && !hasVideoUrl)
  ) {
    accessStatus = 'restricted';
    if (blockMeta.geoblocked) {
      accessReason =
        blockMeta.gatingReason ||
        'Reels dibatasi wilayah atau usia oleh Instagram tanpa sesi login.';
    } else if (blockMeta.copyrightBlocked) {
      accessReason = blockMeta.musicInfo
        ? `Aliran video Reels dibatasi hak cipta audio (${blockMeta.musicInfo}).`
        : 'Aliran video Reels dibatasi karena hak cipta audio.';
    } else if (blockMeta.videoBlocked) {
      accessReason =
        'Instagram menyembunyikan aliran video (.mp4) pada pratinjau publik (hanya thumbnail).';
    } else if (embedUnavailable) {
      accessReason =
        'Halaman embed Reels tidak tersedia (akun privat, konten dibatasi, atau embed dinonaktifkan).';
    } else {
      accessReason =
        'Metadata video Reels gagal dimuat dari akses publik tanpa Session Cookie.';
    }
  }

  return {
    resolvedAt: new Date().toISOString(),
    requestedUrl: rawUrl,
    canonicalUrl: target.canonicalUrl,
    shortcode: target.shortcode,
    mediaId: target.shortcode ? shortcodeToMediaId(target.shortcode) : undefined,
    kind: target.kind,
    sourceStrategy,
    usedSessionCookie,
    copyrightBlocked: blockMeta.copyrightBlocked,
    videoBlocked: blockMeta.videoBlocked,
    embedUnavailable,
    accessStatus,
    accessReason,
    musicAttribution: blockMeta.musicInfo,
    rawTypename: blockMeta.rawTypename,
    rawProductType: blockMeta.rawProductType,
    hasVideoUrl,
    hasThumbnailUrl,
    thumbnailUrl: firstItem?.thumbnailUrl || blockMeta.thumbnailUrl,
    authorUsername: resolvedMedia?.authorUsername || blockMeta.authorUsername,
    attempts,
    rawServerMeta: rawMeta || (firstItem ? { first_item_type: firstItem.type } : undefined),
  };
}

function hasThreadsPostMediaFields(rec: Record<string, any>): boolean {
  const shareInfo = rec.text_post_app_info?.share_info;
  return Boolean(
    (Array.isArray(rec.carousel_media) && rec.carousel_media.length > 0) ||
      (Array.isArray(rec.video_versions) && rec.video_versions.length > 0) ||
      (Array.isArray(rec.image_versions2?.candidates) && rec.image_versions2.candidates.length > 0) ||
      rec.audio?.audio_src ||
      rec.giphy_media_info ||
      rec.text_post_app_info?.linked_inline_media ||
      shareInfo?.reposted_post ||
      shareInfo?.quoted_post ||
      shareInfo?.quoted_attachment_post
  );
}

function findThreadsPostInJson(
  obj: unknown,
  shortcode: string,
  mediaId?: string
): Record<string, any> | null {
  let fallbackMatch: Record<string, any> | null = null;

  const walk = (node: unknown): Record<string, any> | null => {
    if (!node || typeof node !== 'object') return null;

    if (!Array.isArray(node)) {
      const rec = node as Record<string, any>;
      const matchesCode = rec.code === shortcode;
      const matchesPk =
        Boolean(mediaId && mediaId !== '0') &&
        (String(rec.pk || '') === mediaId ||
          String(rec.id || '') === mediaId ||
          String(rec.id || '').startsWith(`${mediaId}_`));
      const looksLikePost =
        hasThreadsPostMediaFields(rec) ||
        rec.media_type !== undefined ||
        rec.text_post_app_info !== undefined;

      if ((matchesCode || matchesPk) && looksLikePost) {
        if (hasThreadsPostMediaFields(rec)) {
          return rec;
        }
        if (!fallbackMatch) {
          fallbackMatch = rec;
        }
      }

      for (const val of Object.values(rec)) {
        if (val && typeof val === 'object') {
          const found = walk(val);
          if (found) return found;
        }
      }
    } else {
      for (const item of node) {
        if (item && typeof item === 'object') {
          const found = walk(item);
          if (found) return found;
        }
      }
    }

    return null;
  };

  return walk(obj) || fallbackMatch;
}

function extractItemsFromThreadsNode(
  node: Record<string, any> | null | undefined,
  fallbackId: string
): MediaItem[] {
  if (!node || typeof node !== 'object') return [];
  const items: MediaItem[] = [];

  if (Array.isArray(node.carousel_media) && node.carousel_media.length > 0) {
    node.carousel_media.forEach((slide: Record<string, any>, idx: number) => {
      const bestVideo = pickBestCandidate(slide.video_versions);
      const bestImg = pickBestCandidate(slide.image_versions2?.candidates);
      if (bestVideo?.url) {
        const streamMeta = inspectStreamMetadata(
          bestVideo.url,
          slide.video_dash_manifest,
          undefined,
          typeof slide.video_codec === 'string' ? slide.video_codec : undefined
        );
        items.push({
          id: String(slide.id || slide.pk || `${node.id || fallbackId}_${idx}`),
          index: idx,
          type: 'video',
          mediaUrl: bestVideo.url,
          thumbnailUrl: bestImg?.url || bestVideo.url,
          audioUrl: extractDashAudioUrl(slide.video_dash_manifest),
          width: bestVideo.width || slide.original_width,
          height: bestVideo.height || slide.original_height,
          durationSec: slide.video_duration ? Number(slide.video_duration) : undefined,
          mimeType: streamMeta.mimeType,
          codecs: streamMeta.codecs,
          streamType: streamMeta.streamType,
          variants: buildVariantsFromCandidates(slide.video_versions),
        });
      } else if (bestImg?.url) {
        items.push({
          id: String(slide.id || slide.pk || `${node.id || fallbackId}_${idx}`),
          index: idx,
          type: 'image',
          mediaUrl: bestImg.url,
          thumbnailUrl: bestImg.url,
          width: bestImg.width || slide.original_width,
          height: bestImg.height || slide.original_height,
          variants: buildVariantsFromCandidates(slide.image_versions2?.candidates),
        });
      }
    });
    return items;
  }

  const bestVideo = pickBestCandidate(node.video_versions);
  const bestImg = pickBestCandidate(node.image_versions2?.candidates);
  const giphyVideoUrl =
    node.giphy_media_info?.images?.fixed_height?.mp4 ||
    node.giphy_media_info?.images?.original?.mp4;
  const giphyStillUrl =
    node.giphy_media_info?.images?.fixed_height?.webp ||
    node.giphy_media_info?.images?.original?.url;

  if (bestVideo?.url) {
    const streamMeta = inspectStreamMetadata(
      bestVideo.url,
      node.video_dash_manifest,
      undefined,
      typeof node.video_codec === 'string' ? node.video_codec : undefined
    );
    items.push({
      id: String(node.id || node.pk || fallbackId),
      index: 0,
      type: 'video',
      mediaUrl: bestVideo.url,
      thumbnailUrl: bestImg?.url || bestVideo.url,
      audioUrl:
        extractDashAudioUrl(node.video_dash_manifest) ||
        (node.audio?.audio_src && isRealMediaAssetUrl(node.audio.audio_src)
          ? node.audio.audio_src
          : undefined),
      width: bestVideo.width || node.original_width,
      height: bestVideo.height || node.original_height,
      durationSec: node.video_duration ? Number(node.video_duration) : undefined,
      mimeType: streamMeta.mimeType,
      codecs: streamMeta.codecs,
      streamType: streamMeta.streamType,
      variants: buildVariantsFromCandidates(node.video_versions),
    });
  } else if (bestImg?.url) {
    items.push({
      id: String(node.id || node.pk || fallbackId),
      index: 0,
      type: 'image',
      mediaUrl: bestImg.url,
      thumbnailUrl: bestImg.url,
      audioUrl:
        node.audio?.audio_src && isRealMediaAssetUrl(node.audio.audio_src)
          ? node.audio.audio_src
          : undefined,
      width: bestImg.width || node.original_width,
      height: bestImg.height || node.original_height,
      variants: buildVariantsFromCandidates(node.image_versions2?.candidates),
    });
  } else if (giphyVideoUrl && isRealMediaAssetUrl(giphyVideoUrl)) {
    const streamMeta = inspectStreamMetadata(giphyVideoUrl);
    const thumb = giphyStillUrl && isRealMediaAssetUrl(giphyStillUrl) ? giphyStillUrl : giphyVideoUrl;
    items.push({
      id: String(node.id || node.pk || fallbackId),
      index: 0,
      type: 'video',
      mediaUrl: giphyVideoUrl,
      thumbnailUrl: thumb,
      mimeType: streamMeta.mimeType,
      codecs: streamMeta.codecs,
      streamType: streamMeta.streamType,
    });
  }

  return items;
}

function mapThreadsPostToResolved(
  post: Record<string, any>,
  target: ParsedInstagramTarget
): { media: ResolvedMedia | null; isTextOnly: boolean; rawMeta: Record<string, unknown> } {
  const username = post.user?.username || target.username || 'threads_user';
  const fullName = post.user?.full_name || undefined;
  const avatar =
    post.user?.profile_pic_url && isRealMediaAssetUrl(post.user.profile_pic_url)
      ? post.user.profile_pic_url
      : undefined;
  const fallbackId = String(post.id || post.pk || target.shortcode || '0');
  const linkedInlineMedia = post.text_post_app_info?.linked_inline_media;
  const repostedPost = post.text_post_app_info?.share_info?.reposted_post;
  const quotedPost = post.text_post_app_info?.share_info?.quoted_post;
  const quotedAttachmentPost = post.text_post_app_info?.share_info?.quoted_attachment_post;

  const attachmentSources: Array<{ tag: string; node: Record<string, any> | undefined }> = [
    { tag: 'linked_inline_media', node: linkedInlineMedia },
    { tag: 'reposted_post', node: repostedPost },
    { tag: 'reposted_linked_inline_media', node: repostedPost?.text_post_app_info?.linked_inline_media },
    { tag: 'quoted_post', node: quotedPost },
    { tag: 'quoted_linked_inline_media', node: quotedPost?.text_post_app_info?.linked_inline_media },
    { tag: 'quoted_attachment_post', node: quotedAttachmentPost },
    {
      tag: 'quoted_attachment_linked_inline_media',
      node: quotedAttachmentPost?.text_post_app_info?.linked_inline_media,
    },
  ];

  let mediaSourceTag = 'direct';
  let activeMediaNode: Record<string, any> = post;
  let items = extractItemsFromThreadsNode(post, fallbackId);

  if (items.length === 0) {
    for (const source of attachmentSources) {
      if (!source.node) continue;
      const extracted = extractItemsFromThreadsNode(source.node, fallbackId);
      if (extracted.length > 0) {
        items = extracted;
        mediaSourceTag = source.tag;
        activeMediaNode = source.node;
        break;
      }
    }
  }

  const caption =
    post.caption?.text ||
    linkedInlineMedia?.caption?.text ||
    repostedPost?.caption?.text ||
    quotedPost?.caption?.text ||
    quotedAttachmentPost?.caption?.text ||
    '';
  const timestamp = post.taken_at ? new Date(Number(post.taken_at) * 1000).toISOString() : undefined;

  const firstVideo = items.find((i) => i.type === 'video');
  const dashManifest =
    typeof activeMediaNode.video_dash_manifest === 'string'
      ? activeMediaNode.video_dash_manifest
      : typeof activeMediaNode.carousel_media?.[0]?.video_dash_manifest === 'string'
        ? activeMediaNode.carousel_media[0].video_dash_manifest
        : undefined;
  const streamMeta = firstVideo
    ? inspectStreamMetadata(firstVideo.mediaUrl, dashManifest)
    : undefined;

  const rawMeta: Record<string, unknown> = {
    source: 'threads_sjs_json',
    media_source: mediaSourceTag,
    code: post.code,
    pk: post.pk,
    media_type: post.media_type,
    carousel_media_count: Array.isArray(activeMediaNode.carousel_media)
      ? activeMediaNode.carousel_media.length
      : 0,
    video_versions_count: Array.isArray(activeMediaNode.video_versions)
      ? activeMediaNode.video_versions.length
      : 0,
    image_versions_count: Array.isArray(activeMediaNode.image_versions2?.candidates)
      ? activeMediaNode.image_versions2.candidates.length
      : 0,
    has_dash_manifest: Boolean(dashManifest),
    stream_format: streamMeta?.streamType ?? (items.length > 0 ? 'image' : 'unknown'),
    mime_type: streamMeta?.mimeType ?? null,
    codecs: streamMeta?.codecs ?? null,
    has_linked_inline_media: Boolean(linkedInlineMedia),
    has_quoted_post: Boolean(quotedPost || quotedAttachmentPost),
    has_audio: Boolean(post.audio?.audio_src || activeMediaNode.has_audio || firstVideo?.audioUrl),
    has_giphy: Boolean(activeMediaNode.giphy_media_info),
    owner_username: username,
  };

  if (items.length === 0) {
    return { media: null, isTextOnly: true, rawMeta };
  }

  return {
    isTextOnly: false,
    rawMeta,
    media: {
      id: String(post.id || post.pk || target.shortcode || Date.now()),
      platform: 'threads',
      sourceUrl: target.canonicalUrl,
      mediaType: items.length > 1 ? 'carousel' : 'threads',
      shortcode: post.code || target.shortcode,
      authorUsername: username,
      authorFullName: fullName,
      authorAvatarUrl: avatar,
      caption,
      timestamp,
      items,
    },
  };
}

async function resolveThreadsAttempt(
  target: ParsedInstagramTarget,
  cookie?: string
): Promise<{
  media: ResolvedMedia | null;
  isTextOnly: boolean;
  sourceStrategy: string;
  rawMeta?: Record<string, unknown>;
  attempts: ResolveAttemptLog[];
}> {
  const attempts: ResolveAttemptLog[] = [];
  const shortcode = target.shortcode || '';
  const mediaId = shortcode ? shortcodeToMediaId(shortcode) : undefined;
  let isTextOnly = false;
  let lastRawMeta: Record<string, unknown> | undefined;

  const candidateUrls = Array.from(
    new Set(
      [
        target.originalUrl,
        target.canonicalUrl,
        target.username && shortcode
          ? `https://www.threads.com/@${target.username}/post/${shortcode}`
          : undefined,
        target.username && shortcode
          ? `https://www.threads.net/@${target.username}/post/${shortcode}`
          : undefined,
        shortcode ? `https://www.threads.com/t/${shortcode}` : undefined,
      ].filter((u): u is string => Boolean(u))
    )
  );

  // 1. SSR HTML + inline <script type="application/json"> extraction (Threads delivers complete post JSON to crawler UA)
  for (const pageUrl of candidateUrls) {
    const res = await safeFetchWithRedirectCheck(pageUrl, {
      headers: {
        'User-Agent': EMBED_SSR_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeoutMs: 15000,
    }).catch(() => null);

    if (!res?.ok) {
      attempts.push({
        strategy: 'threads_html',
        endpoint: pageUrl,
        status: 'error',
        httpStatus: res?.status,
        note: res ? `HTTP ${res.status}` : 'Koneksi gagal',
      });
      continue;
    }

    const html = await res.text();
    const scriptMatches = html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi);
    for (const m of scriptMatches) {
      const content = m[1];
      if (!content || (!content.includes(shortcode) && (!mediaId || !content.includes(mediaId)))) {
        continue;
      }
      const trimmed = content.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) continue;
      try {
        const json = JSON.parse(trimmed);
        const post = findThreadsPostInJson(json, shortcode, mediaId);
        if (post) {
          const mapped = mapThreadsPostToResolved(post, target);
          lastRawMeta = mapped.rawMeta;
          if (mapped.media) {
            attempts.push({
              strategy: 'threads_html',
              endpoint: pageUrl,
              status: 'matched',
              httpStatus: res.status,
              hasVideoUrl: mapped.media.items.some((i) => i.type === 'video'),
              hasThumbnailUrl: mapped.media.items.some((i) => Boolean(i.thumbnailUrl)),
              note: `Berhasil memuat ${mapped.media.items.length} media Threads (@${mapped.media.authorUsername})`,
            });
            return {
              media: mapped.media,
              isTextOnly: false,
              sourceStrategy: 'threads_html',
              rawMeta: mapped.rawMeta,
              attempts,
            };
          }
          if (mapped.isTextOnly) {
            isTextOnly = true;
          }
        }
      } catch {
        // Non-JSON script block
      }
    }

    // OpenGraph fallback for single Threads photo/video when target post matched OG tags
    if (!isTextOnly) {
      const ogVideo =
        html.match(/<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url)?["']/i)?.[1];
      const ogVideoType =
        html.match(/<meta[^>]+property=["']og:video:type["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video:type["']/i)?.[1];
      const ogImage =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
      const ogTitle =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1];
      const ogDesc =
        html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i)?.[1];

      const cleanVid = ogVideo ? decodeHtmlEntities(ogVideo) : undefined;
      const cleanImg = ogImage ? decodeHtmlEntities(ogImage) : undefined;
      const validVid = cleanVid && isRealMediaAssetUrl(cleanVid) ? cleanVid : undefined;
      const validImg = cleanImg && isRealMediaAssetUrl(cleanImg) ? cleanImg : undefined;

      if (validVid || validImg) {
        const authorMatch = ogTitle?.match(/@([a-zA-Z0-9._]+)/);
        const username = authorMatch?.[1] || target.username || 'threads_user';
        const streamMeta = validVid ? inspectStreamMetadata(validVid, undefined, ogVideoType) : undefined;
        const media: ResolvedMedia = {
          id: mediaId || shortcode,
          platform: 'threads',
          sourceUrl: target.canonicalUrl,
          mediaType: 'threads',
          shortcode,
          authorUsername: username,
          caption: ogDesc ? decodeHtmlEntities(ogDesc) : '',
          items: [
            {
              id: `${shortcode}_0`,
              index: 0,
              type: validVid ? 'video' : 'image',
              mediaUrl: validVid || validImg!,
              thumbnailUrl: validImg || validVid!,
            },
          ],
        };
        attempts.push({
          strategy: 'threads_html',
          endpoint: pageUrl,
          status: 'matched',
          httpStatus: res.status,
          hasVideoUrl: Boolean(validVid),
          hasThumbnailUrl: Boolean(validImg),
          note: 'Berhasil melalui tag OpenGraph Threads',
        });
        return {
          media,
          isTextOnly: false,
          sourceStrategy: 'threads_opengraph',
          rawMeta: {
            source: 'threads_opengraph',
            has_og_video: Boolean(validVid),
            has_og_image: Boolean(validImg),
            stream_format: streamMeta?.streamType ?? 'image',
            mime_type: streamMeta?.mimeType ?? null,
          },
          attempts,
        };
      }
    }

    attempts.push({
      strategy: 'threads_html',
      endpoint: pageUrl,
      status: 'empty',
      httpStatus: res.status,
      note: isTextOnly
        ? 'Postingan Threads ditemukan namun hanya berisi teks tanpa foto/video'
        : 'Halaman Threads tidak memuat media valid untuk postingan target',
    });

    if (isTextOnly) break;
  }

  // 2. Threads GraphQL fallback
  if (!isTextOnly && mediaId && mediaId !== '0') {
    const docIds = ['25460088156920903', '7424372820994608', '5587632691339264'];
    for (const docId of docIds) {
      try {
        const body = new URLSearchParams({
          lsd: 'AVqbxe3J_YA',
          variables: JSON.stringify({ postID: mediaId }),
          doc_id: docId,
        });
        const res = await safeFetchWithRedirectCheck('https://www.threads.com/api/graphql', {
          method: 'POST',
          headers: buildHeaders(cookie, {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-IG-App-ID': '238260118697367',
            'X-FB-LSD': 'AVqbxe3J_YA',
            Referer: target.canonicalUrl,
            Accept: '*/*',
          }),
          body: body.toString(),
        });

        if (!res.ok) {
          attempts.push({
            strategy: 'threads_graphql',
            endpoint: `https://www.threads.com/api/graphql (doc_id=${docId})`,
            status: 'error',
            httpStatus: res.status,
            note: `HTTP ${res.status}`,
          });
          continue;
        }

        const ct = res.headers.get('content-type') || '';
        const rawBody = await res.text();
        const cleanedBody = rawBody.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
        let json: Record<string, any> | null = null;
        if (cleanedBody.startsWith('{') || cleanedBody.startsWith('[')) {
          try {
            json = JSON.parse(cleanedBody) as Record<string, any>;
          } catch {
            json = null;
          }
        }

        if (!json) {
          attempts.push({
            strategy: 'threads_graphql',
            endpoint: `https://www.threads.com/api/graphql (doc_id=${docId})`,
            status: 'empty',
            httpStatus: res.status,
            note: `Respons non-JSON (${ct || 'unknown'})`,
          });
          continue;
        }

        const post = findThreadsPostInJson(json, shortcode, mediaId);
        if (post) {
          const mapped = mapThreadsPostToResolved(post, target);
          lastRawMeta = mapped.rawMeta;
          if (mapped.media) {
            attempts.push({
              strategy: 'threads_graphql',
              endpoint: `https://www.threads.com/api/graphql (doc_id=${docId})`,
              status: 'matched',
              httpStatus: res.status,
              hasVideoUrl: mapped.media.items.some((i) => i.type === 'video'),
              hasThumbnailUrl: mapped.media.items.some((i) => Boolean(i.thumbnailUrl)),
              note: 'Berhasil melalui Threads GraphQL',
            });
            return {
              media: mapped.media,
              isTextOnly: false,
              sourceStrategy: 'threads_graphql',
              rawMeta: mapped.rawMeta,
              attempts,
            };
          }
          if (mapped.isTextOnly) isTextOnly = true;
        } else {
          attempts.push({
            strategy: 'threads_graphql',
            endpoint: `https://www.threads.com/api/graphql (doc_id=${docId})`,
            status: 'empty',
            httpStatus: res.status,
            note: 'Postingan target tidak ditemukan dalam respons GraphQL Threads',
          });
        }
      } catch (err) {
        attempts.push({
          strategy: 'threads_graphql',
          endpoint: `https://www.threads.com/api/graphql (doc_id=${docId})`,
          status: 'error',
          note: err instanceof Error ? err.message : 'Request gagal',
        });
      }
    }
  }

  return {
    media: null,
    isTextOnly,
    sourceStrategy: 'none',
    rawMeta: lastRawMeta,
    attempts,
  };
}

export async function resolveInstagramMedia(
  rawUrl: string,
  rawSessionCookie?: string
): Promise<ResolvedMedia> {
  let target = parseInstagramUrl(rawUrl);
  const userCookie = sanitizeSessionCookie(rawSessionCookie);
  const serverCookies = getServerSessionCookies();

  if (target.kind === 'share') {
    target = await resolveShareTarget(target, userCookie || serverCookies[0]);
  }

  if (target.kind === 'threads') {
    const primaryThreads = await resolveThreadsAttempt(target, userCookie);
    if (primaryThreads.media) {
      return {
        ...primaryThreads.media,
        diagnostics: buildResolveDiagnostics({
          rawUrl,
          target,
          sourceStrategy: primaryThreads.sourceStrategy,
          usedSessionCookie: Boolean(userCookie),
          embedUnavailable: false,
          blockMeta: {
            videoBlocked: false,
            copyrightBlocked: false,
            authorUsername: primaryThreads.media.authorUsername,
            hasVideoUrl: primaryThreads.media.items.some((i) => i.type === 'video'),
            hasThumbnailUrl: primaryThreads.media.items.some((i) => Boolean(i.thumbnailUrl)),
            thumbnailUrl: primaryThreads.media.items[0]?.thumbnailUrl,
          },
          attempts: primaryThreads.attempts,
          rawMeta: primaryThreads.rawMeta,
          resolvedMedia: primaryThreads.media,
        }),
      };
    }

    let allAttempts = [...primaryThreads.attempts];
    let textOnly = primaryThreads.isTextOnly;
    let lastRawMeta = primaryThreads.rawMeta;

    if (!textOnly) {
      for (const serverCookie of serverCookies) {
        if (serverCookie === userCookie) continue;
        const retryThreads = await resolveThreadsAttempt(target, serverCookie);
        allAttempts = [...allAttempts, ...retryThreads.attempts];
        lastRawMeta = retryThreads.rawMeta || lastRawMeta;
        if (retryThreads.media) {
          return {
            ...retryThreads.media,
            diagnostics: buildResolveDiagnostics({
              rawUrl,
              target,
              sourceStrategy: `${retryThreads.sourceStrategy} (server_session)`,
              usedSessionCookie: true,
              embedUnavailable: false,
              blockMeta: {
                videoBlocked: false,
                copyrightBlocked: false,
                authorUsername: retryThreads.media.authorUsername,
                hasVideoUrl: retryThreads.media.items.some((i) => i.type === 'video'),
                hasThumbnailUrl: retryThreads.media.items.some((i) => Boolean(i.thumbnailUrl)),
                thumbnailUrl: retryThreads.media.items[0]?.thumbnailUrl,
              },
              attempts: allAttempts,
              rawMeta: retryThreads.rawMeta,
              resolvedMedia: retryThreads.media,
            }),
          };
        }
        if (retryThreads.isTextOnly) {
          textOnly = true;
          break;
        }
      }
    }

    const diagnostics = buildResolveDiagnostics({
      rawUrl,
      target,
      sourceStrategy: 'none',
      usedSessionCookie: Boolean(userCookie || serverCookies.length > 0),
      embedUnavailable: false,
      blockMeta: { videoBlocked: false, copyrightBlocked: false },
      attempts: allAttempts,
      rawMeta: lastRawMeta,
    });

    if (textOnly) {
      throw new InstagramResolveError(
        'Postingan Threads ini hanya berisi teks dan tidak memiliki lampiran foto atau video untuk diunduh.',
        404,
        'NOT_FOUND',
        diagnostics
      );
    }

    throw new InstagramResolveError(
      'Media Threads tidak dapat diambil (kemungkinan postingan dihapus, akun privat, atau dibatasi). Pastikan tautan postingan Threads bersifat publik.',
      401,
      'AUTH_REQUIRED',
      diagnostics
    );
  }

  if (target.kind === 'story' || target.kind === 'highlight') {
    let storyMedia: ResolvedMedia | null = null;
    if (userCookie) {
      storyMedia = await resolveStoryOrHighlight(target, userCookie);
    } else {
      for (const serverCookie of serverCookies) {
        try {
          storyMedia = await resolveStoryOrHighlight(target, serverCookie);
          break;
        } catch {
          // Try next configured server session cookie
        }
      }
      if (!storyMedia) {
        storyMedia = await resolveStoryOrHighlight(target, undefined);
      }
    }

    return {
      ...storyMedia,
      diagnostics: buildResolveDiagnostics({
        rawUrl,
        target,
        sourceStrategy: 'story_api',
        usedSessionCookie: true,
        embedUnavailable: false,
        blockMeta: {
          videoBlocked: false,
          copyrightBlocked: false,
          hasVideoUrl: storyMedia.items.some((i) => i.type === 'video'),
          hasThumbnailUrl: storyMedia.items.some((i) => Boolean(i.thumbnailUrl)),
        },
        attempts: [
          {
            strategy: 'story_api',
            status: 'matched',
            hasVideoUrl: storyMedia.items.some((i) => i.type === 'video'),
            hasThumbnailUrl: storyMedia.items.some((i) => Boolean(i.thumbnailUrl)),
            note: `Berhasil memuat ${storyMedia.items.length} slide Story`,
          },
        ],
      }),
    };
  }

  // Try user-provided session cookie or public endpoints first
  const primaryAttempt = await resolvePostOrReelAttempt(target, userCookie);
  if (primaryAttempt.media) {
    return {
      ...primaryAttempt.media,
      diagnostics: buildResolveDiagnostics({
        rawUrl,
        target,
        sourceStrategy: primaryAttempt.sourceStrategy,
        usedSessionCookie: Boolean(userCookie),
        embedUnavailable: primaryAttempt.embedUnavailable,
        blockMeta: primaryAttempt.blockMeta,
        attempts: primaryAttempt.attempts,
        rawMeta: primaryAttempt.rawMeta,
        resolvedMedia: primaryAttempt.media,
      }),
    };
  }

  // If no user cookie was provided (or public extraction failed), fall back to server session pool
  let anyServerCookieUsed = Boolean(userCookie);
  let lastAttempts = [...primaryAttempt.attempts];
  let lastBlockMeta = primaryAttempt.blockMeta;
  let lastRawMeta = primaryAttempt.rawMeta;

  for (const serverCookie of serverCookies) {
    if (serverCookie === userCookie) continue;
    anyServerCookieUsed = true;
    const serverAttempt = await resolvePostOrReelAttempt(target, serverCookie);
    lastAttempts = [...lastAttempts, ...serverAttempt.attempts];
    lastRawMeta = serverAttempt.rawMeta || lastRawMeta;
    if (serverAttempt.media) {
      return {
        ...serverAttempt.media,
        diagnostics: buildResolveDiagnostics({
          rawUrl,
          target,
          sourceStrategy: `${serverAttempt.sourceStrategy} (server_session)`,
          usedSessionCookie: true,
          embedUnavailable: serverAttempt.embedUnavailable,
          blockMeta: serverAttempt.blockMeta,
          attempts: lastAttempts,
          rawMeta: serverAttempt.rawMeta,
          resolvedMedia: serverAttempt.media,
        }),
      };
    }
  }

  const diagnostics = buildResolveDiagnostics({
    rawUrl,
    target,
    sourceStrategy: 'none',
    usedSessionCookie: anyServerCookieUsed,
    embedUnavailable: primaryAttempt.embedUnavailable,
    blockMeta: lastBlockMeta,
    attempts: lastAttempts,
    rawMeta: lastRawMeta,
  });

  if (!anyServerCookieUsed) {
    const { blockMeta, embedUnavailable } = primaryAttempt;
    if (blockMeta.privateBlocked) {
      const authorPart = blockMeta.authorUsername ? ` oleh @${blockMeta.authorUsername}` : '';
      throw new InstagramResolveError(
        `Reels${authorPart} terdeteksi bersifat privat atau berada di balik dinding login Instagram. Ikuti panduan integrasi Session Cookie agar dapat mengunduh konten ini.`,
        401,
        'AUTH_REQUIRED',
        diagnostics
      );
    }
    if (blockMeta.geoblocked) {
      const authorPart = blockMeta.authorUsername ? ` oleh @${blockMeta.authorUsername}` : '';
      const reasonPart = blockMeta.gatingReason ? ` ("${blockMeta.gatingReason}")` : '';
      throw new InstagramResolveError(
        `Video Reels${authorPart} ini dibatasi wilayah atau usia oleh Instagram${reasonPart}, sehingga aliran video (.mp4) tidak tersedia secara publik tanpa login. Tambahkan Session Cookie di Pengaturan Sesi (dari akun yang dapat memutar video ini di Instagram) untuk mengunduh video lengkapnya.`,
        401,
        'AUTH_REQUIRED',
        diagnostics
      );
    }
    if (blockMeta.copyrightBlocked) {
      const authorPart = blockMeta.authorUsername ? ` oleh @${blockMeta.authorUsername}` : '';
      const musicPart = blockMeta.musicInfo ? ` (${blockMeta.musicInfo})` : '';
      throw new InstagramResolveError(
        `Video Reels${authorPart} ini memakai audio berhak cipta${musicPart} sehingga Instagram menyembunyikan aliran video (.mp4) di pratinjau publik tanpa login (hanya thumbnail yang tersedia). Tambahkan Session Cookie di Pengaturan Sesi untuk mengunduh video MP4 penuh.`,
        401,
        'AUTH_REQUIRED',
        diagnostics
      );
    }
    if (blockMeta.videoBlocked) {
      const authorPart = blockMeta.authorUsername ? ` oleh @${blockMeta.authorUsername}` : '';
      throw new InstagramResolveError(
        `Aliran video (.mp4) untuk Reels${authorPart} tidak disertakan oleh Instagram pada pratinjau publik (hanya thumbnail yang tersedia tanpa login). Tambahkan Session Cookie di Pengaturan Sesi untuk mengambil video lengkapnya.`,
        401,
        'AUTH_REQUIRED',
        diagnostics
      );
    }
    const message = embedUnavailable
      ? 'Media tidak dapat dimuat dari tautan publik (kemungkinan postingan telah dihapus, akun bersifat privat, dibatasi usia/hak cipta audio, atau embed dinonaktifkan). Jika Anda dapat membukanya saat login di Instagram, tambahkan Session Cookie di Pengaturan Sesi.'
      : 'Media tidak dapat diambil secara publik (mungkin akun privat, dibatasi usia, atau sedang dibatasi Instagram). Coba tambahkan Session Cookie opsional di Pengaturan Sesi.';
    throw new InstagramResolveError(message, 401, 'AUTH_REQUIRED', diagnostics);
  }

  throw new InstagramResolveError(
    'Postingan tidak ditemukan atau tautan sudah kedaluwarsa. Pastikan tautan benar dan akun dapat diakses oleh sesi yang aktif.',
    404,
    'NOT_FOUND',
    diagnostics
  );
}

const MOBILE_IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function buildForceStreamProxyUrl(directUrl: string, shortcode?: string, idx = 0): string {
  const filename = sanitizeFilename(`forcestream_${shortcode || 'reel'}_${idx}.mp4`);
  const params = new URLSearchParams({
    url: directUrl,
    filename,
    mode: 'inline',
  });
  return `/api/instagram/proxy?${params.toString()}`;
}

function extractVideoCandidatesFromHtmlPayload(
  html: string,
  sourceTag: string,
  shortcode?: string
): {
  candidates: ForceStreamCandidate[];
  thumbnailUrl?: string;
} {
  const foundUrls: Array<{
    url: string;
    label: string;
    source: string;
    mimeType?: string;
    codecs?: string;
    streamType?: 'hls' | 'dash' | 'mp4' | 'unknown';
  }> = [];
  let thumbnailUrl: string | undefined;

  const ogVideoType = html.match(/<meta[^>]+property="og:video:type"[^>]+content="([^"]+)"/i)?.[1];

  const pushCandidate = (
    raw: string | undefined,
    label: string,
    source: string,
    extra?: { dashManifest?: string; explicitMime?: string; explicitCodec?: string }
  ) => {
    if (!raw) return;
    const cleaned = decodeJsonStringEscapes(decodeHtmlEntities(raw.trim()));
    if (isRealMediaAssetUrl(cleaned)) {
      const meta = inspectStreamMetadata(
        cleaned,
        extra?.dashManifest,
        extra?.explicitMime || ogVideoType,
        extra?.explicitCodec
      );
      foundUrls.push({
        url: cleaned,
        label,
        source,
        mimeType: meta.mimeType,
        codecs: meta.codecs,
        streamType: meta.streamType,
      });
    }
  };

  // 1. Check contextJSON
  const { shortcodeMedia } = extractContextJsonPayload(html);
  if (shortcodeMedia) {
    const dashXml =
      typeof shortcodeMedia.dash_info?.video_dash_manifest === 'string'
        ? shortcodeMedia.dash_info.video_dash_manifest
        : undefined;
    if (typeof shortcodeMedia.video_url === 'string') {
      pushCandidate(shortcodeMedia.video_url, 'Video URL (contextJSON)', `${sourceTag}_context_video`, {
        dashManifest: dashXml,
        explicitCodec: typeof shortcodeMedia.video_codec === 'string' ? shortcodeMedia.video_codec : undefined,
      });
    }
    if (dashXml) {
      const dashUrls = extractDashVideoUrls(dashXml);
      dashUrls.forEach((u, idx) =>
        pushCandidate(u, `DASH Stream #${idx + 1}`, `${sourceTag}_dash_video`, {
          dashManifest: dashXml,
          explicitMime: 'application/dash+xml',
        })
      );
    }
    const rawThumb = shortcodeMedia.display_url || shortcodeMedia.thumbnail_src;
    if (typeof rawThumb === 'string' && isRealMediaAssetUrl(rawThumb)) {
      thumbnailUrl = rawThumb;
    }
  }

  // 2. Check xdt_api__v1__media__shortcode__web_info
  const xdtItems = extractBalancedJsonObject(html, /"xdt_api__v1__media__shortcode__web_info"\s*:/);
  if (Array.isArray(xdtItems?.items) && xdtItems.items[0]) {
    const first = xdtItems.items[0];
    const dashXml = typeof first.video_dash_manifest === 'string' ? first.video_dash_manifest : undefined;
    if (Array.isArray(first.video_versions)) {
      first.video_versions.forEach((v: { url?: string; width?: number; height?: number }, idx: number) => {
        const dims = v.width && v.height ? ` (${v.width}×${v.height})` : '';
        pushCandidate(v.url, `Video Version #${idx + 1}${dims}`, `${sourceTag}_xdt_video`, {
          dashManifest: dashXml,
        });
      });
    }
    if (dashXml) {
      const dashUrls = extractDashVideoUrls(dashXml);
      dashUrls.forEach((u, idx) =>
        pushCandidate(u, `DASH Video #${idx + 1}`, `${sourceTag}_xdt_dash`, {
          dashManifest: dashXml,
          explicitMime: 'application/dash+xml',
        })
      );
    }
    const bestThumb = pickBestCandidate(first.image_versions2?.candidates)?.url;
    if (!thumbnailUrl && bestThumb) thumbnailUrl = bestThumb;
  }

  // 3. Scan common JSON / HTML / Meta stream keys used across Instagram & Meta embeds
  const regexFields: Array<{ regex: RegExp; label: string; source: string }> = [
    { regex: /"playable_url_quality_hd"\s*:\s*"([^"]+)"/gi, label: 'Playable HD', source: `${sourceTag}_playable_hd` },
    { regex: /"playable_url"\s*:\s*"([^"]+)"/gi, label: 'Playable Stream', source: `${sourceTag}_playable` },
    { regex: /"browser_native_hd_url"\s*:\s*"([^"]+)"/gi, label: 'Browser Native HD', source: `${sourceTag}_native_hd` },
    { regex: /"browser_native_sd_url"\s*:\s*"([^"]+)"/gi, label: 'Browser Native SD', source: `${sourceTag}_native_sd` },
    { regex: /"playback_url"\s*:\s*"([^"]+)"/gi, label: 'Playback URL', source: `${sourceTag}_playback` },
    { regex: /"video_url"\s*:\s*"([^"]+)"/gi, label: 'Inline Video URL', source: `${sourceTag}_video_url` },
    { regex: /"hls_playlist_url"\s*:\s*"([^"]+)"/gi, label: 'HLS Playlist', source: `${sourceTag}_hls_playlist` },
    { regex: /<meta[^>]+property="og:video(?::secure_url)?"[^>]+content="([^"]+)"/gi, label: 'OpenGraph Video', source: `${sourceTag}_og_video` },
    { regex: /<video[^>]+src="([^"]+)"/gi, label: 'HTML <video> tag', source: `${sourceTag}_dom_video` },
    { regex: /<source[^>]+src="([^"]+)"/gi, label: 'HTML <source> tag', source: `${sourceTag}_dom_source` },
  ];

  for (const { regex, label, source } of regexFields) {
    for (const match of html.matchAll(regex)) {
      if (match[1]) pushCandidate(match[1], label, source);
    }
  }

  // 4. Raw CDN .mp4 / .m3u8 / .mpd URL sweep inside inline scripts
  const rawStreamMatches = html.matchAll(
    /https?:(?:\\\/\\\/|\/\/)[^"'\s<>\\]*(?:cdninstagram\.com|fbcdn\.net)[^"'\s<>]*?\.(?:mp4|m3u8|mpd)[^"'\s<>]*/gi
  );
  for (const match of rawStreamMatches) {
    if (match[0]) {
      const cleaned = match[0];
      const isHls = /\.m3u8/i.test(cleaned);
      const isDash = /\.mpd/i.test(cleaned);
      pushCandidate(
        cleaned,
        isHls ? 'Raw CDN HLS Stream' : isDash ? 'Raw CDN DASH Manifest' : 'Raw CDN MP4 Stream',
        isHls ? `${sourceTag}_raw_hls` : isDash ? `${sourceTag}_raw_dash` : `${sourceTag}_raw_mp4`
      );
    }
  }

  // Fallback thumbnail sweep
  if (!thumbnailUrl) {
    const thumbMatch =
      html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1] ||
      html.match(/<img[^>]+class="[^"]*EmbeddedMediaImage[^"]*"[^>]+src="([^"]+)"/i)?.[1] ||
      html.match(/"display_url"\s*:\s*"([^"]+)"/i)?.[1];
    if (thumbMatch) {
      const cleaned = decodeJsonStringEscapes(decodeHtmlEntities(thumbMatch));
      if (isRealMediaAssetUrl(cleaned)) thumbnailUrl = cleaned;
    }
  }

  const seen = new Set<string>();
  const candidates: ForceStreamCandidate[] = [];
  for (const item of foundUrls) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    const idx = candidates.length;
    candidates.push({
      id: `fs_${idx}`,
      label: item.label,
      source: item.source,
      directUrl: item.url,
      proxyUrl: buildForceStreamProxyUrl(item.url, shortcode, idx),
      mimeType: item.mimeType,
      codecs: item.codecs,
      streamType: item.streamType,
    });
    if (candidates.length >= 8) break;
  }

  return { candidates, thumbnailUrl };
}

export async function probeForceStreamForReel(
  rawUrl: string,
  rawSessionCookie?: string
): Promise<ForceStreamResult> {
  let target = parseInstagramUrl(rawUrl);
  const userCookie = sanitizeSessionCookie(rawSessionCookie);
  const serverCookies = getServerSessionCookies();
  const activeCookie = userCookie || serverCookies[0];

  if (target.kind === 'share') {
    target = await resolveShareTarget(target, activeCookie);
  }

  const attempts: ResolveAttemptLog[] = [];
  const candidateMap = new Map<string, ForceStreamCandidate>();
  let bestThumbnailUrl: string | undefined;

  const registerCandidates = (list: ForceStreamCandidate[], thumb?: string) => {
    if (!bestThumbnailUrl && thumb) bestThumbnailUrl = thumb;
    for (const c of list) {
      if (!candidateMap.has(c.directUrl)) {
        const idx = candidateMap.size;
        candidateMap.set(c.directUrl, {
          ...c,
          id: `fs_${idx}`,
          proxyUrl: buildForceStreamProxyUrl(c.directUrl, target.shortcode, idx),
        });
      }
    }
  };

  if (target.kind === 'threads') {
    const threadsAttempt = await resolveThreadsAttempt(target, activeCookie).catch(() => null);
    if (threadsAttempt) {
      attempts.push(...threadsAttempt.attempts);
      if (threadsAttempt.media) {
        const tCandidates: ForceStreamCandidate[] = [];
        for (const item of threadsAttempt.media.items) {
          if (item.type === 'video' && isRealMediaAssetUrl(item.mediaUrl)) {
            tCandidates.push({
              id: `threads_${tCandidates.length}`,
              label: 'Threads Video Stream',
              source: threadsAttempt.sourceStrategy || 'threads_html',
              directUrl: item.mediaUrl,
              proxyUrl: buildForceStreamProxyUrl(item.mediaUrl, target.shortcode, tCandidates.length),
            });
          }
          if (!bestThumbnailUrl && item.thumbnailUrl && isRealMediaAssetUrl(item.thumbnailUrl)) {
            bestThumbnailUrl = item.thumbnailUrl;
          }
        }
        registerCandidates(tCandidates, bestThumbnailUrl);
      }
    }
  } else if (target.shortcode) {
    // 1. Authenticated / session pool API v1 probe if any cookie is present
    if (activeCookie) {
      const apiRes = await tryApiV1MediaInfo(target, activeCookie, attempts).catch(() => null);
      if (apiRes?.media) {
        const apiCandidates: ForceStreamCandidate[] = [];
        for (const item of apiRes.media.items) {
          if (item.type === 'video' && isRealMediaAssetUrl(item.mediaUrl)) {
            apiCandidates.push({
              id: `api_${apiCandidates.length}`,
              label: 'API v1 Video Stream',
              source: 'api_v1_force',
              directUrl: item.mediaUrl,
              proxyUrl: buildForceStreamProxyUrl(item.mediaUrl, target.shortcode, apiCandidates.length),
            });
          }
          if (!bestThumbnailUrl && item.thumbnailUrl && isRealMediaAssetUrl(item.thumbnailUrl)) {
            bestThumbnailUrl = item.thumbnailUrl;
          }
        }
        registerCandidates(apiCandidates, bestThumbnailUrl);
      }
    }

    // 2. Alternative mobile, SSR, and desktop HTML/Embed probes
    const probeConfigs: Array<{
      url: string;
      ua: string;
      tag: string;
      strategy: ResolveAttemptLog['strategy'];
    }> = [
      {
        url: `https://www.instagram.com/reel/${target.shortcode}/embed/`,
        ua: MOBILE_IOS_UA,
        tag: 'mobile_embed',
        strategy: 'embed_desktop',
      },
      {
        url: `https://www.instagram.com/reel/${target.shortcode}/embed/captioned/`,
        ua: MOBILE_IOS_UA,
        tag: 'mobile_embed_captioned',
        strategy: 'embed_desktop',
      },
      {
        url: `https://www.instagram.com/reel/${target.shortcode}/embed/`,
        ua: EMBED_SSR_UA,
        tag: 'ssr_embed',
        strategy: 'embed_ssr',
      },
      {
        url: `https://www.instagram.com/reel/${target.shortcode}/`,
        ua: MOBILE_IOS_UA,
        tag: 'mobile_reel_page',
        strategy: 'direct_html',
      },
    ];

    for (const cfg of probeConfigs) {
      if (candidateMap.size > 0) break;
      const res = await safeFetchWithRedirectCheck(cfg.url, {
        headers: {
          'User-Agent': cfg.ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
          Referer: 'https://www.instagram.com/',
          ...(activeCookie ? { Cookie: activeCookie } : {}),
        },
        timeoutMs: 12000,
      }).catch(() => null);

      if (!res?.ok) {
        attempts.push({
          strategy: cfg.strategy,
          endpoint: `${cfg.url} [${cfg.tag}]`,
          status: 'error',
          httpStatus: res?.status,
          note: res ? `HTTP ${res.status}` : 'Koneksi gagal',
        });
        continue;
      }

      const html = await res.text();
      const extracted = extractVideoCandidatesFromHtmlPayload(html, cfg.tag, target.shortcode);
      registerCandidates(extracted.candidates, extracted.thumbnailUrl);

      attempts.push({
        strategy: cfg.strategy,
        endpoint: `${cfg.url} [${cfg.tag}]`,
        status: extracted.candidates.length > 0 ? 'matched' : 'empty',
        httpStatus: res.status,
        hasVideoUrl: extracted.candidates.length > 0,
        hasThumbnailUrl: Boolean(extracted.thumbnailUrl || bestThumbnailUrl),
        note:
          extracted.candidates.length > 0
            ? `Ditemukan ${extracted.candidates.length} kandidat stream video`
            : 'Tidak ditemukan aliran .mp4 pada respons HTML/JSON',
      });
    }

    // 3. Final GraphQL fallback probe if still empty
    if (candidateMap.size === 0) {
      const gql = await tryPublicGraphQL(target, activeCookie, attempts).catch(() => null);
      if (gql?.media) {
        for (const item of gql.media.items) {
          if (item.type === 'video' && isRealMediaAssetUrl(item.mediaUrl)) {
            registerCandidates([
              {
                id: 'gql_0',
                label: 'GraphQL Video Stream',
                source: 'graphql_force',
                directUrl: item.mediaUrl,
                proxyUrl: buildForceStreamProxyUrl(item.mediaUrl, target.shortcode, candidateMap.size),
              },
            ]);
          }
          if (!bestThumbnailUrl && item.thumbnailUrl && isRealMediaAssetUrl(item.thumbnailUrl)) {
            bestThumbnailUrl = item.thumbnailUrl;
          }
        }
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  return {
    found: candidates.length > 0,
    shortcode: target.shortcode,
    canonicalUrl: target.canonicalUrl,
    thumbnailUrl: bestThumbnailUrl,
    candidates,
    attempts,
    note:
      candidates.length > 0
        ? `Force Stream menemukan ${candidates.length} sumber stream video untuk diuji di pemutar <video> browser.`
        : 'Force Stream telah memindai seluruh endpoint embed, mobile HTML, dan GraphQL, namun Instagram tidak menyertakan file stream .mp4 pada respons publik.',
  };
}
