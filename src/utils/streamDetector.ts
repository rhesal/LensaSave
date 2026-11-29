import type { ForceStreamCandidate, MediaItem, ResolveDiagnostics } from '../types/instagram';

export type DetectedStreamFormat = 'hls' | 'dash' | 'mp4' | 'thumbnail_only';

export interface VideoStreamDetectionResult {
  format: DetectedStreamFormat;
  streamTypeLabel: 'HLS (m3u8)' | 'DASH (mpd)' | 'Progresif MP4' | 'Thumbnail Only (Image)';
  streamKind: DetectedStreamFormat;
  mimeType: string;
  codecs: string;
  browserSupport: string;
  requiresSpecialPlayer: boolean;
  qualityStatusLabel: string;
  specialPlayerReason: string;
  failureCause: string;
  detectionSource: string;
}

export function testBrowserCodecSupport(mimeType?: string, codecs?: string): {
  summary: string;
  canPlayNative: '' | 'maybe' | 'probably';
  mseSupported: boolean;
} {
  if (typeof document === 'undefined' || !mimeType) {
    return {
      summary: 'Tidak dapat diuji (tanpa MIME video)',
      canPlayNative: '',
      mseSupported: false,
    };
  }
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.startsWith('image/')) {
    return {
      summary: 'Bukan aliran video (hanya aset gambar)',
      canPlayNative: '',
      mseSupported: false,
    };
  }

  const fullType = codecs ? `${mimeType}; codecs="${codecs}"` : mimeType;
  try {
    const videoEl = document.createElement('video');
    const nativeWithCodec = codecs ? videoEl.canPlayType(fullType) : '';
    const nativeBase = videoEl.canPlayType(mimeType);
    const canPlayNative = nativeWithCodec || nativeBase;
    const mseSupported =
      typeof window !== 'undefined' &&
      'MediaSource' in window &&
      typeof MediaSource.isTypeSupported === 'function'
        ? MediaSource.isTypeSupported(fullType) || MediaSource.isTypeSupported(mimeType)
        : false;

    if (canPlayNative === 'probably') {
      return {
        summary: `Didukung penuh (<video>: probably${mseSupported ? ' · MSE OK' : ''})`,
        canPlayNative,
        mseSupported,
      };
    }
    if (canPlayNative === 'maybe') {
      return {
        summary: `Didukung parsial (<video>: maybe${mseSupported ? ' · MSE OK' : ''})`,
        canPlayNative,
        mseSupported,
      };
    }
    if (mseSupported) {
      return {
        summary: 'Didukung via MSE (membutuhkan pemutar khusus DASH/HLS)',
        canPlayNative,
        mseSupported,
      };
    }
    return {
      summary: 'Tidak didukung langsung oleh tag <video> standar browser ini',
      canPlayNative,
      mseSupported,
    };
  } catch {
    return {
      summary: 'Pemeriksaan codec tidak tersedia',
      canPlayNative: '',
      mseSupported: false,
    };
  }
}

