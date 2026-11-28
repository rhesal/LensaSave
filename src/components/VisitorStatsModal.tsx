import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Monitor,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import {
  clearVisitsLog,
  exportVisitsLogCSV,
  exportVisitsLogJSON,
  fetchServerAnalytics,
  getVisitorRecord,
  getVisitsLog,
  loadAnalyticsConfig,
  saveAnalyticsConfig,
  type AnalyticsConfig,
  type ServerAnalyticsStats,
  type VisitLogEntry,
  type VisitorRecord,
} from '../utils/visitorAnalytics';

interface VisitorStatsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type TabType = 'overview' | 'identity' | 'external';

function formatDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return isoString;
  }
}

export const VisitorStatsModal: React.FC<VisitorStatsModalProps> = ({
  isOpen,
  onClose,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [record, setRecord] = useState<VisitorRecord | null>(null);
  const [logs, setLogs] = useState<VisitLogEntry[]>([]);
  const [serverStats, setServerStats] = useState<ServerAnalyticsStats | null>(null);
  const [isRefreshingServer, setIsRefreshingServer] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const [config, setConfig] = useState<AnalyticsConfig>(() => loadAnalyticsConfig());
  const [provider, setProvider] = useState<'built-in' | 'plausible' | 'umami'>(config.provider);
  const [scriptUrl, setScriptUrl] = useState(config.scriptUrl || '');
  const [siteId, setSiteId] = useState(config.siteId || '');

  const loadAllData = useCallback(async () => {
    setRecord(getVisitorRecord());
    setLogs(getVisitsLog());
    const current = loadAnalyticsConfig();
    setConfig(current);
    setProvider(current.provider);
    setScriptUrl(current.scriptUrl || '');
    setSiteId(current.siteId || '');

    setIsRefreshingServer(true);
    const stats = await fetchServerAnalytics();
    setServerStats(stats);
    setIsRefreshingServer(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadAllData();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, loadAllData]);

  if (!isOpen || !record) return null;

  const handleCopyId = () => {
    if (!record.visitorId) return;
    navigator.clipboard.writeText(record.visitorId).then(() => {
      setCopiedId(true);
      onNotify('ID Pengunjung tersalin ke clipboard');
      window.setTimeout(() => setCopiedId(false), 2000);
    }).catch(() => {
      onNotify('Gagal menyalin ID');
    });
  };

  const handleClearLogs = () => {
    if (window.confirm('Bersihkan riwayat log kunjungan lokal di browser ini?')) {
      clearVisitsLog();
      setLogs([]);
      onNotify('Log kunjungan lokal berhasil dibersihkan');
    }
  };

  const handleExportCSV = () => {
    if (logs.length === 0) {
      onNotify('Belum ada log kunjungan untuk diekspor');
      return;
    }
    exportVisitsLogCSV();
    onNotify('Log kunjungan diekspor ke file CSV');
  };

  const handleExportJSON = () => {
    exportVisitsLogJSON();
    onNotify('Profil & log analitik diekspor ke file JSON');
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveAnalyticsConfig({
      provider,
      scriptUrl: scriptUrl.trim(),
      siteId: siteId.trim(),
    });
    setConfig(updated);
    onNotify('Konfigurasi analitik berhasil disimpan');
  };

  // Compute breakdown totals for visual percentage bars
  const totalDeviceVisits = serverStats
    ? Object.values(serverStats.deviceBreakdown).reduce((a, b) => a + b, 0)
    : logs.length || 1;

  const totalBrowserVisits = serverStats
    ? Object.values(serverStats.browserBreakdown).reduce((a, b) => a + b, 0)
    : logs.length || 1;

  const totalReferrerVisits = serverStats
    ? Object.values(serverStats.referrerBreakdown).reduce((a, b) => a + b, 0)
    : logs.length || 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="visitor-stats-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 shadow-2xl dark:border-[#27272A] dark:bg-[#121216] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] dark:border-[#27272A] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#1A1A20]">
              <BarChart3 className="h-5 w-5 text-[#09090B] dark:text-[#FAFAFA]" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="visitor-stats-title" className="font-display text-base sm:text-lg font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  Statistik & Analitik Pengunjung
                </h2>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live
                </span>
              </div>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                Pemantauan trafik anonim, performa sistem, dan identitas sesi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup statistik pengunjung"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#1A1A20] dark:hover:text-[#FAFAFA] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1.5 border-b border-[#E4E4E7] dark:border-[#27272A] pt-3 pb-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ikhtisar Global</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('identity')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
              activeTab === 'identity'
                ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Identitas Anda & Log ({logs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('external')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
              activeTab === 'external'
                ? 'bg-[#09090B] text-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Penyedia Eksternal</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAllData()}
            disabled={isRefreshingServer}
            title="Segarkan data analitik"
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshingServer ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">Segarkan</span>
          </button>
        </div>

        {/* Tab Content Body */}
        <div className="mt-4 flex-1 overflow-y-auto pr-1 space-y-5">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* Primary KPI Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pengunjung Unik</span>
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono-tabular text-xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                    {serverStats ? serverStats.uniqueVisitorsCount : 1}
                  </p>
                  <span className="text-[10px] text-[#71717A]">Total perangkat unik</span>
                </div>

                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Total Kunjungan</span>
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono-tabular text-xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                    {serverStats ? serverStats.totalVisits : record.visitCount}
                  </p>
                  <span className="text-[10px] text-[#71717A]">Sesi terdaftar server</span>
                </div>

                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Link Diekstrak</span>
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono-tabular text-xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                    {serverStats ? serverStats.totalResolves : 0}
                  </p>
                  <span className="text-[10px] text-[#71717A]">Ekstraksi Instagram</span>
                </div>

                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="flex items-center gap-1.5">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>File Diunduh</span>
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono-tabular text-xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                    {serverStats ? serverStats.totalDownloads : 0}
                  </p>
                  <span className="text-[10px] text-[#71717A]">Unduhan media selesai</span>
                </div>
              </div>

              {/* Visual Distribution Breakdowns */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Device Breakdown */}
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#09090B] space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    <span className="flex items-center gap-1.5">
                      <Monitor className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                      <span>Distribusi Perangkat</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#71717A]">
                      {totalDeviceVisits} sampel
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {(['Mobile', 'Desktop', 'Tablet'] as const).map((device) => {
                      const count = serverStats?.deviceBreakdown[device] || (record.deviceType === device ? 1 : 0);
                      const pct = totalDeviceVisits > 0 ? Math.round((count / totalDeviceVisits) * 100) : 0;
                      return (
                        <div key={device} className="space-y-1">
                          <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                            <span className="flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA]">
                              {device === 'Mobile' ? (
                                <Smartphone className="h-3 w-3" />
                              ) : device === 'Tablet' ? (
                                <Tablet className="h-3 w-3" />
                              ) : (
                                <Monitor className="h-3 w-3" />
                              )}
                              <span>{device}</span>
                            </span>
                            <span className="text-[#09090B] dark:text-[#FAFAFA]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#09090B] dark:bg-[#FAFAFA] transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(pct, count > 0 ? 4 : 0))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Top Browsers */}
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#09090B] space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    <span className="flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                      <span>Peramban (Browser)</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#71717A]">
                      {totalBrowserVisits} sampel
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {Object.entries(serverStats?.browserBreakdown || { [record.browser]: 1 })
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 4)
                      .map(([browserName, count], idx) => {
                        const pct = totalBrowserVisits > 0 ? Math.round((count / totalBrowserVisits) * 100) : 0;
                        return (
                          <div key={`browser-${browserName}-${idx}`} className="space-y-1">
                            <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                              <span className="text-[#52525B] dark:text-[#A1A1AA]">{browserName}</span>
                              <span className="text-[#09090B] dark:text-[#FAFAFA]">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#09090B] dark:bg-[#FAFAFA] transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(pct, count > 0 ? 4 : 0))}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>

              {/* Traffic Sources (Referrer Breakdown) */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#09090B] space-y-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  <span className="flex items-center gap-1.5">
                    <Server className="h-3.5 w-3.5 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                    <span>Sumber Trafik (Referrer)</span>
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#71717A]">
                    {totalReferrerVisits} rujukan
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {Object.entries(serverStats?.referrerBreakdown || { [record.referrer]: 1 })
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([refName, count], idx) => {
                      const pct = totalReferrerVisits > 0 ? Math.round((count / totalReferrerVisits) * 100) : 0;
                      return (
                        <div key={`referrer-${refName}-${idx}`} className="rounded-lg border border-[#E4E4E7] bg-white p-2.5 dark:border-[#27272A] dark:bg-[#121216] space-y-1.5">
                          <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                            <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate" title={refName}>
                              {refName}
                            </span>
                            <span className="text-[#52525B] dark:text-[#A1A1AA]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#F4F4F5] dark:bg-[#1A1A20] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#09090B] dark:bg-[#FAFAFA] transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(pct, count > 0 ? 4 : 0))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Live Server Status Bar */}
              {serverStats && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2.5 text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#A1A1AA] font-mono-tabular">
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Server Uptime: {Math.floor(serverStats.serverUptimeSec / 60)} menit</span>
                  </div>
                  <span>Aktivitas terakhir: {formatDate(serverStats.lastActive)}</span>
                </div>
              )}
            </div>
          )}

          {activeTab === 'identity' && (
            <div className="space-y-5">
              {/* Personal Visitor Profile Card */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#09090B] space-y-3">
                <div className="flex items-center justify-between border-b border-[#E4E4E7] dark:border-[#27272A] pb-2.5">
                  <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                    <span>Profil Sesi & Identitas Anonim Anda</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    className="inline-flex items-center gap-1 text-[11px] text-[#09090B] dark:text-[#FAFAFA] hover:underline cursor-pointer"
                  >
                    {copiedId ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-[#52525B] dark:text-[#A1A1AA]" />
                        <span>Salin ID</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">ID Anonim Unik:</span>
                    <p className="font-mono-tabular font-medium text-[#09090B] dark:text-[#FAFAFA] text-[11px] truncate" title={record.visitorId}>
                      {record.visitorId}
                    </p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">Frekuensi Kunjungan Anda:</span>
                    <p className="font-mono-tabular font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      {record.visitCount} kali berkunjung
                    </p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">Kunjungan Pertama:</span>
                    <p className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                      {formatDate(record.firstVisit)}
                    </p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">Sesi Terakhir:</span>
                    <p className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                      {formatDate(record.lastVisit)}
                    </p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">Perangkat & Sistem:</span>
                    <p className="text-[#09090B] dark:text-[#FAFAFA]">
                      {record.deviceType} · {record.os} ({record.browser})
                    </p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[#71717A]">Resolusi & Zona Waktu:</span>
                    <p className="font-mono-tabular text-[#09090B] dark:text-[#FAFAFA]">
                      {record.screenResolution} · {record.timezone}
                    </p>
                  </div>
                </div>
              </div>

              {/* Privacy Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3 text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#A1A1AA]">
                <ShieldCheck className="h-4 w-4 text-[#09090B] dark:text-[#FAFAFA] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  LensaSave mengutamakan privasi Anda: Identitas dilacak murni secara anonim melalui token sesi tanpa menyimpan alamat IP, nama, atau data pribadi yang dapat diidentifikasi secara langsung.
                </span>
              </div>

              {/* Local Visits History Table */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    Riwayat Kunjungan Lokal ({logs.length})
                  </h3>

                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      disabled={logs.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#09090B] hover:bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:bg-[#1A1A20] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                      <span>Ekspor CSV</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportJSON}
                      disabled={logs.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#09090B] hover:bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] dark:hover:bg-[#1A1A20] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <FileText className="h-3 w-3" aria-hidden="true" />
                      <span>Ekspor JSON</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleClearLogs}
                      disabled={logs.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:border-[#27272A] dark:bg-[#121216] dark:text-rose-400 dark:hover:bg-rose-950/20 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Bersihkan</span>
                    </button>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2 space-y-1.5 dark:border-[#27272A] dark:bg-[#09090B]">
                  {logs.length === 0 ? (
                    <p className="text-center text-xs text-[#52525B] dark:text-[#A1A1AA] py-4">
                      Belum ada riwayat kunjungan tercatat pada peramban ini.
                    </p>
                  ) : (
                    logs.map((log, index) => (
                      <div
                        key={log.id ? `${log.id}-${index}` : `log-${index}-${log.timestamp}`}
                        className="flex items-center justify-between text-[11px] font-mono-tabular text-[#52525B] dark:text-[#A1A1AA] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#121216] border border-[#E4E4E7]/60 dark:border-[#27272A]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                            {new Date(log.timestamp).toLocaleTimeString('id-ID')}
                          </span>
                          <span>·</span>
                          <span>{log.device}</span>
                          <span>({log.browser} / {log.os})</span>
                        </div>
                        <span className="truncate max-w-[140px] text-[10px] text-[#71717A]" title={log.referrer}>
                          Ref: {log.referrer}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'external' && (
            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  Integrasi Skrip Analitik Eksternal
                </h3>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1 leading-relaxed">
                  Pasang skrip analitik ringan yang menjaga privasi seperti Plausible Analytics atau Umami untuk memantau data trafik real-time di dasbor cloud Anda sendiri tanpa cookie pelacak pihak ketiga.
                </p>
              </div>

              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-3 dark:border-[#27272A] dark:bg-[#09090B]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1">
                      Penyedia Analitik
                    </label>
                    <select
                      value={provider}
                      onChange={(e) => setProvider(e.target.value as 'built-in' | 'plausible' | 'umami')}
                      className="w-full rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] focus:outline-none"
                    >
                      <option value="built-in">Bawaan LensaSave (Lokal + Server)</option>
                      <option value="plausible">Plausible Analytics</option>
                      <option value="umami">Umami Analytics</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1">
                      URL Skrip (Script URL)
                    </label>
                    <input
                      type="url"
                      value={scriptUrl}
                      onChange={(e) => setScriptUrl(e.target.value)}
                      placeholder={provider === 'plausible' ? 'https://plausible.io/js/script.js' : 'https://analytics.umami.is/script.js'}
                      className="w-full rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-mono-tabular text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] focus:outline-none"
                    />
                  </div>
                </div>

                {provider !== 'built-in' && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1">
                      {provider === 'plausible' ? 'Domain Situs (Data Domain)' : 'ID Website (Website ID)'}
                    </label>
                    <input
                      type="text"
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      placeholder={provider === 'plausible' ? 'lensasave.app' : '94db1234-abcd-...'}
                      className="w-full rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-mono-tabular text-[#09090B] dark:border-[#27272A] dark:bg-[#121216] dark:text-[#FAFAFA] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#09090B] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] transition-colors cursor-pointer"
                >
                  Simpan & Terapkan Konfigurasi
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
