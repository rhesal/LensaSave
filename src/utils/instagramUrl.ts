const ALLOWED_IG_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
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

export function isThreadsUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_THREADS_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function extractValidInstagramUrl(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Match explicit Instagram or Threads URL inside text or bare domain
  const urlMatch = trimmed.match(
    /(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am|threads\.net|threads\.com)\/[^\s"'<>]+/i
  );
  if (!urlMatch?.[0]) return null;

  let candidate = urlMatch[0].replace(/[),.;!?]+$/, '');
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    const isIg = ALLOWED_IG_HOSTS.has(host);
    const isThreads = ALLOWED_THREADS_HOSTS.has(host);
    if (!isIg && !isThreads) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;

    if (isThreads) {
      const isThreadsPost =
        (segments.length >= 3 && segments[1] === 'post' && Boolean(segments[2])) ||
        ((segments[0] === 't' || segments[0] === 'post' || segments[0] === 'share') &&
          Boolean(segments[1]));
      return isThreadsPost ? parsed.toString() : null;
    }

    const isPostOrReel =
      (['p', 'reel', 'reels', 'tv'].includes(segments[0]) && Boolean(segments[1])) ||
      (segments.length >= 3 && ['p', 'reel', 'reels', 'tv'].includes(segments[1]) && Boolean(segments[2]));

    const isShareLink = segments[0] === 'share' && Boolean(segments[1]);

    const isStoryOrHighlight =
      segments[0] === 'stories' && Boolean(segments[1]);

    if (!isPostOrReel && !isShareLink && !isStoryOrHighlight) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
