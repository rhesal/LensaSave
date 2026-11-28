export interface VisitorRecord {
  visitorId: string;
  firstVisit: string;
  lastVisit: string;
  visitCount: number;
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
  browser: string;
  os: string;
  referrer: string;
  screenResolution: string;
  timezone: string;
  language: string;
}

export interface VisitLogEntry {
  id: string;
  timestamp: string;
  device: string;
  browser: string;
  os: string;
  referrer: string;
}

export interface ServerAnalyticsStats {
  totalVisits: number;
  uniqueVisitorsCount: number;
  totalResolves: number;
  totalDownloads: number;
  deviceBreakdown: Record<string, number>;
  browserBreakdown: Record<string, number>;
  osBreakdown: Record<string, number>;
  referrerBreakdown: Record<string, number>;
  recentVisits: Array<{
    id: string;
    timestamp: string;
    device: string;
    browser: string;
    os: string;
    referrer: string;
  }>;
  serverUptimeSec: number;
  lastActive: string;
}

export interface AnalyticsConfig {
  provider: 'built-in' | 'plausible' | 'umami';
  scriptUrl?: string;
  siteId?: string;
}

const VISITOR_KEY = 'lensasave_visitor_meta_v1';
const CONFIG_KEY = 'lensasave_analytics_config_v1';
const VISITS_LOG_KEY = 'lensasave_visits_log_v1';
const SESSION_TOKEN_KEY = 'lensasave_active_session_token';

function detectDevice(): 'Mobile' | 'Tablet' | 'Desktop' {
  if (typeof navigator === 'undefined') return 'Desktop';
  const ua = navigator.userAgent;
  if (/Mobi|Android/i.test(ua)) return 'Mobile';
  if (/Tablet|iPad/i.test(ua)) return 'Tablet';
  return 'Desktop';
}

function detectBrowser(): string {
  if (typeof navigator === 'undefined') return 'Chrome';
  const ua = navigator.userAgent;
  if (/Firefox/i.test(ua)) return 'Firefox';
  if (/Edg/i.test(ua)) return 'Edge';
  if (/Chrome/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  if (/Opera|OPR/i.test(ua)) return 'Opera';
  return 'Lainnya';
}

function detectOS(): string {
  if (typeof navigator === 'undefined') return 'Windows';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Win/i.test(ua)) return 'Windows';
  if (/Mac/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Lainnya';
}

function detectReferrer(): string {
  if (typeof document === 'undefined' || !document.referrer) return 'Direct / Langsung';
  try {
    const url = new URL(document.referrer);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return 'Direct / Langsung';
  }
}

/**
 * Initializes or updates visitor record on page load.
 * Avoids duplicate visit counts within the same browser session or within 30 minutes.
 */
export function initVisitorTracking(): VisitorRecord {
  const now = new Date().toISOString();
  const deviceType = detectDevice();
  const browser = detectBrowser();
  const os = detectOS();
  const referrer = detectReferrer();
  const screenResolution = typeof window !== 'undefined' ? `${window.screen.width}×${window.screen.height}` : '1920×1080';
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  const language = typeof navigator !== 'undefined' ? navigator.language : 'id-ID';

  let record: VisitorRecord;
  let isNewSession = false;

  try {
    const sessionToken = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_TOKEN_KEY) : null;
    const raw = localStorage.getItem(VISITOR_KEY);

    if (raw) {
      const parsed = JSON.parse(raw) as VisitorRecord;
      const lastVisitTime = new Date(parsed.lastVisit).getTime();
      const timeDiffMinutes = (Date.now() - lastVisitTime) / (1000 * 60);

      // New session if no session token in this tab or more than 30 mins elapsed
      isNewSession = !sessionToken || timeDiffMinutes > 30;

      record = {
        ...parsed,
        lastVisit: now,
        visitCount: isNewSession ? (parsed.visitCount || 1) + 1 : parsed.visitCount || 1,
        deviceType,
        browser,
        os,
        referrer: parsed.referrer || referrer,
        screenResolution,
        timezone,
        language,
      };

      localStorage.setItem(VISITOR_KEY, JSON.stringify(record));
    } else {
      isNewSession = true;
      record = {
        visitorId: `anon_${Math.random().toString(36).substring(2, 10)}_${Date.now().toString(36)}`,
        firstVisit: now,
        lastVisit: now,
        visitCount: 1,
        deviceType,
        browser,
        os,
        referrer,
        screenResolution,
        timezone,
        language,
      };
      localStorage.setItem(VISITOR_KEY, JSON.stringify(record));
    }

    if (isNewSession) {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(SESSION_TOKEN_KEY, `session_${Date.now()}`);
      }
      logVisit(record);
      syncVisitWithServer(record, true);
    }
  } catch {
    record = {
      visitorId: 'anon_fallback',
      firstVisit: now,
      lastVisit: now,
      visitCount: 1,
      deviceType: 'Desktop',
      browser: 'Chrome',
      os: 'Windows',
      referrer: 'Direct',
      screenResolution: '1920×1080',
      timezone: 'Asia/Jakarta',
      language: 'id-ID',
    };
  }

  return record;
}

/**
 * Pure reader: Returns the stored VisitorRecord without mutating or inflating visit count.
 */
