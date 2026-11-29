import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Monitor,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { CookieGuideMethod } from '../utils/reelAccessDetector';

export type GuideMethod = CookieGuideMethod;

export interface CookieTutorialAlert {
  status: 'private' | 'restricted';
  reason: string;
  targetUrl?: string;
}

interface SessionModalProps {
  isOpen: boolean;
  initialSessionId: string;
  tutorialAlert?: CookieTutorialAlert | null;
  initialGuideMethod?: GuideMethod;
  autoScrollToTutorial?: boolean;
  onClose: () => void;
  onSave: (sessionId: string) => void;
  onClear: () => void;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  isOpen,
  initialSessionId,
  tutorialAlert = null,
  initialGuideMethod,
  autoScrollToTutorial = false,
  onClose,
  onSave,
  onClear,
}) => {
  const [value, setValue] = useState(initialSessionId);
  const [showValue, setShowValue] = useState(false);
  const [guideMethod, setGuideMethod] = useState<GuideMethod>(
    initialGuideMethod || 'android_browser'
  );
  const tutorialSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setValue(initialSessionId);
  }, [initialSessionId, isOpen]);

  useEffect(() => {
    if (isOpen && initialGuideMethod) {
      setGuideMethod(initialGuideMethod);
    }
  }, [isOpen, initialGuideMethod]);

  useEffect(() => {
    if (!isOpen || !autoScrollToTutorial) return;
    const timer = window.setTimeout(() => {
      tutorialSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [isOpen, autoScrollToTutorial, tutorialAlert]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(value.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 dark:bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-modal-title"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 shadow-2xl dark:border-[#27272A] dark:bg-[#121216]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#1A1A20]">
              <KeyRound className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA]" aria-hidden="true" />
            </div>
            <div>
              <h2 id="session-modal-title" className="font-display text-lg font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                Pengaturan Session Cookie (Opsional)
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                Untuk mengakses Instagram Story dan Reels privat atau terbatas
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan sesi"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#1A1A20] dark:hover:text-[#FAFAFA] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {tutorialAlert && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs dark:border-amber-400/35 dark:bg-amber-500/10"
          >
            <div className="flex items-start gap-2.5">
              {tutorialAlert.status === 'private' ? (
                <Lock className="h-4 w-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-amber-900 dark:text-amber-200">
                    Reels Terdeteksi Otomatis:
                  </span>
                  <span className="rounded border border-amber-500/40 bg-white/80 px-2 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase text-amber-900 dark:border-amber-400/30 dark:bg-[#121216] dark:text-amber-300">
                    {tutorialAlert.status === 'private' ? 'Private' : 'Restricted'}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                  {tutorialAlert.reason}
                </p>
                <p className="text-[11px] font-medium text-amber-950 dark:text-amber-100">
                  Anda diarahkan otomatis ke tutorial integrasi cookie di bawah. Ambil nilai{' '}
                  <span className="font-mono-tabular">sessionid</span> lalu tempel pada kolom input dan klik Simpan &amp; Aktifkan.
                </p>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div>
            <label htmlFor="sessionid-input" className="block text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1.5">
              Nilai Cookie <span className="font-mono-tabular text-[#52525B] dark:text-[#A1A1AA]">sessionid</span>
            </label>
            <div className="relative flex items-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] focus-within:border-[#09090B] dark:border-[#27272A] dark:bg-[#09090B] dark:focus-within:border-[#FAFAFA]">
              <input
                id="sessionid-input"
                type={showValue ? 'text' : 'password'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="Tempel nilai sessionid (atau sessionid=...) dari instagram.com"
                className="w-full bg-transparent px-3.5 py-3 pr-11 text-sm font-mono-tabular text-[#09090B] placeholder:text-[#71717A] dark:text-[#FAFAFA] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowValue((prev) => !prev)}
                aria-label={showValue ? 'Sembunyikan cookie' : 'Tampilkan cookie'}
                className="absolute right-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] cursor-pointer"
              >
                {showValue ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <section
            ref={tutorialSectionRef}
            aria-label="Panduan langkah demi langkah ekstraksi sessionid"
            className={`rounded-xl border p-4 space-y-3 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed transition-all ${
              tutorialAlert
                ? 'border-[#09090B]/40 bg-[#FAFAFA] ring-2 ring-[#09090B]/10 dark:border-[#FAFAFA]/40 dark:bg-[#09090B] dark:ring-[#FAFAFA]/10'
                : 'border-[#E4E4E7] bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#09090B]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <Info className="h-4 w-4 text-[#09090B] dark:text-[#FAFAFA] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  Panduan Langkah demi Langkah Ekstraksi <span className="font-mono-tabular">sessionid</span>
                </p>
                <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  Aplikasi Instagram Android tidak membuka cookie secara langsung. Gunakan salah satu metode browser berikut:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-lg border border-[#E4E4E7] bg-white p-1 dark:border-[#27272A] dark:bg-[#121216]">
              <button
                type="button"
                onClick={() => setGuideMethod('android_browser')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  guideMethod === 'android_browser'
                    ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Browser Android</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideMethod('android_inspect')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  guideMethod === 'android_inspect'
                    ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Inspect HP via PC</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideMethod('desktop_inspect')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  guideMethod === 'desktop_inspect'
                    ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Inspect Desktop</span>
              </button>
            </div>

            {guideMethod === 'android_browser' && (
              <div className="space-y-2.5">
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Pasang browser Android yang mendukung ekstensi atau DevTools, seperti{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Kiwi Browser</span> atau{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Mises Browser</span> (di Play Store).
                  </li>
                  <li>
                    Ketik langsung <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">https://www.instagram.com/accounts/login/</span> di bilah alamat agar tidak otomatis membuka aplikasi Instagram, lalu masuk ke akun Anda.
                  </li>
                  <li>
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Via Ekstensi (Paling Mudah):</span> Pasang ekstensi{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Cookie-Editor</span> dari Chrome Web Store di browser tersebut, ketuk ikon ekstensi saat berada di halaman Instagram, cari{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">sessionid</span>, lalu ketuk salin.
                  </li>
                  <li>
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Atau via DevTools Seluler:</span> Ketuk menu{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">⋮</span> &gt;{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Developer tools</span> &gt; tab{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Application</span> &gt;{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Cookies</span> &gt;{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">https://www.instagram.com</span>, lalu salin nilai{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">sessionid</span>.
                  </li>
                </ol>
              </div>
            )}

            {guideMethod === 'android_inspect' && (
              <div className="space-y-2.5">
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Aktifkan <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">USB Debugging</span> di Opsi Pengembang Android, lalu hubungkan HP ke PC dengan kabel USB.
                  </li>
                  <li>
                    Di HP, buka <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Chrome Android</span>, kunjungi{' '}
                    <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">instagram.com</span> dan login ke akun Anda.
                  </li>
                  <li>
                    Di Chrome PC, buka alamat <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">chrome://inspect/#devices</span>, lalu klik{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Inspect</span> pada tab Instagram dari perangkat Android Anda.
                  </li>
                  <li>
                    Pada jendela DevTools yang muncul, buka <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Application</span> &gt;{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Cookies</span> &gt;{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">https://www.instagram.com</span>, lalu salin kolom{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Value</span> pada baris{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">sessionid</span>.
                  </li>
                </ol>
              </div>
            )}

            {guideMethod === 'desktop_inspect' && (
              <div className="space-y-2.5">
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Buka <span className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">https://www.instagram.com</span> di browser PC (Chrome, Edge, atau Brave) dan pastikan sudah login.
                  </li>
                  <li>
                    Klik kanan di halaman lalu pilih <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Inspect</span> (atau tekan{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">F12</span> /{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">Ctrl+Shift+I</span>).
                  </li>
                  <li>
                    Buka tab <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Application</span> (di Firefox: <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Storage</span>) &gt;{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Cookies</span> &gt;{' '}
                    <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">https://www.instagram.com</span>.
                  </li>
                  <li>
                    Klik baris <span className="font-mono-tabular text-[#27272A] dark:text-[#D4D4D8]">sessionid</span>, salin nilainya (<span className="italic">Cookie Value</span>), lalu tempel pada kolom input di atas.
                  </li>
                </ol>
              </div>
            )}

            <div className="rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-[11px] text-[#52525B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA]">
              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">Catatan penting:</span> Cookie{' '}
              <span className="font-mono-tabular">sessionid</span> bertipe <span className="font-mono-tabular">HttpOnly</span> sehingga skrip konsol biasa (<span className="font-mono-tabular">document.cookie</span>) tidak dapat menampilkannya. Gunakan akun cadangan bila perlu dan jangan bagikan nilai cookie kepada orang lain.
            </div>
          </section>

          <div className="flex items-start gap-2.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            <ShieldCheck className="h-4 w-4 text-[#09090B] dark:text-[#FAFAFA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Cookie disimpan hanya di penyimpanan lokal browser Anda dan dikirim hanya saat permintaan ekstraksi berlangsung tanpa pernah dicatat di server.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E4E7] dark:border-[#27272A]">
            {initialSessionId ? (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] px-3.5 py-2 text-xs font-medium text-[#DC2626] dark:text-[#FF4D4D] hover:bg-[#DC2626]/10 dark:hover:bg-[#FF4D4D]/10 transition-colors cursor-pointer min-h-[40px]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hapus Sesi</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E4E4E7] px-4 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] dark:border-[#27272A] dark:text-[#FAFAFA] dark:hover:bg-[#1A1A20] transition-colors cursor-pointer min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!value.trim()}
                className="rounded-lg bg-[#09090B] px-5 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer min-h-[40px]"
              >
                Simpan & Aktifkan
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
