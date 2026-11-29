import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  Archive,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  Music,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  User,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ForceStreamCandidate,
  ForceStreamResult,
  MediaItem,
  ResolveApiError,
  ResolveDiagnostics,
  ResolvedMedia,
} from '../types/instagram';
import { extractValidInstagramUrl, isThreadsUrl } from '../utils/instagramUrl';
import {
  buildCssFilterString,
  buildProxyUrl,
  downloadCarouselAsZip,
  downloadCarouselIndividually,
  downloadMediaWithFormat,
  extractAndDownloadAudio,
  isWebmEncodingSupported,
  type ExportFormat,
  type ImageExportFormat,
  type VideoExportFormat,
} from '../utils/audioExtractor';
import { DownloadProgressBar, type DownloadProgressState } from './DownloadProgressBar';
import {
  detectVideoStreamFormat,
  type VideoStreamDetectionResult,
} from '../utils/streamDetector';
import type { ReelAccessDetectionResult } from '../utils/reelAccessDetector';

interface MediaStageProps {
  media: ResolvedMedia | null;
  isLoading: boolean;
  error: ResolveApiError | null;
  targetUrl?: string;
  sessionCookie?: string;
  rawServerPayload?: unknown;
  resolveHttpStatus?: number | null;
  reelAccessDetection?: ReelAccessDetectionResult | null;
  onRetry: () => void;
  onOpenSessionModal: () => void;
  onOpenCookieTutorial?: () => void;
  onNotify: (msg: string) => void;
}

export type ReelStreamAnalysis = VideoStreamDetectionResult;

function getStreamPillTag(analysis: VideoStreamDetectionResult): {
  label: 'HLS' | 'DASH' | 'Progressive' | 'Thumbnail Only';
  detail: string;
  toneClass: string;
} {
  switch (analysis.streamKind) {
    case 'hls':
      return {
        label: 'HLS',
        detail: 'm3u8',
        toneClass:
          'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300',
      };
    case 'dash':
      return {
        label: 'DASH',
        detail: 'mpd',
        toneClass:
          'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300',
      };
    case 'mp4':
      return {
        label: 'Progressive',
        detail: 'MP4',
        toneClass: analysis.requiresSpecialPlayer
          ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300'
          : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300',
      };
    default:
      return {
        label: 'Thumbnail Only',
        detail: 'Image',
        toneClass:
          'border-[#E4E4E7] bg-white text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]',
      };
  }
}

interface VideoStreamDiagnosticPanelProps {
  analysis: VideoStreamDetectionResult;
  isPreviewFailed?: boolean;
}