export function getVisitorRecord(): VisitorRecord {
  try {
    const raw = localStorage.getItem(VISITOR_KEY);
    if (raw) {
      return JSON.parse(raw) as VisitorRecord;
    }
  } catch {
    // Fallback below
  }
  return initVisitorTracking();
}

function logVisit(record: VisitorRecord) {
  try {
    const raw = localStorage.getItem(VISITS_LOG_KEY);
    const logs: VisitLogEntry[] = raw ? JSON.parse(raw) : [];
    logs.unshift({
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: record.lastVisit,
      device: record.deviceType,
      browser: record.browser,
      os: record.os,
      referrer: record.referrer,
    });
    localStorage.setItem(VISITS_LOG_KEY, JSON.stringify(logs.slice(0, 100)));
  } catch {
    // Ignore storage errors
  }
}

export function getVisitsLog(): VisitLogEntry[] {
  try {
    const raw = localStorage.getItem(VISITS_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let hasUpdatedLegacy = false;
    const normalized: VisitLogEntry[] = parsed.map((item, index) => {
      if (!item || typeof item !== 'object') {
        hasUpdatedLegacy = true;
        return {
          id: `log_legacy_${Date.now()}_${index}`,
          timestamp: new Date().toISOString(),
          device: 'Desktop',
          browser: 'Lainnya',
          os: 'Lainnya',
          referrer: 'Direct',
        };
      }

      if (!item.id) {
        hasUpdatedLegacy = true;
      }

      const id = typeof item.id === 'string' && item.id.trim()
        ? item.id
        : `log_${item.timestamp ? new Date(item.timestamp).getTime() : Date.now()}_${index}_${Math.random().toString(36).substring(2, 6)}`;

      return {
        id,
        timestamp: typeof item.timestamp === 'string' ? item.timestamp : new Date().toISOString(),
        device: typeof item.device === 'string' ? item.device : 'Desktop',
        browser: typeof item.browser === 'string' ? item.browser : 'Lainnya',
        os: typeof item.os === 'string' ? item.os : 'Lainnya',
        referrer: typeof item.referrer === 'string' ? item.referrer : 'Direct',
      };
    });

    if (hasUpdatedLegacy) {
      try {
        localStorage.setItem(VISITS_LOG_KEY, JSON.stringify(normalized.slice(0, 100)));
      } catch {
        // Ignore
      }
    }

    return normalized;
  } catch {
    return [];
  }
}

export function clearVisitsLog(): void {
  try {
    localStorage.removeItem(VISITS_LOG_KEY);
  } catch {
    // Ignore
  }
}

export function exportVisitsLogCSV(): void {
  const logs = getVisitsLog();
  if (logs.length === 0) return;

  const header = ['ID', 'Waktu (ISO)', 'Waktu Lokal', 'Perangkat', 'Browser', 'Sistem Operasi', 'Sumber Referrer'];
  const rows = logs.map((l) => [
    `"${l.id}"`,
    `"${l.timestamp}"`,
    `"${new Date(l.timestamp).toLocaleString('id-ID')}"`,
    `"${l.device}"`,
    `"${l.browser}"`,
    `"${l.os}"`,
    `"${l.referrer}"`,
  ]);

  const csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lensasave_visitor_logs_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportVisitsLogJSON(): void {
  const logs = getVisitsLog();
  const record = getVisitorRecord();
  const payload = {
    exportedAt: new Date().toISOString(),
    visitorProfile: record,
    logs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lensasave_analytics_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function syncVisitWithServer(record: VisitorRecord, isNewSession = true) {
  try {
    await fetch('/api/analytics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: record.visitorId,
        deviceType: record.deviceType,
        browser: record.browser,
        os: record.os,
        referrer: record.referrer,
        isNewSession,
      }),
      keepalive: true,
    });
  } catch {
    // Offline or server unreachable
  }
}

export async function fetchServerAnalytics(): Promise<ServerAnalyticsStats | null> {
  try {
    const res = await fetch('/api/analytics/stats');
    if (!res.ok) return null;
    return (await res.json()) as ServerAnalyticsStats;
  } catch {
    return null;
  }
}

export function trackClientEvent(eventType: 'resolve' | 'download'): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/analytics/event', JSON.stringify({ eventType }));
    } else {
      fetch('/api/analytics/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType }),
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Ignore
  }
}

export function loadAnalyticsConfig(): AnalyticsConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { provider: 'built-in' };
    return JSON.parse(raw);
  } catch {
    return { provider: 'built-in' };
  }
}

export function saveAnalyticsConfig(config: AnalyticsConfig): AnalyticsConfig {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    applyAnalyticsConfig(config);
  } catch {
    // Ignore
  }
  return config;
}

export function applyAnalyticsConfig(config: AnalyticsConfig) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('external-analytics-script');
  if (existing) existing.remove();

  if (config.provider === 'plausible' && config.scriptUrl && config.siteId) {
    const script = document.createElement('script');
    script.id = 'external-analytics-script';
    script.defer = true;
    script.setAttribute('data-domain', config.siteId);
    script.src = config.scriptUrl;
    document.head.appendChild(script);
  } else if (config.provider === 'umami' && config.scriptUrl && config.siteId) {
    const script = document.createElement('script');
    script.id = 'external-analytics-script';
    script.defer = true;
    script.setAttribute('data-website-id', config.siteId);
    script.src = config.scriptUrl;
    document.head.appendChild(script);
  }
}
