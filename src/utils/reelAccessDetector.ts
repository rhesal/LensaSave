import type {
  ReelAccessStatus,
  ResolveApiError,
  ResolveDiagnostics,
  ResolvedMedia,
} from '../types/instagram';

export type CookieGuideMethod = 'android_browser' | 'android_inspect' | 'desktop_inspect';

export interface ReelAccessDetectionResult {
  isReel: boolean;
  status: ReelAccessStatus;
  isPrivateOrRestricted: boolean;
  metadataLoadFailed: boolean;
  shouldRedirectToCookieTutorial: boolean;
  reason: string;
  suggestedGuideMethod: CookieGuideMethod;
}

export function detectSuggestedGuideMethod(): CookieGuideMethod {
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '')) {
    return 'android_browser';
  }
  return 'desktop_inspect';
}

export function isReelTarget(params: {
  url?: string;
  diagnostics?: ResolveDiagnostics;
  media?: ResolvedMedia | null;
}): boolean {
  const { url, diagnostics, media } = params;
  if (media?.mediaType === 'reel') return true;
  if (diagnostics?.kind === 'reel') return true;
  const candidateUrls = [url, media?.sourceUrl, diagnostics?.requestedUrl, diagnostics?.canonicalUrl].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  return candidateUrls.some((candidate) => /instagram\.com\/(?:[^/]+\/)?reels?\//i.test(candidate) || /\/reels?\//i.test(candidate));
}

const PRIVATE_SIGNAL_REGEX =
  /\b(privat|private|accounts\/login|login|belum masuk|harus masuk|ikuti akun|follow this account)\b/i;

const RESTRICTED_SIGNAL_REGEX =
  /\b(dibatasi|terbatas|restricted|geoblock|wilayah|usia|18\+|age[- ]?gated|hak cipta|copyright|embedUnavailable|dinonaktifkan|disembunyikan|diblokir)\b/i;

export function detectRestrictedOrPrivateReel(params: {
  url?: string;
  error?: ResolveApiError | null;
  media?: ResolvedMedia | null;
  httpStatus?: number | null;
  hasActiveSession?: boolean;
}): ReelAccessDetectionResult {
  const { url, error, media, httpStatus, hasActiveSession = false } = params;
  const diagnostics = error?.diagnostics || media?.diagnostics;
  const isReel = isReelTarget({ url, diagnostics, media });
  const suggestedGuideMethod = detectSuggestedGuideMethod();

  if (!isReel) {
    return {
      isReel: false,
      status: 'public',
      isPrivateOrRestricted: false,
      metadataLoadFailed: false,
      shouldRedirectToCookieTutorial: false,
      reason: 'Konten bukan merupakan tautan Reels Instagram.',
      suggestedGuideMethod,
    };
  }

  const hasValidVideoItem = Boolean(
    media?.items?.some((item) => item.type === 'video' && Boolean(item.mediaUrl))
  );

  const metadataLoadFailed = Boolean(
    (error && error.code !== 'INVALID_URL') ||
      (media && (!media.items?.length || !hasValidVideoItem || diagnostics?.hasVideoUrl === false))
  );

  const combinedText = [
    error?.error,
    diagnostics?.accessReason,
    ...(diagnostics?.attempts || []).map((a) => `${a.status} ${a.note || ''}`),
  ]
    .filter(Boolean)
    .join(' ');

  let status: ReelAccessStatus = 'public';
  let reason =
    diagnostics?.accessReason || 'Reels terdeteksi dapat diakses secara publik.';

  if (diagnostics?.accessStatus === 'private') {
    status = 'private';
    reason =
      diagnostics.accessReason ||
      'Akun atau Reels ini terdeteksi bersifat privat sehingga metadata tidak dapat dimuat tanpa sesi login.';
  } else if (diagnostics?.accessStatus === 'restricted') {
    status = 'restricted';
    reason =
      diagnostics.accessReason ||
      'Reels ini terdeteksi dibatasi oleh Instagram (wilayah, usia, atau hak cipta audio) sehingga memerlukan Session Cookie.';
  } else if (PRIVATE_SIGNAL_REGEX.test(combinedText)) {
    status = 'private';
    reason =
      'Reels terdeteksi berasal dari akun privat atau dibatasi oleh dinding login Instagram.';
  } else if (
    diagnostics?.copyrightBlocked ||
    diagnostics?.videoBlocked ||
    diagnostics?.embedUnavailable ||
    RESTRICTED_SIGNAL_REGEX.test(combinedText) ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    error?.code === 'AUTH_REQUIRED'
  ) {
    status = 'restricted';
    if (diagnostics?.copyrightBlocked) {
      reason =
        'Reels menggunakan audio berhak cipta sehingga aliran video dibatasi oleh Instagram tanpa login.';
    } else if (diagnostics?.videoBlocked) {
      reason =
        'Aliran video Reels dibatasi pada akses publik (hanya thumbnail yang tersedia tanpa Session Cookie).';
    } else if (diagnostics?.embedUnavailable) {
      reason =
        'Halaman embed Reels tidak tersedia secara publik (kemungkinan akun privat, dibatasi usia/wilayah, atau embed dimatikan).';
    } else {
      reason =
        'Instagram membatasi akses metadata penuh untuk Reels ini pada sesi publik.';
    }
  } else if (metadataLoadFailed) {
    status = 'restricted';
    reason =
      error?.error ||
      'Metadata video Reels gagal dimuat secara penuh. Diperlukan integrasi Session Cookie Instagram untuk autentikasi.';
  }

  const isPrivateOrRestricted = status === 'private' || status === 'restricted';

  // Auto-redirect whenever a Reel is classified as private/restricted and metadata failed to load.
  // If user already supplied a session cookie and it still hit AUTH_REQUIRED / private / restricted,
  // still direct them to the tutorial so they can refresh an expired or insufficient cookie.
  const shouldRedirectToCookieTutorial =
    isReel &&
    isPrivateOrRestricted &&
    metadataLoadFailed &&
    (!hasActiveSession || error?.code === 'AUTH_REQUIRED' || diagnostics?.hasVideoUrl === false);

  return {
    isReel,
    status,
    isPrivateOrRestricted,
    metadataLoadFailed,
    shouldRedirectToCookieTutorial,
    reason,
    suggestedGuideMethod,
  };
}