export function detectVideoStreamFormat(params: {
  diagnostics?: ResolveDiagnostics;
  candidates?: ForceStreamCandidate[];
  activeCandidate?: ForceStreamCandidate | null;
  activeItem?: MediaItem | null;
  probedContentType?: string | null;
  rawPayload?: unknown;
  playbackFailed?: boolean;
}): VideoStreamDetectionResult {
  const {
    diagnostics,
    candidates = [],
    activeCandidate,
    activeItem,
    probedContentType,
    rawPayload,
    playbackFailed = false,
  } = params;

  const rawMeta =
    (diagnostics?.rawServerMeta as Record<string, unknown> | undefined) ||
    ((rawPayload as Record<string, unknown> | undefined)?.diagnostics as ResolveDiagnostics | undefined)
      ?.rawServerMeta;

  const candidateUrls = [
    activeCandidate?.directUrl,
    ...candidates.map((c) => c.directUrl),
    activeItem?.mediaUrl,
    typeof rawMeta?.video_url === 'string' ? rawMeta.video_url : undefined,
    typeof rawMeta?.playable_url === 'string' ? rawMeta.playable_url : undefined,
  ].filter((u): u is string => Boolean(u));

  const rawMetaStreamFormat =
    typeof rawMeta?.stream_format === 'string' ? rawMeta.stream_format.toLowerCase() : '';
  const rawMetaMime =
    typeof rawMeta?.mime_type === 'string'
      ? rawMeta.mime_type
      : typeof rawMeta?.og_video_type === 'string'
        ? rawMeta.og_video_type
        : undefined;
  const rawMetaCodecs =
    typeof rawMeta?.codecs === 'string'
      ? rawMeta.codecs
      : typeof rawMeta?.video_codec === 'string'
        ? rawMeta.video_codec
        : undefined;
  const hasDashManifest = Boolean(rawMeta?.has_dash_manifest || rawMeta?.video_dash_manifest);

  const detectedMime =
    activeCandidate?.mimeType ||
    activeItem?.mimeType ||
    (probedContentType && !probedContentType.startsWith('image/') ? probedContentType : undefined) ||
    rawMetaMime ||
    probedContentType ||
    undefined;

  const detectedCodecs = activeCandidate?.codecs || activeItem?.codecs || rawMetaCodecs;

  const urlHasHls = candidateUrls.some(
    (u) => /\.m3u8(\?|$|#)/i.test(u) || /hls_playlist/i.test(u) || /[?&]format=hls/i.test(u)
  );
  const urlHasDash = candidateUrls.some(
    (u) => /\.mpd(\?|$|#)/i.test(u) || /[?&]format=mpd/i.test(u)
  );
  const urlHasMp4 = candidateUrls.some(
    (u) => /\.mp4(\?|$|#)/i.test(u) || /[?&]mime_type=video_mp4/i.test(u)
  );

  const mimeIsHls = Boolean(detectedMime && /mpegurl|m3u8/i.test(detectedMime));
  const mimeIsDash = Boolean(detectedMime && /dash\+xml/i.test(detectedMime));
  const mimeIsMp4 = Boolean(detectedMime && /video\/mp4/i.test(detectedMime));

  const isHls =
    activeCandidate?.streamType === 'hls' ||
    activeItem?.streamType === 'hls' ||
    urlHasHls ||
    mimeIsHls ||
    (!urlHasMp4 && !mimeIsMp4 && rawMetaStreamFormat === 'hls') ||
    candidates.some((c) => /hls/i.test(c.source));

  const isDash =
    !isHls &&
    (activeCandidate?.streamType === 'dash' ||
      activeItem?.streamType === 'dash' ||
      urlHasDash ||
      mimeIsDash ||
      (!urlHasMp4 && !mimeIsMp4 && (rawMetaStreamFormat === 'dash' || hasDashManifest)) ||
      (!urlHasMp4 && candidates.some((c) => /_dash/i.test(c.source))));

  const isMp4 =
    !isHls &&
    !isDash &&
    (activeCandidate?.streamType === 'mp4' ||
      activeItem?.streamType === 'mp4' ||
      activeItem?.type === 'video' ||
      urlHasMp4 ||
      mimeIsMp4 ||
      rawMetaStreamFormat === 'mp4' ||
      candidates.some((c) => !/image/i.test(c.source) && Boolean(c.directUrl)));

  if (isHls) {
    const mime = detectedMime || 'application/vnd.apple.mpegurl';
    const codecs = detectedCodecs || 'avc1 / mp4a (adaptive HLS playlist)';
    const probe = testBrowserCodecSupport(mime, detectedCodecs);
    return {
      format: 'hls',
      streamTypeLabel: 'HLS (m3u8)',
      streamKind: 'hls',
      mimeType: mime,
      codecs,
      browserSupport: probe.summary,
      requiresSpecialPlayer: true,
      qualityStatusLabel: probe.canPlayNative
        ? 'HLS Adaptif (m3u8) · Dukungan Safari Asli / Pemutar HLS di browser lain'
        : 'HLS Adaptif (m3u8) · Memerlukan Pemutar Khusus (HLS.js / VLC)',
      specialPlayerReason:
        'Stream berupa playlist adaptif HLS (.m3u8). Sebagian besar browser (selain Safari) memerlukan parser MSE/HLS atau pemutar eksternal.',
      failureCause:
        'Stream berupa playlist adaptif HLS (.m3u8). Browser desktop di luar Safari tidak memutar manifest .m3u8 langsung lewat tag <video src> standar tanpa parser MSE/HLS.',
      detectionSource: urlHasHls
        ? 'URL .m3u8'
        : mimeIsHls
          ? 'Header Content-Type'
          : 'Metadata Ekstraksi',
    };
  }

  if (isDash) {
    const mime = detectedMime || 'application/dash+xml';
    const codecs = detectedCodecs || 'avc1 / mp4a (DASH split video+audio)';
    const probe = testBrowserCodecSupport(mime, detectedCodecs);
    return {
      format: 'dash',
      streamTypeLabel: 'DASH (mpd)',
      streamKind: 'dash',
      mimeType: mime,
      codecs,
      browserSupport: probe.summary,
      requiresSpecialPlayer: true,
      qualityStatusLabel: 'MPEG-DASH (mpd) · Memerlukan Pemutar Khusus (dash.js / MSE)',
      specialPlayerReason:
        'Stream memakai manifest MPEG-DASH (.mpd) dengan segmen video & audio terpisah sehingga membutuhkan demuxer DASH/MSE.',
      failureCause:
        'Stream memakai manifest MPEG-DASH (.mpd / video_dash_manifest) yang memisahkan trek video & audio sehingga tidak bisa dimuat langsung oleh tag <video> standar tanpa demuxer DASH.',
      detectionSource: urlHasDash
        ? 'URL .mpd'
        : mimeIsDash
          ? 'Header Content-Type'
          : 'Manifest DASH',
    };
  }

  if (isMp4) {
    const mime = detectedMime || 'video/mp4';
    const codecs = detectedCodecs || 'avc1.64001f / mp4a.40.2 (progresif MP4)';
    const probe = testBrowserCodecSupport(mime, detectedCodecs);
    const hasExplicitUnsupportedCodec = Boolean(detectedCodecs && probe.canPlayNative === '');
    const requiresSpecialPlayer = hasExplicitUnsupportedCodec || playbackFailed;

    return {
      format: 'mp4',
      streamTypeLabel: 'Progresif MP4',
      streamKind: 'mp4',
      mimeType: mime,
      codecs,
      browserSupport: probe.summary,
      requiresSpecialPlayer,
      qualityStatusLabel: requiresSpecialPlayer
        ? hasExplicitUnsupportedCodec
          ? `Progresif MP4 (${detectedCodecs}) · Codec Khusus / Pemutar Eksternal`
          : 'Progresif MP4 · Gagal di Pemutar Standar (Coba Force Stream / Unduh)'
        : 'Progresif MP4 · Siap di Pemutar Standar Browser',
      specialPlayerReason: hasExplicitUnsupportedCodec
        ? `Video berformat MP4 progresif dengan codec (${detectedCodecs}) yang tidak didekode langsung oleh browser ini.`
        : 'Pemutar browser gagal memuat aliran MP4 secara langsung; coba Force Stream atau unduh file MP4 untuk diputar secara lokal.',
      failureCause:
        'Aliran teridentifikasi sebagai Progresif MP4. Jika pemutaran tetap gagal, kemungkinan token CDN kedaluwarsa, header ditolak, atau codec (mis. HEVC/AV1) tidak didukung browser.',
      detectionSource: mimeIsMp4
        ? 'Header Content-Type'
        : urlHasMp4
          ? 'URL .mp4'
          : 'Metadata Ekstraksi',
    };
  }

  const posterMime =
    (probedContentType && probedContentType.startsWith('image/') ? probedContentType : null) ||
    (activeItem?.type === 'image' ? 'image/jpeg' : null) ||
    (diagnostics?.hasThumbnailUrl ? 'image/jpeg (Poster OG/Embed)' : 'Tidak terdeteksi');

  const hasGeoOrCopyright = Boolean(
    diagnostics?.copyrightBlocked ||
      diagnostics?.attempts?.some((a) => a.note?.includes('geoblock_required'))
  );

  return {
    format: 'thumbnail_only',
    streamTypeLabel: 'Thumbnail Only (Image)',
    streamKind: 'thumbnail_only',
    mimeType: posterMime,
    codecs: 'Tidak ada trek video (hanya aset gambar statis)',
    browserSupport: 'Tidak ada URL stream HLS (m3u8), DASH (mpd), atau Progresif MP4',
    requiresSpecialPlayer: false,
    qualityStatusLabel: 'Thumbnail Gambar (Tanpa Stream Video)',
    specialPlayerReason: '',
    failureCause: hasGeoOrCopyright
      ? 'Instagram membatasi Reels ini (hak cipta audio atau pembatasan wilayah/usia) sehingga tidak menyertakan URL HLS (m3u8), DASH (mpd), maupun Progresif MP4 pada respons publik.'
      : 'Payload publik Instagram hanya mengembalikan thumbnail gambar tanpa URL stream HLS (m3u8), DASH (mpd), atau Progresif MP4. Gunakan Session Cookie untuk mengambil stream MP4 penuh.',
    detectionSource: 'Fallback Poster',
  };
}