const VideoStreamDiagnosticPanel: React.FC<VideoStreamDiagnosticPanelProps> = ({
  analysis,
  isPreviewFailed = false,
}) => {
  const pill = getStreamPillTag(analysis);
  const previewExplanation =
    analysis.streamKind === 'mp4' && !analysis.requiresSpecialPlayer && !isPreviewFailed
      ? 'Aliran terdeteksi sebagai Progressive MP4 yang didukung langsung oleh pemutar <video> HTML5 standar di browser.'
      : analysis.failureCause;

  return (
    <div
      aria-label="Panel diagnostik stream video"
      className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-3 text-xs dark:border-[#27272A] dark:bg-[#09090B]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-[#09090B] dark:text-[#FAFAFA]">
          <Activity className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
          <span>Diagnostik Stream Video</span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono-tabular font-semibold ${pill.toneClass}`}
        >
          <span>{pill.label}</span>
          <span className="opacity-70">· {pill.detail}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-tabular">
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-2.5 dark:border-[#27272A] dark:bg-[#121216]">
          <p className="text-[10px] text-[#71717A]">MIME Type</p>
          <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] break-all">
            {analysis.mimeType}
          </p>
        </div>
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-2.5 dark:border-[#27272A] dark:bg-[#121216]">
          <p className="text-[10px] text-[#71717A]">Codec Terdeteksi</p>
          <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] break-all">
            {analysis.codecs}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E4E7] bg-white p-2.5 space-y-1.5 dark:border-[#27272A] dark:bg-[#121216]">
        <p className="text-[11px] font-mono-tabular text-[#52525B] dark:text-[#A1A1AA]">
          <span className="text-[#71717A]">Dukungan Browser: </span>
          <span className="text-[#09090B] dark:text-[#FAFAFA]">{analysis.browserSupport}</span>
        </p>
        <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
          {previewExplanation}
        </p>
      </div>
    </div>
  );
};

interface SkeletonShimmerBlockProps {
  className?: string;
}

const SkeletonShimmerBlock: React.FC<SkeletonShimmerBlockProps> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`relative overflow-hidden bg-[#F4F4F5] dark:bg-[#1A1A20] ${className}`}
  >
    <div className="animate-skeleton-shimmer pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/75 to-transparent dark:via-white/[0.07]" />
  </div>
);

const LOADING_SKELETON_STEPS = [
  'Menghubungkan & membaca metadata tautan...',
  'Mendeteksi tipe media, resolusi & format stream...',
  'Menyiapkan pratinjau studio beresolusi penuh...',
];

const MediaStageSkeleton: React.FC = () => {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % LOADING_SKELETON_STEPS.length);
    }, 1150);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <motion.section
      key="stage-loading"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-6xl px-3 pb-12 sm:px-6"
      aria-live="polite"
      aria-busy="true"
      aria-label="Memuat pratinjau media"
    >
      <div className="relative overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-6 dark:border-[#27272A] dark:bg-[#121216] shadow-sm">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-[#F4F4F5] dark:bg-[#1A1A20]"
        >
          <div className="animate-studio-indeterminate h-full w-1/3 bg-[#09090B] dark:bg-[#FAFAFA]" />
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3 dark:border-[#27272A]">
          <div className="flex items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#09090B] dark:text-[#FAFAFA]" aria-hidden="true" />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`loading_step_${stepIndex}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="font-medium text-[#09090B] dark:text-[#FAFAFA]"
              >
                {LOADING_SKELETON_STEPS[stepIndex]}
              </motion.span>
            </AnimatePresence>
          </div>
          <span className="font-mono-tabular text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            Memproses pratinjau
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8 lg:items-start">
          {/* Left Column Skeleton: Studio Viewport + Toolbar + Adjustments + Filmstrip */}
          <div className="lg:col-span-7 space-y-4">
            <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#09090B]">
              <div className="relative aspect-[4/3] w-full flex items-center justify-center p-6">
                <SkeletonShimmerBlock className="absolute inset-0" />
                <div className="relative z-10 flex flex-col items-center gap-2.5 text-[#71717A] dark:text-[#71717A]">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white/80 dark:border-[#27272A] dark:bg-[#121216]/80">
                    <ImageIcon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <SkeletonShimmerBlock className="h-3 w-36 rounded-md" />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-[#E4E4E7] bg-white px-3.5 py-2.5 dark:border-[#27272A] dark:bg-[#121216]">
                <SkeletonShimmerBlock className="h-7 w-32 rounded-lg" />
                <div className="flex items-center gap-2">
                  <SkeletonShimmerBlock className="h-7 w-7 rounded-lg" />
                  <SkeletonShimmerBlock className="h-2.5 w-24 rounded-full" />
                  <SkeletonShimmerBlock className="h-7 w-7 rounded-lg" />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-3 dark:border-[#27272A] dark:bg-[#09090B]">
              <div className="flex items-center justify-between">
                <SkeletonShimmerBlock className="h-3.5 w-44 rounded" />
                <SkeletonShimmerBlock className="h-3.5 w-14 rounded" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <SkeletonShimmerBlock className="h-3 w-24 rounded" />
                  <SkeletonShimmerBlock className="h-2.5 w-full rounded-full" />
                </div>
                <div className="space-y-2">
                  <SkeletonShimmerBlock className="h-3 w-20 rounded" />
                  <SkeletonShimmerBlock className="h-2.5 w-full rounded-full" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <SkeletonShimmerBlock key={`skel_thumb_${idx}`} className="aspect-square rounded-lg" />
              ))}
            </div>
          </div>

          {/* Right Column Skeleton: Metadata Context + Selectors + Actions */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-4 dark:border-[#27272A] dark:bg-[#09090B]">
                <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3 dark:border-[#27272A]">
                  <SkeletonShimmerBlock className="h-4 w-48 rounded" />
                  <SkeletonShimmerBlock className="h-5 w-20 rounded-md" />
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <SkeletonShimmerBlock className="h-3.5 w-24 rounded" />
                    <SkeletonShimmerBlock className="h-3.5 w-32 rounded" />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <SkeletonShimmerBlock className="h-3.5 w-24 rounded" />
                    <SkeletonShimmerBlock className="h-3.5 w-36 rounded" />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <SkeletonShimmerBlock className="h-3.5 w-20 rounded" />
                    <SkeletonShimmerBlock className="h-3.5 w-24 rounded" />
                  </div>
                </div>

                <div className="border-t border-[#E4E4E7] pt-3 space-y-2 dark:border-[#27272A]">
                  <SkeletonShimmerBlock className="h-3.5 w-24 rounded" />
                  <div className="rounded-lg border border-[#E4E4E7] bg-white p-3 space-y-2 dark:border-[#27272A] dark:bg-[#121216]">
                    <SkeletonShimmerBlock className="h-3 w-full rounded" />
                    <SkeletonShimmerBlock className="h-3 w-5/6 rounded" />
                    <SkeletonShimmerBlock className="h-3 w-2/3 rounded" />
                  </div>
                </div>
              </div>

              <SkeletonShimmerBlock className="h-11 w-full rounded-xl" />
            </div>

            <div className="space-y-4 border-t border-[#E4E4E7] pt-5 dark:border-[#27272A]">
              <div className="space-y-2">
                <SkeletonShimmerBlock className="h-3.5 w-28 rounded" />
                <div className="flex gap-2">
                  <SkeletonShimmerBlock className="h-9 w-28 rounded-lg" />
                  <SkeletonShimmerBlock className="h-9 w-24 rounded-lg" />
                </div>
              </div>

              <div className="space-y-2">
                <SkeletonShimmerBlock className="h-3.5 w-28 rounded" />
                <SkeletonShimmerBlock className="h-10 w-52 rounded-xl" />
              </div>

              <div className="space-y-2.5 pt-1">
                <SkeletonShimmerBlock className="h-12 w-full rounded-xl" />
                <SkeletonShimmerBlock className="h-11 w-full rounded-xl" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
};

interface PayloadDiagnosticsPanelProps {
  diagnostics?: ResolveDiagnostics;
  rawPayload: unknown;
  httpStatus?: number | null;
  streamAnalysis?: VideoStreamDetectionResult | null;
  onNotify: (msg: string) => void;
}

const PayloadDiagnosticsPanel: React.FC<PayloadDiagnosticsPanelProps> = ({
  diagnostics,
  rawPayload,
  httpStatus,
  streamAnalysis,
  onNotify,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  if (!diagnostics && !rawPayload) return null;

  const formattedJson = JSON.stringify(rawPayload ?? diagnostics, null, 2);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopiedJson(true);
      onNotify('Payload JSON diagnostik berhasil disalin');
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      onNotify('Tidak dapat mengakses clipboard browser');
    }
  };

  return (
    <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#09090B]">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] dark:text-[#FAFAFA] dark:hover:bg-[#121216] transition-colors rounded-xl cursor-pointer"
      >
        <span className="inline-flex items-center gap-2">
          <Code2 className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
          <span>Inspektor Payload Server & Diagnostik</span>
          {typeof httpStatus === 'number' && (
            <span className="rounded border border-[#E4E4E7] bg-white px-1.5 py-0.5 text-[10px] font-mono-tabular text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]">
              HTTP {httpStatus}
            </span>
          )}
        </span>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <div className="border-t border-[#E4E4E7] dark:border-[#27272A] p-3.5 space-y-3.5 text-xs">
          {diagnostics && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-tabular">
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Strategi Sumber</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                    {diagnostics.sourceStrategy || 'none'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Stream Video (.mp4)</p>
                  <p
                    className={`mt-0.5 text-[11px] font-medium ${
                      diagnostics.hasVideoUrl
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[#DC2626] dark:text-[#FF4D4D]'
                    }`}
                  >
                    {diagnostics.hasVideoUrl ? 'Tersedia (true)' : 'Tidak Ada (false)'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Thumbnail Poster</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    {diagnostics.hasThumbnailUrl ? 'Tersedia (true)' : 'Tidak Ada (false)'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Tipe Asli / Produk</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                    {diagnostics.rawTypename || '-'} / {diagnostics.rawProductType || '-'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Blokir Hak Cipta</p>
                  <p
                    className={`mt-0.5 text-[11px] font-medium ${
                      diagnostics.copyrightBlocked
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-[#09090B] dark:text-[#FAFAFA]'
                    }`}
                  >
                    {diagnostics.copyrightBlocked ? 'Ya (copyright_blocked)' : 'Tidak'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] bg-white p-2 dark:border-[#27272A] dark:bg-[#121216]">
                  <p className="text-[10px] text-[#71717A]">Sesi Terautentikasi</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    {diagnostics.usedSessionCookie ? 'Aktif' : 'Publik (Tanpa Sesi)'}
                  </p>
                </div>
                {streamAnalysis && (
                  <div className="col-span-2 sm:col-span-3 rounded-lg border border-[#E4E4E7] bg-white p-2.5 dark:border-[#27272A] dark:bg-[#121216] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-[#71717A]">Stream Type (MIME / Codec)</span>
                      <span className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#FAFAFA]">
                        {streamAnalysis.streamTypeLabel}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#52525B] dark:text-[#A1A1AA] break-all">
                      MIME: {streamAnalysis.mimeType} · Codec: {streamAnalysis.codecs}
                    </p>
                  </div>
                )}
              </div>

              {diagnostics.musicAttribution && (
                <div className="rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-[11px] text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]">
                  <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Atribusi Audio: </span>
                  {diagnostics.musicAttribution}
                </div>
              )}

              {diagnostics.attempts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    Jejak Percobaan Endpoint ({diagnostics.attempts.length})
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1 pr-1 font-mono-tabular">
                    {diagnostics.attempts.map((attempt, index) => (
                      <div
                        key={`${attempt.strategy}_${index}`}
                        className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-[11px] dark:border-[#27272A] dark:bg-[#121216]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                            {attempt.strategy}
                            {attempt.httpStatus ? ` · ${attempt.httpStatus}` : ''}
                          </span>
                          <span
                            className={`text-[10px] ${
                              attempt.status === 'matched'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : attempt.status === 'partial_video_blocked'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-[#71717A]'
                            }`}
                          >
                            {attempt.status}
                          </span>
                        </div>
                        {attempt.note && (
                          <p className="mt-0.5 text-[10px] text-[#52525B] dark:text-[#A1A1AA]">
                            {attempt.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
                Payload JSON Mentah dari Server
              </span>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] hover:underline underline-offset-4 cursor-pointer"
              >
                {copiedJson ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                    <span>Salin JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto rounded-lg border border-[#E4E4E7] bg-white p-3 text-[11px] font-mono-tabular text-[#27272A] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#D4D4D8] leading-relaxed">
              <code>{formattedJson}</code>
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

function formatDuration(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec)) return null;
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatMediaKindLabel(kind: ResolvedMedia['mediaType']): string {
  switch (kind) {
    case 'reel':
      return 'Reels';
    case 'carousel':
      return 'Carousel';
    case 'story':
      return 'Story';
    case 'threads':
      return 'Threads';
    default:
      return 'Post';
  }
}

function formatPostTimestamp(timestamp?: string): string | null {
  if (!timestamp) return null;
  try {
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) return timestamp;
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return timestamp;
  }
}

export const MediaStage: React.FC<MediaStageProps> = ({
  media,
  isLoading,
  error,
  targetUrl,
  sessionCookie,
  rawServerPayload,
  resolveHttpStatus,
  reelAccessDetection,
  onRetry,
  onOpenSessionModal,
  onOpenCookieTutorial,
  onNotify,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [failedThumbIds, setFailedThumbIds] = useState<Set<string>>(new Set());
  const [mainImageFailed, setMainImageFailed] = useState(false);
  const [mainVideoFailed, setMainVideoFailed] = useState(false);
  const [forceStreamActive, setForceStreamActive] = useState(false);
  const [forceStreamStatus, setForceStreamStatus] = useState<
    'idle' | 'probing' | 'trying_video' | 'playing' | 'failed'
  >('idle');
  const [forceStreamCandidates, setForceStreamCandidates] = useState<ForceStreamCandidate[]>([]);
  const [forceStreamIndex, setForceStreamIndex] = useState(0);
  const [forceStreamTransport, setForceStreamTransport] = useState<'proxy' | 'direct'>('proxy');
  const [forceStreamVerifiedUrl, setForceStreamVerifiedUrl] = useState<string | null>(null);
  const [forceStreamPoster, setForceStreamPoster] = useState<string | null>(null);
  const [forceStreamVideoInfo, setForceStreamVideoInfo] = useState<{
    width: number;
    height: number;
    durationSec?: number;
  } | null>(null);
  const [forceStreamLogs, setForceStreamLogs] = useState<string[]>([]);
  const [forceStreamNote, setForceStreamNote] = useState<string | null>(null);
  const forceStreamAbortRef = useRef<AbortController | null>(null);
  const autoForceStreamKeyRef = useRef<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [audioProgress, setAudioProgress] = useState<number | null>(null);
  const [audioStageLabel, setAudioStageLabel] = useState('');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState | null>(null);
  const [selectedVariantIds, setSelectedVariantIds] = useState<Record<string, string>>({});
  const [videoFormat, setVideoFormat] = useState<VideoExportFormat>('mp4');
  const [imageFormat, setImageFormat] = useState<ImageExportFormat>('jpg');
  const [carouselViewMode, setCarouselViewMode] = useState<'grid' | 'list'>('grid');
  const [stagePreviewMode, setStagePreviewMode] = useState<'slideshow' | 'grid'>('slideshow');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [filterGrayscale, setFilterGrayscale] = useState(false);
  const [filterSepia, setFilterSepia] = useState(false);
  const [filterInvert, setFilterInvert] = useState(false);
  const [metaSizeBytes, setMetaSizeBytes] = useState<number | null>(null);
  const [metaContentType, setMetaContentType] = useState<string | null>(null);
  const [streamProbeContentType, setStreamProbeContentType] = useState<string | null>(null);
  const [networkLatencyMs, setNetworkLatencyMs] = useState<number | null>(null);
  const [downlinkMbps, setDownlinkMbps] = useState<number | null>(null);
  const [isProbingMeta, setIsProbingMeta] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [itemSizeBytes, setItemSizeBytes] = useState<Record<string, number>>({});
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(
    null
  );
  const downloadAbortRef = useRef<AbortController | null>(null);
  const webmSupported = isWebmEncodingSupported();
  const isCarousel = !!(media && media.items && media.items.length > 1);
  const currentItemForProbe = media?.items[activeIndex] || media?.items[0] || null;

  useEffect(() => {
    if (currentItemForProbe && metaSizeBytes) {
      setItemSizeBytes((prev) => ({
        ...prev,
        [currentItemForProbe.id]: metaSizeBytes,
      }));
    }
  }, [currentItemForProbe, metaSizeBytes]);

  const selectedTotalSizeBytes = React.useMemo(() => {
    if (!media || !isCarousel) return 0;
    let total = 0;
    for (const idx of selectedIndices) {
      const item = media.items[idx];
      if (!item) continue;
      const knownSize = itemSizeBytes[item.id];
      if (typeof knownSize === 'number' && knownSize > 0) {
        total += knownSize;
      } else {
        total += item.type === 'video' ? 6 * 1024 * 1024 : 1.2 * 1024 * 1024;
      }
    }
    return total;
  }, [media, isCarousel, selectedIndices, itemSizeBytes]);

  const formattedSelectedSizeMb = (selectedTotalSizeBytes / (1024 * 1024)).toFixed(1);

  useEffect(() => {
    return () => {
      downloadAbortRef.current?.abort();
      forceStreamAbortRef.current?.abort();
    };
  }, []);

  const resetForceStream = React.useCallback(() => {
    forceStreamAbortRef.current?.abort();
    forceStreamAbortRef.current = null;
    setForceStreamActive(false);
    setForceStreamStatus('idle');
    setForceStreamCandidates([]);
    setForceStreamIndex(0);
    setForceStreamTransport('proxy');
    setForceStreamVerifiedUrl(null);
    setForceStreamPoster(null);
    setForceStreamVideoInfo(null);
    setForceStreamLogs([]);
    setForceStreamNote(null);
  }, []);

  const triggerForceStream = React.useCallback(
    async (options: {
      url: string;
      seedMediaUrl?: string;
      seedThumbnailUrl?: string;
      seedVariants?: Array<{ id: string; label: string; url: string }>;
      auto?: boolean;
    }) => {
      const cleanUrl = options.url.trim();
      if (!cleanUrl) return;

      forceStreamAbortRef.current?.abort();
      const controller = new AbortController();
      forceStreamAbortRef.current = controller;

      setForceStreamActive(true);
      setForceStreamStatus('probing');
      setForceStreamVerifiedUrl(null);
      setForceStreamVideoInfo(null);
      setForceStreamIndex(0);
      setForceStreamTransport('proxy');
      setForceStreamPoster(options.seedThumbnailUrl || null);
      setForceStreamNote(null);
      setForceStreamLogs([
        options.auto
          ? '[Force Stream] Ekstraksi awal hanya menghasilkan thumbnail Reels — memulai pemindaian Force Stream otomatis...'
          : '[Force Stream] Memulai pemindaian paksa stream video Reels...',
      ]);

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (sessionCookie) {
          headers['X-IG-Session'] = sessionCookie;
        }

        const res = await fetch('/api/instagram/force-stream', {
          method: 'POST',
          headers,
          body: JSON.stringify({ url: cleanUrl }),
          signal: controller.signal,
        });

        const data = (await res.json()) as ForceStreamResult & { error?: string };
        if (controller.signal.aborted) return;

        if (!res.ok) {
          throw new Error(data.error || `Server Force Stream mengembalikan HTTP ${res.status}`);
        }

        const candidates: ForceStreamCandidate[] = Array.isArray(data.candidates)
          ? [...data.candidates]
          : [];

        // Also seed any existing mediaUrl / variant URLs so browser <video> can directly test them
        const pushSeedCandidate = (rawUrl: string | undefined, label: string, idSuffix: string) => {
          if (!rawUrl) return;
          if (candidates.some((c) => c.directUrl === rawUrl)) return;
          candidates.push({
            id: `seed_${idSuffix}`,
            label,
            source: 'client_video_tag_fallback',
            directUrl: rawUrl,
            proxyUrl: buildProxyUrl(rawUrl, `forcestream_${idSuffix}.mp4`, 'inline'),
          });
        };

        if (options.seedMediaUrl) {
          pushSeedCandidate(options.seedMediaUrl, 'Fallback Stream Langsung', 'primary');
        }
        options.seedVariants?.forEach((v, idx) => {
          pushSeedCandidate(v.url, v.label || `Varian #${idx + 1}`, `var_${idx}`);
        });

        const resolvedPoster = data.thumbnailUrl || options.seedThumbnailUrl || null;
        setForceStreamPoster(resolvedPoster);
        setForceStreamNote(data.note || null);

        const attemptLogs = (data.attempts || []).map(
          (a) =>
            `[${a.strategy}] ${a.httpStatus ? `HTTP ${a.httpStatus} · ` : ''}${a.status}${
              a.note ? ` — ${a.note}` : ''
            }`
        );

        if (candidates.length > 0) {
          setForceStreamCandidates(candidates);
          setForceStreamIndex(0);
          setForceStreamTransport('proxy');
          setForceStreamStatus('trying_video');
          setForceStreamLogs((prev) => [
            ...prev,
            ...attemptLogs,
            `[Force Stream] Ditemukan ${candidates.length} sumber kandidat. Menguji pemutaran via tag <video> browser (${candidates[0].label})...`,
          ]);
        } else {
          setForceStreamCandidates([]);
          setForceStreamStatus('failed');
          setForceStreamLogs((prev) => [
            ...prev,
            ...attemptLogs,
            '[Force Stream] Tidak ada URL stream .mp4 yang dikembalikan oleh server untuk diuji di tag <video>.',
          ]);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Force Stream probe gagal.';
        setForceStreamStatus('failed');
        setForceStreamNote(msg);
        setForceStreamLogs((prev) => [...prev, `[Force Stream] Error: ${msg}`]);
      }
    },
    [sessionCookie]
  );

  useEffect(() => {
    if (!media) return;
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    resetForceStream();
    const startIdx =
      typeof media.targetSlideIndex === 'number' &&
      media.targetSlideIndex >= 0 &&
      media.targetSlideIndex < media.items.length
        ? media.targetSlideIndex
        : 0;
    setActiveIndex(startIdx);
    setSelectedIndices(new Set([startIdx]));
    setFailedThumbIds(new Set());
    setStagePreviewMode('slideshow');
    setMainImageFailed(false);
    setMainVideoFailed(false);
    setCopiedCaption(false);
    setAudioProgress(null);
    setAudioStageLabel('');
    setAudioError(null);
    setDownloadProgress(null);
    setSelectedVariantIds({});
    setVideoFormat('mp4');
    setImageFormat('jpg');
    setBrightness(100);
    setContrast(100);
    setFilterGrayscale(false);
    setFilterSepia(false);
    setFilterInvert(false);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
  }, [media, resetForceStream]);

  useEffect(() => {
    if (error) {
      resetForceStream();
    }
  }, [error, resetForceStream]);

  // Auto-trigger Force Stream when initial meta-extraction returns only thumbnail data for a Reel
  useEffect(() => {
    if (isLoading) return;

    if (error) {
      const resolvedUrl = error.diagnostics?.requestedUrl || targetUrl || '';
      const isReelErr =
        error.diagnostics?.kind === 'reel' || /\/reels?\//i.test(resolvedUrl);
      const isThumbOnlyErr = Boolean(
        error.diagnostics?.hasThumbnailUrl ||
          error.diagnostics?.videoBlocked ||
          !error.diagnostics?.hasVideoUrl
      );
      if (isReelErr && isThumbOnlyErr && resolvedUrl) {
        const key = `err:${resolvedUrl}:${error.code || ''}`;
        if (autoForceStreamKeyRef.current !== key) {
          autoForceStreamKeyRef.current = key;
          void triggerForceStream({
            url: resolvedUrl,
            seedThumbnailUrl: error.diagnostics?.thumbnailUrl,
            auto: true,
          });
        }
      }
      return;
    }

    if (media) {
      const item = media.items[activeIndex] || media.items[0];
      if (!item) return;
      const isReelMedia =
        media.mediaType === 'reel' ||
        /\/reels?\//i.test(media.sourceUrl) ||
        media.diagnostics?.kind === 'reel';
      const isThumbOnly =
        isReelMedia && (item.type === 'image' || media.diagnostics?.hasVideoUrl === false);

      if (isThumbOnly) {
        const key = `media:${media.id}:${item.id}`;
        if (autoForceStreamKeyRef.current !== key) {
          autoForceStreamKeyRef.current = key;
          void triggerForceStream({
            url: media.sourceUrl || targetUrl || '',
            seedMediaUrl: item.mediaUrl,
            seedThumbnailUrl: item.thumbnailUrl || item.mediaUrl,
            seedVariants: item.variants,
            auto: true,
          });
        }
      }
    }
  }, [isLoading, error, media, activeIndex, targetUrl, triggerForceStream]);

  useEffect(() => {
    setMainImageFailed(false);
    setMainVideoFailed(false);
    setAudioError(null);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
  }, [activeIndex, selectedVariantIds]);

  useEffect(() => {
    if (!media || media.items.length <= 1) return;
    const totalSlides = media.items.length;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + totalSlides) % totalSlides);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % totalSlides);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [media]);

  const currentVariantUrlForProbe = currentItemForProbe
    ? currentItemForProbe.variants?.find((v) => v.id === selectedVariantIds[currentItemForProbe.id])?.url ||
      currentItemForProbe.variants?.[0]?.url ||
      currentItemForProbe.mediaUrl
    : null;

  useEffect(() => {
    if (!currentVariantUrlForProbe) {
      setMetaSizeBytes(null);
      setMetaContentType(null);
      setNetworkLatencyMs(null);
      setDownlinkMbps(null);
      setIsProbingMeta(false);
      return;
    }

    const controller = new AbortController();
    setIsProbingMeta(true);
    setMetaSizeBytes(null);
    setMetaContentType(null);

    const netInfo = (
      navigator as Navigator & {
        connection?: { rtt?: number; downlink?: number };
      }
    ).connection;

    const start = performance.now();
    fetch(`/api/instagram/meta?url=${encodeURIComponent(currentVariantUrlForProbe)}`, {
      signal: controller.signal,
    })
      .then((res) => res.json() as Promise<{ sizeBytes?: number | null; contentType?: string | null }>)
      .then((data) => {
        if (controller.signal.aborted) return;
        const measuredRtt = Math.max(1, Math.round(performance.now() - start));
        const connRtt = typeof netInfo?.rtt === 'number' && netInfo.rtt > 0 ? netInfo.rtt : null;
        const connDownlink =
          typeof netInfo?.downlink === 'number' && netInfo.downlink > 0 ? netInfo.downlink : null;

        setMetaSizeBytes(typeof data.sizeBytes === 'number' ? data.sizeBytes : null);
        setMetaContentType(typeof data.contentType === 'string' ? data.contentType : null);
        setNetworkLatencyMs(connRtt ?? measuredRtt);
        setDownlinkMbps(connDownlink);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const measuredRtt = Math.max(1, Math.round(performance.now() - start));
        setMetaSizeBytes(null);
        setMetaContentType(null);
        setNetworkLatencyMs(measuredRtt);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsProbingMeta(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [currentVariantUrlForProbe]);

  const activeForceCandidateUrlForProbe = forceStreamCandidates[forceStreamIndex]?.directUrl || null;
  const errorThumbForProbe = error?.diagnostics?.thumbnailUrl || forceStreamPoster || null;
  const reelStreamTargetToProbe =
    activeForceCandidateUrlForProbe || (!currentVariantUrlForProbe ? errorThumbForProbe : null);

  useEffect(() => {
    if (!reelStreamTargetToProbe) {
      setStreamProbeContentType(null);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/instagram/meta?url=${encodeURIComponent(reelStreamTargetToProbe)}`, {
      signal: controller.signal,
    })
      .then((res) => res.json() as Promise<{ contentType?: string | null }>)
      .then((data) => {
        if (!controller.signal.aborted) {
          setStreamProbeContentType(typeof data.contentType === 'string' ? data.contentType : null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStreamProbeContentType(null);
        }
      });
    return () => controller.abort();
  }, [reelStreamTargetToProbe]);

  const activeForceCandidateForAnalysis = forceStreamCandidates[forceStreamIndex] || null;
  const activeItemForAnalysis = media ? media.items[activeIndex] || media.items[0] : null;
  const hasForcedVideoForAnalysis = Boolean(forceStreamVerifiedUrl && forceStreamStatus === 'playing');
  const isActiveVideoForAnalysis = Boolean(
    activeItemForAnalysis && (activeItemForAnalysis.type === 'video' || hasForcedVideoForAnalysis)
  );

  const videoStreamDetection = React.useMemo(() => {
    const isErrReel = Boolean(
      error &&
        (error.diagnostics?.kind === 'reel' ||
          /\/reels?\//i.test(error.diagnostics?.requestedUrl || targetUrl || ''))
    );
    const isMediaReelThumbOnly = Boolean(
      media &&
        (media.mediaType === 'reel' ||
          /\/reels?\//i.test(media.sourceUrl) ||
          media.diagnostics?.kind === 'reel') &&
        (activeItemForAnalysis?.type === 'image' ||
          media.diagnostics?.hasVideoUrl === false ||
          mainVideoFailed)
    );

    if (!isErrReel && !isMediaReelThumbOnly && !isActiveVideoForAnalysis) return null;

    return detectVideoStreamFormat({
      diagnostics: error?.diagnostics || media?.diagnostics,
      candidates: forceStreamCandidates,
      activeCandidate: activeForceCandidateForAnalysis,
      activeItem: activeItemForAnalysis,
      probedContentType: streamProbeContentType || metaContentType,
      rawPayload: rawServerPayload,
      playbackFailed: mainVideoFailed,
    });
  }, [
    error,
    media,
    targetUrl,
    activeItemForAnalysis,
    isActiveVideoForAnalysis,
    mainVideoFailed,
    forceStreamCandidates,
    activeForceCandidateForAnalysis,
    streamProbeContentType,
    metaContentType,
    rawServerPayload,
  ]);

  const reelStreamAnalysis = React.useMemo(() => {
    if (!videoStreamDetection) return null;
    const isErrReel = Boolean(
      error &&
        (error.diagnostics?.kind === 'reel' ||
          /\/reels?\//i.test(error.diagnostics?.requestedUrl || targetUrl || ''))
    );
    const isMediaReelThumbOnly = Boolean(
      media &&
        (media.mediaType === 'reel' ||
          /\/reels?\//i.test(media.sourceUrl) ||
          media.diagnostics?.kind === 'reel') &&
        (activeItemForAnalysis?.type === 'image' ||
          media.diagnostics?.hasVideoUrl === false ||
          mainVideoFailed)
    );
    return isErrReel || isMediaReelThumbOnly ? videoStreamDetection : null;
  }, [videoStreamDetection, error, media, targetUrl, activeItemForAnalysis, mainVideoFailed]);

  const activeForceCandidate = forceStreamCandidates[forceStreamIndex] || null;
  const currentForceVideoSrc = activeForceCandidate
    ? forceStreamTransport === 'proxy'
      ? activeForceCandidate.proxyUrl
      : activeForceCandidate.directUrl
    : null;

  const handleForceVideoLoadedMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    if (!activeForceCandidate) return;
    const videoEl = event.currentTarget;
    setForceStreamStatus('playing');
    setForceStreamVerifiedUrl(activeForceCandidate.directUrl);
    setForceStreamVideoInfo({
      width: videoEl.videoWidth || 0,
      height: videoEl.videoHeight || 0,
      durationSec: Number.isFinite(videoEl.duration) ? videoEl.duration : undefined,
    });
    setForceStreamLogs((prev) => [
      ...prev,
      `[Force Stream] Tag <video> berhasil memuat stream (${activeForceCandidate.label} · ${forceStreamTransport})`,
    ]);
  };

  const handleForceVideoError = () => {
    if (!activeForceCandidate) {
      setForceStreamStatus('failed');
      return;
    }
    if (forceStreamTransport === 'proxy') {
      setForceStreamLogs((prev) => [
        ...prev,
        `[Force Stream] Proxy <video> gagal untuk ${activeForceCandidate.label}, mencoba direct CDN URL...`,
      ]);
      setForceStreamTransport('direct');
      return;
    }
    const nextIndex = forceStreamIndex + 1;
    if (nextIndex < forceStreamCandidates.length) {
      setForceStreamLogs((prev) => [
        ...prev,
        `[Force Stream] Direct CDN gagal, beralih ke kandidat #${nextIndex + 1} (${forceStreamCandidates[nextIndex].label})...`,
      ]);
      setForceStreamIndex(nextIndex);
      setForceStreamTransport('proxy');
    } else {
      setForceStreamStatus('failed');
      setForceStreamLogs((prev) => [
        ...prev,
        '[Force Stream] Semua kandidat sumber video gagal dimuat oleh tag <video> standar browser.',
      ]);
    }
  };

  const renderStageContent = (): React.ReactNode => {
    if (isLoading) {
      return <MediaStageSkeleton />;
    }

    if (error) {
      const isAuthError = error.code === 'AUTH_REQUIRED';
      const resolvedErrorUrl = error.diagnostics?.requestedUrl || targetUrl || '';
      const isErrorReel =
        error.diagnostics?.kind === 'reel' || /\/reels?\//i.test(resolvedErrorUrl);
      const errorThumbUrl = forceStreamPoster || error.diagnostics?.thumbnailUrl || null;
      const errorThumbProxyUrl = errorThumbUrl
        ? buildProxyUrl(errorThumbUrl, `reel_poster_${error.diagnostics?.shortcode || 'preview'}.jpg`, 'inline')
        : undefined;

      return (
        <motion.section
          key="stage-error"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto max-w-6xl px-4 pb-12 sm:px-6"
          aria-live="assertive"
        >
          <div className="rounded-2xl border border-[#E4E4E7] bg-white p-6 sm:p-8 dark:border-[#27272A] dark:bg-[#121216]">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/35 bg-[#DC2626]/10 dark:border-[#FF4D4D]/35 dark:bg-[#FF4D4D]/10">
                <AlertCircle className="h-5 w-5 text-[#DC2626] dark:text-[#FF4D4D]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {isAuthError ? 'Diperlukan Sesi untuk Mengakses Konten Ini' : 'Gagal Mengambil Media Instagram'}
                  </h2>
                  {reelAccessDetection?.isPrivateOrRestricted && (
                    <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase text-amber-800 dark:border-amber-400/35 dark:text-amber-300">
                      Reels: {reelAccessDetection.status === 'private' ? 'Private' : 'Restricted'}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-2xl leading-relaxed">
                  {error.error}
                </p>
                {reelAccessDetection?.shouldRedirectToCookieTutorial && (
                  <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
                    Deteksi otomatis: {reelAccessDetection.reason}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {isErrorReel && resolvedErrorUrl && (
                <button
                  type="button"
                  disabled={forceStreamStatus === 'probing'}
                  onClick={() =>
                    void triggerForceStream({
                      url: resolvedErrorUrl,
                      seedThumbnailUrl: error.diagnostics?.thumbnailUrl,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-[#09090B] bg-white px-4 py-2.5 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] dark:border-[#FAFAFA] dark:bg-[#1A1A20] dark:text-[#FAFAFA] dark:hover:bg-[#27272A] disabled:opacity-60 transition-colors whitespace-nowrap min-h-[40px] cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{forceStreamStatus === 'probing' ? 'Memindai Stream...' : 'Force Stream'}</span>
                </button>
              )}
              {(isAuthError || reelAccessDetection?.isPrivateOrRestricted) && (
                <button
                  type="button"
                  onClick={onOpenCookieTutorial || onOpenSessionModal}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#09090B] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] transition-colors whitespace-nowrap min-h-[40px] cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {reelAccessDetection?.isPrivateOrRestricted
                      ? 'Tutorial Integrasi Cookie'
                      : 'Atur Session Cookie'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] px-4 py-2.5 text-xs font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#1A1A20] dark:text-[#FAFAFA] dark:hover:border-[#3F3F46] transition-colors whitespace-nowrap min-h-[40px] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba Lagi</span>
              </button>
            </div>
          </div>

          {isErrorReel && (forceStreamActive || errorThumbProxyUrl) && (
            <div className="mt-5 pt-5 border-t border-[#E4E4E7] dark:border-[#27272A] grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#09090B] dark:border-[#27272A] relative">
                {currentForceVideoSrc && (forceStreamStatus === 'trying_video' || forceStreamStatus === 'playing') ? (
                  <video
                    key={`${activeForceCandidate?.id}_${forceStreamTransport}`}
                    src={currentForceVideoSrc}
                    poster={errorThumbProxyUrl}
                    controls
                    playsInline
                    preload="auto"
                    onLoadedMetadata={handleForceVideoLoadedMetadata}
                    onError={handleForceVideoError}
                    className="max-h-[380px] w-full object-contain mx-auto bg-black"
                  />
                ) : (
                  <div className="relative flex aspect-[9/16] max-h-[340px] w-full flex-col items-center justify-center bg-black p-4 text-center">
                    {errorThumbProxyUrl && (
                      <img
                        src={errorThumbProxyUrl}
                        alt="Thumbnail Reels terdeteksi"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full object-contain opacity-65"
                      />
                    )}
                    <div className="relative z-10 rounded-xl border border-white/15 bg-black/80 px-4 py-3 backdrop-blur-sm max-w-xs space-y-1.5">
                      <p className="text-xs font-semibold text-white">
                        {forceStreamStatus === 'probing'
                          ? 'Force Stream: Memindai aliran video...'
                          : 'Thumbnail Reels Terdeteksi (Tanpa Stream MP4 Publik)'}
                      </p>
                      <p className="text-[11px] text-white/75 leading-relaxed">
                        {forceStreamNote ||
                          'Tag <video> browser belum menerima berkas .mp4 dari endpoint publik.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 space-y-3">
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#09090B] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      <Zap className="h-4 w-4 text-[#09090B] dark:text-[#FAFAFA]" aria-hidden="true" />
                      <span>Mekanisme Fallback Force Stream (Tag &lt;video&gt; Standar)</span>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-mono-tabular font-medium ${
                        forceStreamStatus === 'playing'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : forceStreamStatus === 'failed'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'border-[#E4E4E7] bg-white text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {forceStreamStatus === 'probing'
                        ? 'MEMINDAI'
                        : forceStreamStatus === 'trying_video'
                          ? `MENGUJI <VIDEO> (${forceStreamTransport.toUpperCase()})`
                          : forceStreamStatus === 'playing'
                            ? 'STREAM AKTIF'
                            : forceStreamStatus === 'failed'
                              ? 'STREAM PUBLIK TIDAK TERSEDIA'
                              : 'SIAP'}
                    </span>
                  </div>

                  {forceStreamStatus === 'playing' && forceStreamVerifiedUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
                      <div className="text-xs text-[#09090B] dark:text-[#FAFAFA]">
                        <p className="font-semibold">Video berhasil dimuat lewat Force Stream!</p>
                        {forceStreamVideoInfo && forceStreamVideoInfo.width > 0 && (
                          <p className="text-[11px] font-mono-tabular text-[#52525B] dark:text-[#A1A1AA]">
                            Resolusi: {forceStreamVideoInfo.width}×{forceStreamVideoInfo.height}
                            {forceStreamVideoInfo.durationSec
                              ? ` · Durasi ${formatDuration(forceStreamVideoInfo.durationSec)}`
                              : ''}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void downloadMediaWithFormat({
                            mediaUrl: forceStreamVerifiedUrl,
                            filename: `lensasave_forcestream_${error.diagnostics?.shortcode || 'reel'}.mp4`,
                            format: 'mp4',
                            onProgress: () => undefined,
                          })
                            .then(() => onNotify('Video Force Stream berhasil diunduh'))
                            .catch(() => onNotify('Gagal mengunduh video Force Stream'))
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unduh Video MP4</span>
                      </button>
                    </div>
                  )}

                  {forceStreamCandidates.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {forceStreamCandidates.map((cand, idx) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => {
                            setForceStreamIndex(idx);
                            setForceStreamStatus('trying_video');
                          }}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                            idx === forceStreamIndex
                              ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'border-[#E4E4E7] bg-white text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {cand.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setForceStreamTransport((prev) => (prev === 'proxy' ? 'direct' : 'proxy'))
                        }
                        className="ml-auto rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-mono-tabular text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] cursor-pointer"
                      >
                        Transport: {forceStreamTransport === 'proxy' ? 'Proxy' : 'Direct CDN'}
                      </button>
                    </div>
                  )}

                  {reelStreamAnalysis && (
                    <VideoStreamDiagnosticPanel analysis={reelStreamAnalysis} isPreviewFailed />
                  )}

                  {forceStreamLogs.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-[#E4E4E7] bg-white p-2.5 text-[11px] font-mono-tabular text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] space-y-1">
                      {forceStreamLogs.map((line, i) => (
                        <p key={`fs_err_log_${i}`} className="leading-snug break-all">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {Boolean(error.diagnostics || rawServerPayload) && (
            <div className="mt-5 pt-5 border-t border-[#E4E4E7] dark:border-[#27272A]">
              <PayloadDiagnosticsPanel
                diagnostics={error.diagnostics}
                rawPayload={rawServerPayload ?? error}
                httpStatus={resolveHttpStatus}
                streamAnalysis={reelStreamAnalysis}
                onNotify={onNotify}
              />
            </div>
          )}
          </div>
        </motion.section>
      );
    }

    if (!media || media.items.length === 0) {
      return (
        <motion.section
          key="stage-empty"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto max-w-6xl px-4 pb-12 sm:px-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 dark:border-[#27272A] dark:bg-[#121216]">
              <ImageIcon className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA] mb-3" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">Foto & Post HD</h2>
              <p className="mt-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Simpan foto resolusi tertinggi dari postingan publik secara langsung.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 dark:border-[#27272A] dark:bg-[#121216]">
              <Layers className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA] mb-3" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">Carousel Multi-Slide</h2>
              <p className="mt-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Pratinjau seluruh slide dalam filmstrip, pilih satuan atau unduh sekaligus.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 dark:border-[#27272A] dark:bg-[#121216]">
              <Music className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA] mb-3" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">Reels & Ekstrak Audio</h2>
              <p className="mt-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Unduh video MP4 tanpa watermark atau pisahkan trek audionya saja.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 dark:border-[#27272A] dark:bg-[#121216]">
              <Film className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA] mb-3" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">Instagram Story</h2>
              <p className="mt-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                Dukungan Story aktif dengan opsi Session Cookie lokal yang aman.
              </p>
            </div>
          </div>
        </motion.section>
      );
    }

  const activeItem: MediaItem = media.items[activeIndex] || media.items[0];
  const isThreadsPlatform =
    media.platform === 'threads' ||
    media.mediaType === 'threads' ||
    isThreadsUrl(media.sourceUrl);
  const isReelContext =
    media.mediaType === 'reel' ||
    /\/reels?\//i.test(media.sourceUrl) ||
    media.diagnostics?.kind === 'reel';
  const hasForcedVideoStream = Boolean(forceStreamVerifiedUrl && forceStreamStatus === 'playing');
  const effectiveIsVideo = activeItem.type === 'video' || hasForcedVideoStream;
  const durationLabel = formatDuration(
    forceStreamVideoInfo?.durationSec ?? activeItem.durationSec
  );
  const activeVariants = activeItem.variants && activeItem.variants.length > 0
    ? activeItem.variants
    : [
        {
          id: 'default',
          label:
            activeItem.width && activeItem.height
              ? `Asli (${activeItem.width}×${activeItem.height})`
              : 'Resolusi Asli',
          url: activeItem.mediaUrl,
          width: activeItem.width,
          height: activeItem.height,
        },
      ];

  const getSelectedVariant = (item: MediaItem) => {
    const variants = item.variants;
    if (!variants || variants.length === 0) return null;
    const chosenId = selectedVariantIds[item.id];
    return variants.find((v) => v.id === chosenId) || variants[0];
  };

  const selectedActiveVariant = getSelectedVariant(activeItem);
  const selectedFormat: ExportFormat = effectiveIsVideo ? videoFormat : imageFormat;
  const effectiveActiveMediaUrl =
    (hasForcedVideoStream ? forceStreamVerifiedUrl : null) ||
    selectedActiveVariant?.url ||
    activeItem.mediaUrl;

  const inlineMediaUrl = buildProxyUrl(
    effectiveActiveMediaUrl,
    `preview_${activeItem.id}.${effectiveIsVideo ? 'mp4' : 'jpg'}`,
    'inline'
  );

  const buildDownloadFilename = (item: MediaItem, idx: number, ext?: string) => {
    const extension = ext || (item.type === 'video' ? 'mp4' : 'jpg');
    const slug = media.shortcode || media.id;
    const slideSuffix = media.items.length > 1 ? `_slide_${String(idx + 1).padStart(2, '0')}` : '';
    return `lensasave_${media.authorUsername}_${slug}${slideSuffix}.${extension}`;
  };

  const startSingleDownload = async (
    item: MediaItem,
    idx: number,
    formatOverride?: ExportFormat
  ) => {
    downloadAbortRef.current?.abort();
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    const itemIsVideo = item.id === activeItem.id ? effectiveIsVideo : item.type === 'video';
    const chosenFormat: ExportFormat =
      formatOverride || (itemIsVideo ? videoFormat : imageFormat);
    const chosenVariant = getSelectedVariant(item);
    const targetMediaUrl =
      item.id === activeItem.id && hasForcedVideoStream && forceStreamVerifiedUrl
        ? forceStreamVerifiedUrl
        : chosenVariant?.url || item.mediaUrl;
    const filename = buildDownloadFilename(
      { ...item, type: itemIsVideo ? 'video' : 'image' },
      idx,
      chosenFormat
    );
    const id = `${item.id}_${Date.now()}`;
    const initialLabel =
      itemIsVideo
        ? `Mengunduh video ${chosenFormat.toUpperCase()}...`
        : `Mengunduh foto ${chosenFormat.toUpperCase()}...`;

    setDownloadProgress({
      id,
      filename,
      label: initialLabel,
      receivedBytes: 0,
      totalBytes: null,
      percent: 0,
      status: 'downloading',
    });

    try {
      await downloadMediaWithFormat({
        mediaUrl: targetMediaUrl,
        filename,
        format: chosenFormat,
        filters:
          !itemIsVideo
            ? {
                brightness,
                contrast,
                grayscale: filterGrayscale,
                sepia: filterSepia,
                invert: filterInvert,
              }
            : undefined,
        signal: controller.signal,
        onProgress: ({ label, receivedBytes, totalBytes, percent }) => {
          setDownloadProgress((prev) =>
            prev && prev.id === id
              ? { ...prev, label, receivedBytes, totalBytes, percent }
              : prev
          );
        },
      });

      setDownloadProgress((prev) =>
        prev && prev.id === id
          ? { ...prev, percent: 100, status: 'completed' }
          : prev
      );
      onNotify(`Berhasil mengunduh ${filename}`);
    } catch (err) {
      if (controller.signal.aborted) {
        setDownloadProgress((prev) =>
          prev && prev.id === id ? { ...prev, status: 'cancelled' } : prev
        );
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Gagal mengunduh berkas media.';
      setDownloadProgress((prev) =>
        prev && prev.id === id
          ? { ...prev, status: 'error', errorMessage: message }
          : prev
      );
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
    }
  };

  const handleDownloadActive = () => {
    void startSingleDownload(activeItem, activeIndex, selectedFormat);
  };

  const toggleSlideSelected = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleSelectAllToggle = () => {
    if (selectedIndices.size === media.items.length) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(media.items.map((_, i) => i)));
    }
  };

  const handleBatchDownload = async (
    indices: number[],
    mode: 'zip' | 'individual' = 'zip'
  ) => {
    if (indices.length === 0) return;
    const sorted = [...indices].sort((a, b) => a - b);

    // Single item selected: trigger direct single-file download
    if (sorted.length === 1) {
      const idx = sorted[0];
      const item = media.items[idx];
      if (item) {
        await startSingleDownload(item, idx);
      }
      return;
    }

    const activeImageFilters = {
      brightness,
      contrast,
      grayscale: filterGrayscale,
      sepia: filterSepia,
      invert: filterInvert,
    };

    downloadAbortRef.current?.abort();
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    const batchId = `${mode}_${Date.now()}`;

    if (mode === 'individual') {
      const individualItems = sorted
        .map((idx) => {
          const item = media.items[idx];
          if (!item) return null;
          const chosenVariant = getSelectedVariant(item);
          const itemFormat: ExportFormat =
            item.type === 'video' ? videoFormat : imageFormat;
          return {
            mediaUrl: chosenVariant?.url || item.mediaUrl,
            filename: buildDownloadFilename(item, idx, itemFormat),
            format: itemFormat,
            type: item.type,
          };
        })
        .filter(
          (
            entry
          ): entry is {
            mediaUrl: string;
            filename: string;
            format: ExportFormat;
            type: 'image' | 'video';
          } => entry !== null
        );

      setDownloadProgress({
        id: batchId,
        filename: `${individualItems.length} slide terpilih`,
        label: `Mengunduh slide 1 dari ${individualItems.length}...`,
        receivedBytes: 0,
        totalBytes: null,
        percent: 0,
        currentItem: 1,
        totalItems: individualItems.length,
        status: 'downloading',
      });

      try {
        await downloadCarouselIndividually({
          items: individualItems,
          imageFilters: activeImageFilters,
          signal: controller.signal,
          onProgress: ({ label, currentItem, totalItems, receivedBytes, totalBytes, percent }) => {
            setDownloadProgress((prev) =>
              prev && prev.id === batchId
                ? {
                    ...prev,
                    label,
                    currentItem,
                    totalItems,
                    receivedBytes,
                    totalBytes,
                    percent,
                  }
                : prev
            );
          },
        });

        if (!controller.signal.aborted) {
          setDownloadProgress((prev) =>
            prev && prev.id === batchId
              ? { ...prev, percent: 100, status: 'completed' }
              : prev
          );
          onNotify(`${individualItems.length} slide berhasil diunduh satu per satu`);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setDownloadProgress((prev) =>
            prev && prev.id === batchId ? { ...prev, status: 'cancelled' } : prev
          );
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Gagal mengunduh slide carousel satu per satu.';
        setDownloadProgress((prev) =>
          prev && prev.id === batchId
            ? { ...prev, status: 'error', errorMessage: message }
            : prev
        );
      } finally {
        if (downloadAbortRef.current === controller) {
          downloadAbortRef.current = null;
        }
      }
      return;
    }

    // Multiple items selected: bundle into a single ZIP archive
    const slug = media.shortcode || media.id;
    const zipFilename = `lensasave_${media.authorUsername}_${slug}_${sorted.length}_slide.zip`;

    const zipItems = sorted
      .map((idx) => {
        const item = media.items[idx];
        if (!item) return null;
        const chosenVariant = getSelectedVariant(item);
        const ext = item.type === 'image' ? imageFormat : 'mp4';
        return {
          mediaUrl: chosenVariant?.url || item.mediaUrl,
          filename: buildDownloadFilename(item, idx, ext),
          type: item.type,
        };
      })
      .filter(
        (entry): entry is { mediaUrl: string; filename: string; type: 'image' | 'video' } =>
          entry !== null
      );

    setDownloadProgress({
      id: batchId,
      filename: zipFilename,
      label: `Menyiapkan arsip ZIP (${zipItems.length} slide)...`,
      receivedBytes: 0,
      totalBytes: null,
      percent: 0,
      currentItem: 1,
      totalItems: zipItems.length,
      status: 'downloading',
    });

    try {
      await downloadCarouselAsZip({
        items: zipItems,
        zipFilename,
        imageFormat,
        imageFilters: activeImageFilters,
        signal: controller.signal,
        onProgress: ({ label, currentItem, totalItems, receivedBytes, totalBytes, percent }) => {
          setDownloadProgress((prev) =>
            prev && prev.id === batchId
              ? {
                  ...prev,
                  label,
                  currentItem,
                  totalItems,
                  receivedBytes,
                  totalBytes,
                  percent,
                }
              : prev
          );
        },
      });

      if (!controller.signal.aborted) {
        setDownloadProgress((prev) =>
          prev && prev.id === batchId
            ? { ...prev, percent: 100, status: 'completed' }
            : prev
        );
        onNotify(`Arsip ZIP berisi ${zipItems.length} slide berhasil diunduh`);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setDownloadProgress((prev) =>
          prev && prev.id === batchId ? { ...prev, status: 'cancelled' } : prev
        );
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Gagal membuat arsip ZIP carousel.';
      setDownloadProgress((prev) =>
        prev && prev.id === batchId
          ? { ...prev, status: 'error', errorMessage: message }
          : prev
      );
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
    }
  };

  const handleCancelDownload = () => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
  };

  const handleExtractAudio = async () => {
    if (audioProgress !== null) return;
    setAudioError(null);
    setAudioProgress(5);
    setAudioStageLabel('Menyiapkan ekstraksi...');
    try {
      const base = `lensasave_${media.authorUsername}_${media.shortcode || media.id}_audio`;
      await extractAndDownloadAudio({
        mediaUrl: effectiveActiveMediaUrl,
        audioUrl: activeItem.audioUrl,
        filenameBase: base,
        onProgress: (pct, label) => {
          setAudioProgress(pct);
          setAudioStageLabel(label);
        },
      });
      onNotify('File audio Reels berhasil diekstrak dan diunduh');
      setTimeout(() => {
        setAudioProgress(null);
        setAudioStageLabel('');
      }, 1500);
    } catch (err) {
      setAudioProgress(null);
      setAudioStageLabel('');
      setAudioError(
        err instanceof Error ? err.message : 'Gagal mengekstrak audio dari video ini.'
      );
    }
  };

  const handleCopyCaption = async () => {
    if (!media.caption) return;
    try {
      await navigator.clipboard.writeText(media.caption);
      setCopiedCaption(true);
      onNotify('Caption berhasil disalin');
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      onNotify('Tidak dapat mengakses clipboard browser');
    }
  };

  const applyZoom = (nextScale: number) => {
    const clamped = Math.min(3, Math.max(0.5, Math.round(nextScale * 100) / 100));
    setZoomScale(clamped);
    if (clamped <= 1) {
      setPanOffset({ x: 0, y: 0 });
    }
  };

  const handleResetZoom = () => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsPanning(false);
  };

  const handlePanPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (zoomScale <= 1 || activeItem.type !== 'image' || mainImageFailed) return;
    if ((event.target as HTMLElement).closest('button, label, input, a')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      originX: panOffset.x,
      originY: panOffset.y,
    };
  };

  const handlePanPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = event.clientX - panStartRef.current.x;
    const dy = event.clientY - panStartRef.current.y;
    setPanOffset({
      x: panStartRef.current.originX + dx,
      y: panStartRef.current.originY + dy,
    });
  };

  const handlePanPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsPanning(false);
    panStartRef.current = null;
  };

  return (
    <motion.section
      key={`stage-ready-${media.id}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-6xl px-3 sm:px-6 pb-12"
      aria-live="polite"
    >
      <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-6 dark:border-[#27272A] dark:bg-[#121216] shadow-sm">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8 lg:items-start">
          {/* Left Column: Studio Media Viewport + Carousel Filmstrip */}
          <div className="lg:col-span-7 space-y-4">
            <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#09090B] dark:border-[#27272A] relative">
              {isCarousel && (
                <div className="absolute top-3 right-3 z-30 flex items-center gap-1 rounded-lg border border-white/20 bg-black/80 p-1 backdrop-blur-sm shadow-lg">
                  <button
                    type="button"
                    onClick={() => setStagePreviewMode('slideshow')}
                    aria-label="Tampilan slideshow"
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      stagePreviewMode === 'slideshow'
                        ? 'bg-white text-[#09090B]'
                        : 'text-white hover:text-white/80'
                    }`}
                  >
                    Slideshow
                  </button>
                  <button
                    type="button"
                    onClick={() => setStagePreviewMode('grid')}
                    aria-label="Tampilan grid thumbnail"
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      stagePreviewMode === 'grid'
                        ? 'bg-white text-[#09090B]'
                        : 'text-white hover:text-white/80'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Grid ({media.items.length})</span>
                  </button>
                </div>
              )}

              {isCarousel && stagePreviewMode === 'grid' ? (
                <div className="max-h-[540px] min-h-[380px] overflow-y-auto p-4 sm:p-5 bg-[#09090B] grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-14">
                  {media.items.map((item, idx) => {
                    const isActive = idx === activeIndex;
                    const isSelected = selectedIndices.has(idx);
                    const thumbSrc = buildProxyUrl(
                      item.thumbnailUrl || item.mediaUrl,
                      `thumb_${item.id}.jpg`,
                      'inline'
                    );
                    const hasThumbError = failedThumbIds.has(item.id);

                    return (
                      <div
                        key={item.id}
                        className={`group relative overflow-hidden rounded-xl border transition-all ${
                          isActive
                            ? 'border-white ring-2 ring-white/60 bg-[#1A1A20]'
                            : isSelected
                              ? 'border-white/60 bg-[#121216]'
                              : 'border-white/15 bg-black hover:border-white/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveIndex(idx);
                            setStagePreviewMode('slideshow');
                          }}
                          aria-label={`Buka slide ${idx + 1} di slideshow`}
                          className="block aspect-square w-full overflow-hidden cursor-pointer"
                        >
                          {hasThumbError ? (
                            <div className="flex h-full w-full items-center justify-center bg-[#1A1A20] text-white">
                              {item.type === 'video' ? (
                                <Film className="h-5 w-5 text-white/70" aria-hidden="true" />
                              ) : (
                                <ImageIcon className="h-5 w-5 text-white/70" aria-hidden="true" />
                              )}
                            </div>
                          ) : (
                            <img
                              src={thumbSrc}
                              alt={`Thumbnail slide ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedThumbIds((prev) => new Set(prev).add(item.id))
                              }
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          )}
                        </button>

                        <span className="absolute top-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono-tabular text-white">
                          {idx + 1}
                        </span>

                        <label
                          title={isSelected ? `Batal pilih slide ${idx + 1}` : `Pilih slide ${idx + 1}`}
                          className={`absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded border transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-white bg-white text-[#09090B]'
                              : 'border-white/40 bg-black/75 text-white hover:border-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSlideSelected(idx)}
                            aria-label={`Pilih slide ${idx + 1}`}
                            className="sr-only"
                          />
                          {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        </label>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <motion.div
                drag={isCarousel && zoomScale === 1 ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.15}
                onDragEnd={(_, info) => {
                  if (!isCarousel) return;
                  const swipeThreshold = 50;
                  if (info.offset.x > swipeThreshold || info.velocity.x > 300) {
                    setActiveIndex((prev) => (prev - 1 + media.items.length) % media.items.length);
                  } else if (info.offset.x < -swipeThreshold || info.velocity.x < -300) {
                    setActiveIndex((prev) => (prev + 1) % media.items.length);
                  }
                }}
                onPointerDown={handlePanPointerDown}
                onPointerMove={handlePanPointerMove}
                onPointerUp={handlePanPointerEnd}
                onPointerCancel={handlePanPointerEnd}
                onDoubleClick={() => {
                  if (activeItem.type === 'image' && !mainImageFailed) {
                    applyZoom(zoomScale > 1 ? 1 : 2);
                  }
                }}
                className={`relative overflow-hidden bg-[#09090B] ${
                  activeItem.type === 'image' && !mainImageFailed
                    ? zoomScale > 1
                      ? isPanning
                        ? 'cursor-grabbing select-none touch-none'
                        : 'cursor-grab select-none touch-none'
                      : 'cursor-zoom-in'
                    : ''
                }`}
              >
                {forceStreamActive &&
                currentForceVideoSrc &&
                (forceStreamStatus === 'trying_video' || forceStreamStatus === 'playing') ? (
                  <video
                    key={`fs_stage_${activeForceCandidate?.id}_${forceStreamTransport}`}
                    src={currentForceVideoSrc}
                    poster={
                      forceStreamPoster || activeItem.thumbnailUrl
                        ? buildProxyUrl(
                            forceStreamPoster || activeItem.thumbnailUrl,
                            `poster_${activeItem.id}.jpg`,
                            'inline'
                          )
                        : undefined
                    }
                    controls
                    playsInline
                    preload="auto"
                    onLoadedMetadata={handleForceVideoLoadedMetadata}
                    onError={handleForceVideoError}
                    style={{
                      filter:
                        brightness !== 100 || contrast !== 100
                          ? `brightness(${brightness}%) contrast(${contrast}%)`
                          : undefined,
                      transform: zoomScale !== 1 ? `scale(${zoomScale})` : undefined,
                    }}
                    className="max-h-[540px] w-full object-contain mx-auto bg-black origin-center transition-transform duration-150 ease-out"
                  />
                ) : activeItem.type === 'video' ? (
                  mainVideoFailed ? (
                    <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-[#09090B] p-6 text-center">
                      {activeItem.thumbnailUrl && (
                        <img
                          src={buildProxyUrl(activeItem.thumbnailUrl, `poster_${activeItem.id}.jpg`, 'inline')}
                          alt={`Poster video oleh @${media.authorUsername}`}
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 h-full w-full object-contain opacity-30"
                        />
                      )}
                      <div className="relative z-10 flex flex-col items-center gap-2.5 max-w-sm rounded-xl border border-white/15 bg-black/80 px-5 py-4 backdrop-blur-sm">
                        <Film className="h-7 w-7 text-white/80" aria-hidden="true" />
                        <p className="text-sm font-medium text-white">
                          Pemutar video pratinjau tidak dapat memuat aliran langsung
                        </p>
                        <p className="text-xs text-white/70 leading-relaxed">
                          Gunakan Force Stream untuk memaksa pemutar &lt;video&gt; mencoba jalur alternatif atau unduh file melalui panel kanan.
                        </p>
                        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void triggerForceStream({
                                url: media.sourceUrl || targetUrl || '',
                                seedMediaUrl: selectedActiveVariant?.url || activeItem.mediaUrl,
                                seedThumbnailUrl: activeItem.thumbnailUrl,
                                seedVariants: activeItem.variants,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#09090B] hover:bg-white/90 transition-colors cursor-pointer"
                          >
                            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Force Stream</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMainVideoFailed(false)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Muat Ulang Pemutar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <video
                      key={inlineMediaUrl}
                      src={inlineMediaUrl}
                      poster={
                        activeItem.thumbnailUrl
                          ? buildProxyUrl(activeItem.thumbnailUrl, `poster_${activeItem.id}.jpg`, 'inline')
                          : undefined
                      }
                      controls
                      playsInline
                      preload="metadata"
                      onError={() => setMainVideoFailed(true)}
                      style={{
                        filter:
                          brightness !== 100 || contrast !== 100
                            ? `brightness(${brightness}%) contrast(${contrast}%)`
                            : undefined,
                        transform:
                          zoomScale !== 1 ? `scale(${zoomScale})` : undefined,
                      }}
                      className="max-h-[540px] w-full object-contain mx-auto bg-black origin-center transition-transform duration-150 ease-out"
                    />
                  )
                ) : mainImageFailed ? (
                  <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-[#F4F4F5] dark:bg-[#121216] p-6 text-center">
                    <ImageIcon className="h-8 w-8 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                    <p className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                      Pratinjau gambar tidak tersedia langsung
                    </p>
                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      Gunakan tombol Unduh di sebelah kanan untuk menyimpan file HD.
                    </p>
                  </div>
                ) : (
                  <img
                    key={inlineMediaUrl}
                    src={inlineMediaUrl}
                    alt={`Media Instagram oleh @${media.authorUsername} slide ${activeIndex + 1}`}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setMainImageFailed(true)}
                    style={{
                      filter: buildCssFilterString({
                        brightness,
                        contrast,
                        grayscale: filterGrayscale,
                        sepia: filterSepia,
                        invert: filterInvert,
                      }),
                      transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomScale})`,
                    }}
                    className={`max-h-[540px] w-full object-contain mx-auto origin-center ${
                      isPanning ? 'transition-none' : 'transition-transform duration-150 ease-out'
                    }`}
                  />
                )}

                {isCarousel && (
                  <>
                    <div className="absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
                      <label
                        className={`pointer-events-auto inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer select-none min-h-[34px] backdrop-blur-sm ${
                          selectedIndices.has(activeIndex)
                            ? 'border-white bg-white text-[#09090B]'
                            : 'border-white/20 bg-black/75 text-white hover:border-white/50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedIndices.has(activeIndex)}
                          onChange={() => toggleSlideSelected(activeIndex)}
                          aria-label={`Pilih slide ${activeIndex + 1} untuk unduhan massal`}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            selectedIndices.has(activeIndex)
                              ? 'border-[#09090B] bg-[#09090B] text-white'
                              : 'border-white/50 bg-transparent'
                          }`}
                        >
                          {selectedIndices.has(activeIndex) && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-mono-tabular whitespace-nowrap">
                          Pilih Slide {String(activeIndex + 1).padStart(2, '0')} / {String(media.items.length).padStart(2, '0')}
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={downloadProgress?.status === 'downloading'}
                        onClick={() => void startSingleDownload(activeItem, activeIndex, selectedFormat)}
                        aria-label={`Unduh langsung slide ${activeIndex + 1}`}
                        title={`Unduh langsung slide ${activeIndex + 1}`}
                        className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/75 px-3 py-1.5 text-xs font-medium text-white hover:bg-black disabled:opacity-50 transition-colors cursor-pointer min-h-[34px] backdrop-blur-sm whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unduh Slide</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((prev) => (prev - 1 + media.items.length) % media.items.length)
                      }
                      aria-label="Slide sebelumnya"
                      className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white hover:bg-black transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveIndex((prev) => (prev + 1) % media.items.length)}
                      aria-label="Slide berikutnya"
                      className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white hover:bg-black transition-colors cursor-pointer"
                    >
                      <ChevronRight className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </motion.div>
              )}

              {(() => {
                const safeInstagramUrl = extractValidInstagramUrl(media.sourceUrl);
                const showZoomControls =
                  !(activeItem.type === 'image' && mainImageFailed) &&
                  !(activeItem.type === 'video' && mainVideoFailed);
                if (!safeInstagramUrl && !showZoomControls) return null;

                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-xs dark:border-[#27272A] dark:bg-[#09090B]">
                    <div className="flex flex-wrap items-center gap-2.5 text-[#52525B] dark:text-[#A1A1AA]">
                      {safeInstagramUrl && (
                        <a
                          href={safeInstagramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-2.5 h-8 text-xs font-medium text-[#27272A] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#D4D4D8] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09090B] dark:focus-visible:ring-[#FAFAFA]"
                        >
                          <ExternalLink className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                          <span>{isThreadsPlatform ? 'Lihat di Threads' : 'Lihat di Instagram'}</span>
                        </a>
                      )}
                      {isReelContext && (
                        <button
                          type="button"
                          disabled={forceStreamStatus === 'probing'}
                          onClick={() =>
                            void triggerForceStream({
                              url: media.sourceUrl || targetUrl || '',
                              seedMediaUrl: selectedActiveVariant?.url || activeItem.mediaUrl,
                              seedThumbnailUrl: activeItem.thumbnailUrl,
                              seedVariants: activeItem.variants,
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                            forceStreamStatus === 'playing'
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                          }`}
                        >
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {forceStreamStatus === 'probing'
                              ? 'Memindai...'
                              : forceStreamStatus === 'playing'
                                ? 'Force Stream Aktif'
                                : 'Force Stream'}
                          </span>
                        </button>
                      )}
                      {showZoomControls && activeItem.type === 'image' && !hasForcedVideoStream && zoomScale > 1 && (
                        <span className="text-[#52525B] dark:text-[#71717A]">Seret gambar untuk geser</span>
                      )}
                    </div>

                    {showZoomControls && (
                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          disabled={zoomScale <= 0.5}
                          onClick={() => applyZoom(zoomScale - 0.25)}
                          aria-label="Perkecil pratinjau"
                          title="Perkecil pratinjau"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        <input
                          type="range"
                          min={0.5}
                          max={3}
                          step={0.05}
                          value={zoomScale}
                          onChange={(e) => applyZoom(Number(e.target.value))}
                          aria-label="Tingkat perbesaran pratinjau"
                          className="w-24 sm:w-28 accent-[#09090B] dark:accent-[#FAFAFA] cursor-pointer"
                        />

                        <span className="w-11 text-right font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                          {Math.round(zoomScale * 100)}%
                        </span>

                        <button
                          type="button"
                          disabled={zoomScale >= 3}
                          onClick={() => applyZoom(zoomScale + 0.25)}
                          aria-label="Perbesar pratinjau"
                          title="Perbesar pratinjau"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {(zoomScale !== 1 || panOffset.x !== 0 || panOffset.y !== 0) && (
                          <button
                            type="button"
                            onClick={handleResetZoom}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 h-8 text-[11px] font-medium text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>100%</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {effectiveIsVideo && videoStreamDetection?.requiresSpecialPlayer && (
                <div
                  role="status"
                  aria-live="polite"
                  className="border-t border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs dark:border-amber-400/25 dark:bg-amber-500/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Kualitas Stream</span>
                    </div>
                    <span className="rounded border border-amber-500/40 bg-white/80 px-2 py-0.5 text-[11px] font-mono-tabular font-semibold text-amber-900 dark:border-amber-400/30 dark:bg-[#121216] dark:text-amber-300">
                      {videoStreamDetection.qualityStatusLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                    {videoStreamDetection.specialPlayerReason}
                  </p>
                  <p className="mt-1 text-[10px] font-mono-tabular text-amber-800/80 dark:text-amber-300/80 break-all">
                    Deteksi: {videoStreamDetection.streamTypeLabel} ({videoStreamDetection.detectionSource}) · MIME: {videoStreamDetection.mimeType} · Codec: {videoStreamDetection.codecs}
                  </p>
                </div>
              )}
            </div>

            {/* Brightness, Contrast & Static Image Processing Filters */}
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-3 dark:border-[#27272A] dark:bg-[#09090B]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                  <span>Penyesuaian Tampilan</span>
                  <span className="text-[#52525B] dark:text-[#71717A] font-normal">
                    · {activeItem.type === 'image' ? 'Diterapkan saat unduh foto' : 'Pratinjau studio'}
                  </span>
                </div>
                {(brightness !== 100 ||
                  contrast !== 100 ||
                  (activeItem.type === 'image' &&
                    (filterGrayscale || filterSepia || filterInvert))) && (
                  <button
                    type="button"
                    onClick={() => {
                      setBrightness(100);
                      setContrast(100);
                      setFilterGrayscale(false);
                      setFilterSepia(false);
                      setFilterInvert(false);
                    }}
                    className="inline-flex items-center gap-1 text-xs text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="preview-brightness" className="text-[#52525B] dark:text-[#A1A1AA]">
                      Kecerahan
                    </label>
                    <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">{brightness}%</span>
                  </div>
                  <input
                    id="preview-brightness"
                    type="range"
                    min={50}
                    max={150}
                    step={1}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-full accent-[#09090B] dark:accent-[#FAFAFA] cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="preview-contrast" className="text-[#52525B] dark:text-[#A1A1AA]">
                      Kontras
                    </label>
                    <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">{contrast}%</span>
                  </div>
                  <input
                    id="preview-contrast"
                    type="range"
                    min={50}
                    max={150}
                    step={1}
                    value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                    className="w-full accent-[#09090B] dark:accent-[#FAFAFA] cursor-pointer"
                  />
                </div>
              </div>

              {activeItem.type === 'image' && (
                <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">Filter Gambar</span>
                    <span className="font-mono-tabular text-[#52525B] dark:text-[#71717A]">
                      {[
                        filterGrayscale ? 'Grayscale' : null,
                        filterSepia ? 'Sepia' : null,
                        filterInvert ? 'Invert' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Normal'}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Filter pemrosesan gambar statis"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <button
                      type="button"
                      aria-pressed={!filterGrayscale && !filterSepia && !filterInvert}
                      onClick={() => {
                        setFilterGrayscale(false);
                        setFilterSepia(false);
                        setFilterInvert(false);
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                        !filterGrayscale && !filterSepia && !filterInvert
                          ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      Normal
                    </button>
                    <button
                      type="button"
                      aria-pressed={filterGrayscale}
                      onClick={() => setFilterGrayscale((prev) => !prev)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                        filterGrayscale
                          ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      Grayscale
                    </button>
                    <button
                      type="button"
                      aria-pressed={filterSepia}
                      onClick={() => setFilterSepia((prev) => !prev)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                        filterSepia
                          ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      Sepia
                    </button>
                    <button
                      type="button"
                      aria-pressed={filterInvert}
                      onClick={() => setFilterInvert((prev) => !prev)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                        filterInvert
                          ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      Invert
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isCarousel && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-[#09090B] dark:text-[#FAFAFA] cursor-pointer select-none min-h-[28px]">
                      <input
                        type="checkbox"
                        checked={selectedIndices.size === media.items.length && media.items.length > 0}
                        onChange={handleSelectAllToggle}
                        aria-label="Pilih semua slide carousel"
                        className="h-4 w-4 rounded border-[#D4D4D8] bg-white accent-[#09090B] dark:border-[#3F3F46] dark:bg-[#09090B] dark:accent-[#FAFAFA] cursor-pointer"
                      />
                      <span>
                        {selectedIndices.size === media.items.length
                          ? 'Semua Dipilih'
                          : 'Pilih Semua'}
                      </span>
                    </label>
                    <span aria-hidden="true" className="text-[#A1A1AA] dark:text-[#52525B]">·</span>
                    <span className="font-mono-tabular">
                      Slide {String(activeIndex + 1).padStart(2, '0')} / {String(media.items.length).padStart(2, '0')}
                      {' · '}
                      {selectedIndices.size} dipilih
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    {selectedIndices.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedIndices(new Set())}
                        className="text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    )}

                    <div
                      role="group"
                      aria-label="Mode tampilan slide carousel"
                      className="inline-flex items-center gap-0.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-0.5 dark:border-[#27272A] dark:bg-[#09090B]"
                    >
                      <button
                        type="button"
                        onClick={() => setCarouselViewMode('grid')}
                        aria-label="Tampilan grid"
                        aria-pressed={carouselViewMode === 'grid'}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer min-h-[28px] ${
                          carouselViewMode === 'grid'
                            ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Grid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCarouselViewMode('list')}
                        aria-label="Tampilan daftar"
                        aria-pressed={carouselViewMode === 'list'}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer min-h-[28px] ${
                          carouselViewMode === 'list'
                            ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                        }`}
                      >
                        <List className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Daftar</span>
                      </button>
                    </div>
                  </div>
                </div>

                {carouselViewMode === 'grid' ? (
                  <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
                    {media.items.map((item, idx) => {
                      const isActive = idx === activeIndex;
                      const isSelected = selectedIndices.has(idx);
                      const thumbSrc = buildProxyUrl(
                        item.thumbnailUrl || item.mediaUrl,
                        `thumb_${item.id}.jpg`,
                        'inline'
                      );
                      const hasThumbError = failedThumbIds.has(item.id);

                      return (
                        <div
                          key={item.id}
                          className={`group relative overflow-hidden rounded-lg border transition-colors ${
                            isActive
                              ? 'border-[#09090B] bg-[#F4F4F5] dark:border-[#FAFAFA] dark:bg-[#1A1A20]'
                              : isSelected
                                ? 'border-[#52525B] bg-[#FAFAFA] dark:border-[#A1A1AA] dark:bg-[#121216]'
                                : 'border-[#E4E4E7] bg-[#FAFAFA] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#09090B] dark:hover:border-[#52525B]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveIndex(idx)}
                            aria-label={`Buka slide ${idx + 1} di pratinjau`}
                            className="block aspect-square w-full overflow-hidden cursor-pointer focus-visible:outline-none"
                          >
                            {hasThumbError ? (
                              <div className="flex h-full w-full items-center justify-center bg-[#F4F4F5] dark:bg-[#1A1A20]">
                                {item.type === 'video' ? (
                                  <Film className="h-5 w-5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                                ) : (
                                  <ImageIcon className="h-5 w-5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                                )}
                              </div>
                            ) : (
                              <img
                                src={thumbSrc}
                                alt={`Thumbnail slide ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedThumbIds((prev) => new Set(prev).add(item.id))
                                }
                                className="h-full w-full object-cover"
                              />
                            )}
                          </button>

                          <span className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono-tabular text-white">
                            {idx + 1}
                          </span>

                          <label
                            title={isSelected ? `Batal pilih slide ${idx + 1}` : `Pilih slide ${idx + 1}`}
                            className={`absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded border transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-white text-[#09090B]'
                                : 'border-white/40 bg-black/75 text-white hover:border-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSlideSelected(idx)}
                              aria-label={`Pilih slide ${idx + 1}`}
                              className="sr-only"
                            />
                            {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          </label>

                          <button
                            type="button"
                            onClick={() => {
                              void startSingleDownload(item, idx);
                            }}
                            aria-label={`Unduh slide ${idx + 1}`}
                            title={`Unduh slide ${idx + 1}`}
                            className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded border border-white/20 bg-black/75 text-white opacity-90 hover:bg-black transition-opacity cursor-pointer"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {media.items.map((item, idx) => {
                      const isActive = idx === activeIndex;
                      const isSelected = selectedIndices.has(idx);
                      const thumbSrc = buildProxyUrl(
                        item.thumbnailUrl || item.mediaUrl,
                        `thumb_${item.id}.jpg`,
                        'inline'
                      );
                      const hasThumbError = failedThumbIds.has(item.id);
                      const slideDuration = formatDuration(item.durationSec);
                      const itemDims =
                        item.width && item.height ? `${item.width}×${item.height}` : null;

                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                            isActive
                              ? 'border-[#09090B] bg-[#F4F4F5] dark:border-[#FAFAFA] dark:bg-[#1A1A20]'
                              : isSelected
                                ? 'border-[#A1A1AA] bg-white dark:border-[#71717A] dark:bg-[#121216]'
                                : 'border-[#E4E4E7] bg-[#FAFAFA] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#09090B] dark:hover:border-[#52525B]'
                          }`}
                        >
                          <label
                            title={isSelected ? `Batal pilih slide ${idx + 1}` : `Pilih slide ${idx + 1}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSlideSelected(idx)}
                              aria-label={`Pilih slide ${idx + 1}`}
                              className="h-4 w-4 rounded border-[#D4D4D8] bg-white accent-[#09090B] dark:border-[#3F3F46] dark:bg-[#121216] dark:accent-[#FAFAFA] cursor-pointer"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() => setActiveIndex(idx)}
                            aria-label={`Pratinjau slide ${idx + 1}`}
                            className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#121216] cursor-pointer"
                          >
                            {hasThumbError ? (
                              <div className="flex h-full w-full items-center justify-center bg-[#F4F4F5] dark:bg-[#1A1A20]">
                                {item.type === 'video' ? (
                                  <Film className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                                ) : (
                                  <ImageIcon className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                                )}
                              </div>
                            ) : (
                              <img
                                src={thumbSrc}
                                alt={`Thumbnail slide ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedThumbIds((prev) => new Set(prev).add(item.id))
                                }
                                className="h-full w-full object-cover"
                              />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] font-mono-tabular">
                              Slide {String(idx + 1).padStart(2, '0')}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] font-mono-tabular">
                              <span>{item.type === 'video' ? 'Video MP4' : 'Foto HD'}</span>
                              {itemDims && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{itemDims}</span>
                                </>
                              )}
                              {slideDuration && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{slideDuration}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveIndex(idx)}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap min-h-[34px] cursor-pointer ${
                                isActive
                                  ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                  : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                              }`}
                            >
                              {isActive ? 'Aktif' : 'Proses'}
                            </button>
                            <button
                              type="button"
                              disabled={downloadProgress?.status === 'downloading'}
                              onClick={() => {
                                void startSingleDownload(item, idx);
                              }}
                              aria-label={`Unduh slide ${idx + 1}`}
                              className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Metadata & Download Controls */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              {/* Dedicated Metadata Context Panel */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-4 dark:border-[#27272A] dark:bg-[#09090B]">
                <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] dark:border-[#27272A] pb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    <FileText className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                    <span>Panel Konteks & Metadata Postingan</span>
                  </div>
                  {media.shortcode && (
                    <span className="rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-mono-tabular text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]">
                      /{media.shortcode}
                    </span>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  {/* Author Row */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Akun Pembuat</span>
                    </span>
                    <a
                      href={
                        isThreadsPlatform
                          ? `https://www.threads.com/@${media.authorUsername}`
                          : `https://www.instagram.com/${media.authorUsername}/`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#09090B] dark:text-[#FAFAFA] hover:underline flex items-center gap-1"
                    >
                      <span>@{media.authorUsername}</span>
                      {media.authorFullName && (
                        <span className="text-[#52525B] dark:text-[#A1A1AA] font-normal">
                          ({media.authorFullName})
                        </span>
                      )}
                      <ExternalLink className="h-3 w-3 text-[#52525B]" aria-hidden="true" />
                    </a>
                  </div>

                  {/* Timestamp Row */}
                  {media.timestamp && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Waktu Unggah</span>
                      </span>
                      <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                        {formatPostTimestamp(media.timestamp)}
                      </span>
                    </div>
                  )}

                  {/* Media Type & Slide Count Row */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">Jenis Konten</span>
                    <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                      {formatMediaKindLabel(media.mediaType)} · {media.items.length} {media.items.length > 1 ? 'slide' : 'berkas'}
                    </span>
                  </div>

                  {/* Auto-Detected Video Stream Format & Kualitas Stream Status */}
                  {effectiveIsVideo && videoStreamDetection && (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#52525B] dark:text-[#A1A1AA]">Format Stream</span>
                        <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                          {videoStreamDetection.streamTypeLabel}
                        </span>
                      </div>
                      {videoStreamDetection.requiresSpecialPlayer && (
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2">
                          <span className="font-medium text-amber-800 dark:text-amber-300">
                            Kualitas Stream
                          </span>
                          <span className="font-mono-tabular text-[11px] font-semibold text-amber-900 dark:text-amber-200 text-right">
                            {videoStreamDetection.qualityStatusLabel}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Caption Box */}
                <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      <span>Caption Asli</span>
                      {media.caption && (
                        <span className="font-mono-tabular text-[11px] text-[#71717A]">
                          ({media.caption.length} karakter)
                        </span>
                      )}
                    </div>
                    {media.caption && (
                      <button
                        type="button"
                        onClick={handleCopyCaption}
                        className="inline-flex items-center gap-1 text-xs text-[#09090B] dark:text-[#FAFAFA] hover:underline underline-offset-4 cursor-pointer"
                      >
                        {copiedCaption ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <p className="max-h-36 overflow-y-auto rounded-lg border border-[#E4E4E7] bg-white p-3 text-xs text-[#27272A] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#D4D4D8] leading-relaxed whitespace-pre-line">
                    {media.caption || 'Tidak ada caption pada postingan ini.'}
                  </p>
                </div>
              </div>

              {isReelContext && (forceStreamActive || activeItem.type === 'image' || mainVideoFailed) && (
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-2.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Force Stream Fallback (Reels)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {forceStreamCandidates.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setForceStreamTransport((prev) =>
                              prev === 'proxy' ? 'direct' : 'proxy'
                            )
                          }
                          className="rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 text-[10px] font-mono-tabular text-[#52525B] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] cursor-pointer"
                        >
                          {forceStreamTransport === 'proxy' ? 'Mode: Proxy' : 'Mode: Direct CDN'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={forceStreamStatus === 'probing'}
                        onClick={() =>
                          void triggerForceStream({
                            url: media.sourceUrl || targetUrl || '',
                            seedMediaUrl: selectedActiveVariant?.url || activeItem.mediaUrl,
                            seedThumbnailUrl: activeItem.thumbnailUrl,
                            seedVariants: activeItem.variants,
                          })
                        }
                        className="rounded-md border border-[#09090B] bg-[#09090B] px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA] hover:bg-[#27272A] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] disabled:opacity-60 cursor-pointer"
                      >
                        {forceStreamStatus === 'probing' ? 'Memindai...' : 'Jalankan Force Stream'}
                      </button>
                    </div>
                  </div>
                  {forceStreamNote && (
                    <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                      {forceStreamNote}
                    </p>
                  )}
                  {forceStreamLogs.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-lg border border-[#E4E4E7] bg-white p-2 text-[10px] font-mono-tabular text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] space-y-0.5">
                      {forceStreamLogs.map((line, i) => (
                        <p key={`fs_log_${i}`} className="break-all">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isReelContext &&
                reelAccessDetection?.isPrivateOrRestricted &&
                reelAccessDetection.metadataLoadFailed &&
                !hasForcedVideoStream && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-2 dark:border-amber-400/30 dark:bg-amber-500/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-amber-900 dark:text-amber-200">
                        Reels Terdeteksi {reelAccessDetection.status === 'private' ? 'Private' : 'Restricted'}
                      </span>
                      <button
                        type="button"
                        onClick={onOpenCookieTutorial || onOpenSessionModal}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#09090B] px-3 py-1.5 text-[11px] font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] transition-colors cursor-pointer"
                      >
                        <KeyRound className="h-3 w-3" aria-hidden="true" />
                        <span>Buka Tutorial Cookie</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                      {reelAccessDetection.reason}
                    </p>
                  </div>
                )}

              {videoStreamDetection && (
                <VideoStreamDiagnosticPanel
                  analysis={videoStreamDetection}
                  isPreviewFailed={mainVideoFailed || activeItem.type !== 'video'}
                />
              )}

              <PayloadDiagnosticsPanel
                diagnostics={media.diagnostics}
                rawPayload={rawServerPayload ?? media}
                httpStatus={resolveHttpStatus}
                streamAnalysis={videoStreamDetection}
                onNotify={onNotify}
              />
            </div>

            {/* Resolution & Format Selector + Primary Download Actions */}
            <div className="space-y-4 border-t border-[#E4E4E7] dark:border-[#27272A] pt-5">
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    <span>Resolusi Media</span>
                    {selectedActiveVariant?.width && selectedActiveVariant?.height && (
                      <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">
                        {selectedActiveVariant.width}×{selectedActiveVariant.height}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeVariants.map((variant) => {
                      const isActiveVariant =
                        (selectedActiveVariant?.id || activeVariants[0].id) === variant.id;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          disabled={downloadProgress?.status === 'downloading'}
                          onClick={() =>
                            setSelectedVariantIds((prev) => ({
                              ...prev,
                              [activeItem.id]: variant.id,
                            }))
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-mono-tabular transition-colors whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer disabled:opacity-50 ${
                            isActiveVariant
                              ? 'border-[#09090B] bg-[#09090B] text-[#FAFAFA] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] font-medium'
                              : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
                          }`}
                        >
                          {variant.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                    <span>Format Unduhan</span>
                    {effectiveIsVideo && videoFormat === 'webm' && (
                      <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                        Konversi di browser
                      </span>
                    )}
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-1 dark:border-[#27272A] dark:bg-[#09090B]">
                    {effectiveIsVideo ? (
                      <>
                        <button
                          type="button"
                          disabled={downloadProgress?.status === 'downloading'}
                          onClick={() => setVideoFormat('mp4')}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-mono-tabular font-medium transition-colors whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer disabled:opacity-50 ${
                            videoFormat === 'mp4'
                              ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                          }`}
                        >
                          MP4 (Asli)
                        </button>
                        {webmSupported && (
                          <button
                            type="button"
                            disabled={downloadProgress?.status === 'downloading'}
                            onClick={() => setVideoFormat('webm')}
                            className={`rounded-lg px-3.5 py-1.5 text-xs font-mono-tabular font-medium transition-colors whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer disabled:opacity-50 ${
                              videoFormat === 'webm'
                                ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                            }`}
                          >
                            WEBM
                          </button>
                        )}
                      </>
                    ) : (
                      (['jpg', 'png', 'webp'] as ImageExportFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          disabled={downloadProgress?.status === 'downloading'}
                          onClick={() => setImageFormat(fmt)}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-mono-tabular font-medium transition-colors whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer disabled:opacity-50 ${
                            imageFormat === fmt
                              ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                          }`}
                        >
                          {fmt === 'jpg' ? 'JPG (Asli)' : fmt.toUpperCase()}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {downloadProgress && (
                <DownloadProgressBar
                  state={downloadProgress}
                  onCancel={handleCancelDownload}
                  onDismiss={() => setDownloadProgress(null)}
                />
              )}

              {(() => {
                const effectiveSizeBytes = downloadProgress?.totalBytes ?? metaSizeBytes;
                const latency = networkLatencyMs;
                const formatSize = (bytes: number) => {
                  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
                  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
                };

                if (isProbingMeta && effectiveSizeBytes === null) {
                  return (
                    <div className="flex items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Menghitung estimasi waktu unduh...</span>
                    </div>
                  );
                }

                if (effectiveSizeBytes && latency !== null) {
                  const effectiveMbps =
                    downlinkMbps && downlinkMbps > 0
                      ? downlinkMbps
                      : Math.max(1.5, Math.min(40, 1200 / Math.max(latency, 30)));
                  const totalSec = latency / 1000 + (effectiveSizeBytes * 8) / (effectiveMbps * 1_000_000);
                  const timeLabel =
                    totalSec < 1
                      ? '< 1 dtk'
                      : totalSec < 60
                        ? `~${Math.round(totalSec)} dtk`
                        : `~${Math.floor(totalSec / 60)} mnt ${Math.round(totalSec % 60)} dtk`;

                  return (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] font-mono-tabular">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Estimasi unduh:</span>
                      <span className="text-[#09090B] dark:text-[#FAFAFA] font-medium">{timeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatSize(effectiveSizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>latensi {latency} ms</span>
                    </div>
                  );
                }

                if (latency !== null) {
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] font-mono-tabular">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Latensi jaringan: {latency} ms</span>
                      <span aria-hidden="true">·</span>
                      <span>ukuran berkas belum tersedia dari CDN</span>
                    </div>
                  );
                }

                return null;
              })()}

              <button
                type="button"
                disabled={downloadProgress?.status === 'downloading'}
                onClick={handleDownloadActive}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#09090B] px-5 py-3.5 text-sm font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] disabled:opacity-60 disabled:cursor-not-allowed transition-colors min-h-[48px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09090B] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-[#FAFAFA] dark:focus-visible:ring-offset-[#121216]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {downloadProgress?.status === 'downloading'
                    ? downloadProgress.percent !== null
                      ? `Mengunduh berkas... (${downloadProgress.percent}%)`
                      : 'Mengunduh berkas...'
                    : isCarousel
                      ? `Unduh Slide ${activeIndex + 1} (${selectedFormat.toUpperCase()})`
                      : effectiveIsVideo
                        ? `Unduh Video ${videoFormat.toUpperCase()}`
                        : `Unduh Foto ${imageFormat.toUpperCase()}`}
                </span>
              </button>

              {isCarousel && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs px-1 text-[#52525B] dark:text-[#A1A1AA] font-mono-tabular">
                    <span>Ringkasan Pilihan:</span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 font-medium text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA]">
                      <span>{selectedIndices.size} slide dipilih</span>
                      <span aria-hidden="true">·</span>
                      <span>~{formattedSelectedSizeMb} MB</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={selectedIndices.size === 0 || downloadProgress?.status === 'downloading'}
                      onClick={() => void handleBatchDownload(Array.from(selectedIndices), 'zip')}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] px-4 py-3 text-xs font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#1A1A20] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap min-h-[44px] cursor-pointer"
                    >
                      {selectedIndices.size > 1 ? (
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span className="font-mono-tabular">
                        {selectedIndices.size > 1
                          ? `Unduh Terpilih ZIP (${selectedIndices.size})`
                          : `Unduh Terpilih (${selectedIndices.size})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={downloadProgress?.status === 'downloading'}
                      onClick={() => void handleBatchDownload(media.items.map((_, i) => i), 'zip')}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] px-4 py-3 text-xs font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#1A1A20] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap min-h-[44px] cursor-pointer"
                    >
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-mono-tabular">
                        Unduh Semua ZIP ({media.items.length})
                      </span>
                    </button>
                  </div>

                  {selectedIndices.size > 1 && (
                    <button
                      type="button"
                      disabled={downloadProgress?.status === 'downloading'}
                      onClick={() =>
                        void handleBatchDownload(Array.from(selectedIndices), 'individual')
                      }
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs font-medium text-[#27272A] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#D4D4D8] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap min-h-[40px] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-mono-tabular">
                        Unduh Terpilih Satu per Satu ({selectedIndices.size} file)
                      </span>
                    </button>
                  )}
                </div>
              )}

              {effectiveIsVideo && (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={audioProgress !== null}
                    onClick={handleExtractAudio}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] px-5 py-3 text-sm font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#1A1A20] dark:text-[#FAFAFA] dark:hover:border-[#52525B] disabled:opacity-75 transition-colors min-h-[46px] cursor-pointer"
                  >
                    <Music className="h-4 w-4 text-[#09090B] dark:text-[#FAFAFA]" aria-hidden="true" />
                    <span>
                      {audioProgress !== null
                        ? `${audioStageLabel} (${audioProgress}%)`
                        : activeItem.audioUrl
                          ? 'Ekstrak & Unduh Audio (M4A)'
                          : 'Ekstrak & Unduh Audio Reels'}
                    </span>
                  </button>

                  {audioProgress !== null && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#27272A]">
                      <div
                        className="h-full bg-[#09090B] dark:bg-[#FAFAFA] transition-all duration-150"
                        style={{ width: `${audioProgress}%` }}
                      />
                    </div>
                  )}

                  {audioError && (
                    <p className="text-xs text-[#DC2626] dark:text-[#FF4D4D] flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{audioError}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {renderStageContent()}
    </AnimatePresence>
  );
};
