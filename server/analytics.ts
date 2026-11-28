import fs from 'node:fs';
import path from 'node:path';

export interface VisitPayload {
  visitorId: string;
  deviceType?: 'Mobile' | 'Tablet' | 'Desktop';
  browser?: string;
  os?: string;
  referrer?: string;
  isNewSession?: boolean;
}

export interface AnalyticsSummary {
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

const CACHE_FILE = path.resolve(process.cwd(), '.analytics_cache.json');

class ServerAnalytics {
  private totalVisits = 0;
  private uniqueVisitors = new Set<string>();
  private totalResolves = 0;
  private totalDownloads = 0;
  private deviceBreakdown: Record<string, number> = {
    Mobile: 0,
    Tablet: 0,
    Desktop: 0,
  };
  private browserBreakdown: Record<string, number> = {};
  private osBreakdown: Record<string, number> = {};
  private referrerBreakdown: Record<string, number> = {};
  private recentVisits: Array<{
    id: string;
    timestamp: string;
    device: string;
    browser: string;
    os: string;
    referrer: string;
  }> = [];
  private lastActive = new Date().toISOString();

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(CACHE_FILE)) {
        const raw = fs.readFileSync(CACHE_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (typeof data.totalVisits === 'number') this.totalVisits = data.totalVisits;
        if (Array.isArray(data.uniqueVisitors)) {
          this.uniqueVisitors = new Set(data.uniqueVisitors);
        }
        if (typeof data.totalResolves === 'number') this.totalResolves = data.totalResolves;
        if (typeof data.totalDownloads === 'number') this.totalDownloads = data.totalDownloads;
        if (data.deviceBreakdown) this.deviceBreakdown = { ...this.deviceBreakdown, ...data.deviceBreakdown };
        if (data.browserBreakdown) this.browserBreakdown = data.browserBreakdown;
        if (data.osBreakdown) this.osBreakdown = data.osBreakdown;
        if (data.referrerBreakdown) this.referrerBreakdown = data.referrerBreakdown;
        if (Array.isArray(data.recentVisits)) this.recentVisits = data.recentVisits;
        if (data.lastActive) this.lastActive = data.lastActive;
      }
    } catch {
      // Fallback to initial values
    }
  }

  private saveToDisk() {
    try {
      const data = {
        totalVisits: this.totalVisits,
        uniqueVisitors: Array.from(this.uniqueVisitors).slice(-2000),
        totalResolves: this.totalResolves,
        totalDownloads: this.totalDownloads,
        deviceBreakdown: this.deviceBreakdown,
        browserBreakdown: this.browserBreakdown,
        osBreakdown: this.osBreakdown,
        referrerBreakdown: this.referrerBreakdown,
        recentVisits: this.recentVisits.slice(0, 50),
        lastActive: this.lastActive,
      };
      fs.writeFileSync(CACHE_FILE, JSON.stringify(data), 'utf-8');
    } catch {
      // Ignore disk write errors
    }
  }

  public recordVisit(payload: VisitPayload): AnalyticsSummary {
    const now = new Date().toISOString();
    this.lastActive = now;

    const rawId = typeof payload.visitorId === 'string' && payload.visitorId.trim()
      ? payload.visitorId.trim().slice(0, 64)
      : `anon_${Math.random().toString(36).substring(2, 9)}`;

    const isFirstTime = !this.uniqueVisitors.has(rawId);
    this.uniqueVisitors.add(rawId);

    // If new session or first time seeing this visitor
    if (payload.isNewSession !== false || isFirstTime) {
      this.totalVisits++;
    }

    const device = payload.deviceType === 'Mobile' || payload.deviceType === 'Tablet' ? payload.deviceType : 'Desktop';
    this.deviceBreakdown[device] = (this.deviceBreakdown[device] || 0) + 1;

    const browser = (payload.browser || 'Lainnya').slice(0, 32);
    this.browserBreakdown[browser] = (this.browserBreakdown[browser] || 0) + 1;

    const os = (payload.os || 'Lainnya').slice(0, 32);
    this.osBreakdown[os] = (this.osBreakdown[os] || 0) + 1;

    let ref = (payload.referrer || 'Direct / Langsung').slice(0, 64);
    if (ref.includes('instagram.com')) ref = 'Instagram';
    else if (ref.includes('google.com')) ref = 'Google';
    else if (ref.includes('facebook.com') || ref.includes('fb.com')) ref = 'Facebook';
    else if (ref.includes('twitter.com') || ref.includes('x.com')) ref = 'Twitter / X';
    else if (ref.includes('t.co')) ref = 'Twitter / X';
    else if (ref.includes('tiktok.com')) ref = 'TikTok';
    else if (ref.includes('whatsapp.com')) ref = 'WhatsApp';

    this.referrerBreakdown[ref] = (this.referrerBreakdown[ref] || 0) + 1;

    // Mask ID for privacy: anon_xxxx...
    const maskedId = rawId.length > 12 ? `${rawId.slice(0, 9)}...` : rawId;

    this.recentVisits.unshift({
      id: maskedId,
      timestamp: now,
      device,
      browser,
      os,
      referrer: ref,
    });

    if (this.recentVisits.length > 50) {
      this.recentVisits = this.recentVisits.slice(0, 50);
    }

    this.saveToDisk();
    return this.getSummary();
  }

  public recordEvent(eventType: 'resolve' | 'download'): void {
    if (eventType === 'resolve') {
      this.totalResolves++;
    } else if (eventType === 'download') {
      this.totalDownloads++;
    }
    this.lastActive = new Date().toISOString();
    this.saveToDisk();
  }

  public getSummary(): AnalyticsSummary {
    return {
      totalVisits: Math.max(this.totalVisits, this.uniqueVisitors.size),
      uniqueVisitorsCount: this.uniqueVisitors.size,
      totalResolves: this.totalResolves,
      totalDownloads: this.totalDownloads,
      deviceBreakdown: { ...this.deviceBreakdown },
      browserBreakdown: { ...this.browserBreakdown },
      osBreakdown: { ...this.osBreakdown },
      referrerBreakdown: { ...this.referrerBreakdown },
      recentVisits: [...this.recentVisits],
      serverUptimeSec: Math.floor(process.uptime()),
      lastActive: this.lastActive,
    };
  }
}

export const serverAnalytics = new ServerAnalytics();
