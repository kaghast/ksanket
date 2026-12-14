import net from 'node:net';
import type { Request } from 'express';
import type { ParticipantMeta } from '../src/types/survey.ts';
import { sanitizeString } from './security.ts';

interface GeoCacheEntry {
  country: string;
  city: string;
  location: string;
  expiresAt: number;
}

const geoCache = new Map<string, GeoCacheEntry>();
const GEO_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour cache to keep server overhead minimal

function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && net.isIP(normalizeIp(cfIp))) {
    return normalizeIp(cfIp);
  }

  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    const first = normalizeIp(forwarded.split(',')[0] ?? '');
    if (net.isIP(first)) return first;
  }

  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && net.isIP(normalizeIp(realIp))) {
    return normalizeIp(realIp);
  }

  const fallback = normalizeIp(req.ip || req.socket.remoteAddress || '');
  return net.isIP(fallback) ? fallback : 'Bilinmiyor';
}

// Strict check to ensure we NEVER perform outbound geo lookup on loopback/private/link-local IPs
function isPublicIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a >= 224) return false;
    return true;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return false;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return false;
    if (lower.startsWith('fe80:') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return false;
    }
    return true;
  }
  return false;
}

export function parseUserAgent(uaRaw: string | undefined): {
  device: string;
  os: string;
  browser: string;
} {
  const ua = (uaRaw || '').slice(0, 512);
  if (!ua) {
    return { device: 'Diğer', os: 'Bilinmiyor', browser: 'Bilinmiyor' };
  }

  // Device
  let device = 'Masaüstü';
  if (/iPad|Tablet|PlayBook|Silk|(android(?!.*mobile))/i.test(ua)) {
    device = 'Tablet';
  } else if (/Mobile|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    device = 'Mobil';
  }

  // OS
  let os = 'Diğer';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  // Browser (order matters)
  let browser = 'Diğer';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return { device, os, browser };
}

function fallbackLocationFromTimezone(tz: string): {
  country: string;
  city: string;
  location: string;
} {
  if (!tz) {
    return { country: 'Bilinmiyor', city: 'Bilinmiyor', location: 'Bilinmiyor' };
  }
  const parts = tz.split('/');
  const city = (parts[parts.length - 1] || tz).replace(/_/g, ' ');
  if (tz === 'Europe/Istanbul' || tz === 'Asia/Istanbul') {
    return { country: 'Türkiye', city: 'İstanbul (Saat Dilimi)', location: 'İstanbul, Türkiye' };
  }
  return {
    country: parts[0] || 'Bilinmiyor',
    city,
    location: `${city} (${tz})`,
  };
}

async function resolveGeoLocation(
  req: Request,
  ip: string,
  timezone: string
): Promise<{ country: string; city: string; location: string }> {
  // 1. Prefer reverse-proxy / CDN geolocation headers (zero latency, zero outbound calls)
  const headerCountry = sanitizeString(
    req.headers['cf-ipcountry'] || req.headers['x-country-code'] || req.headers['x-vercel-ip-country'],
    64
  );
  const headerCity = sanitizeString(
    req.headers['cf-ipcity'] || req.headers['x-geo-city'] || req.headers['x-vercel-ip-city'],
    64
  );
  if (headerCountry && headerCountry !== 'XX' && headerCountry !== 'T1') {
    const city = headerCity || 'Bilinmiyor';
    const location = headerCity ? `${headerCity}, ${headerCountry}` : headerCountry;
    return { country: headerCountry, city, location };
  }

  // 2. If IP is not public (local / Docker internal), use timezone fallback
  if (!isPublicIp(ip)) {
    return fallbackLocationFromTimezone(timezone);
  }

  // 3. Check in-memory cache
  const cached = geoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return { country: cached.country, city: cached.city, location: cached.location };
  }

  // 4. Fixed, hardcoded HTTPS geolocation endpoint using strictly validated public IP literal
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        success?: boolean;
        country?: string;
        city?: string;
        region?: string;
      };
      if (data.success && (data.country || data.city)) {
        const country = sanitizeString(data.country, 64) || 'Bilinmiyor';
        const city = sanitizeString(data.city || data.region, 64) || 'Bilinmiyor';
        const location =
          city !== 'Bilinmiyor' && country !== 'Bilinmiyor'
            ? `${city}, ${country}`
            : country !== 'Bilinmiyor'
              ? country
              : city;

        if (geoCache.size > 2000) {
          const oldest = geoCache.keys().next().value;
          if (oldest) geoCache.delete(oldest);
        }
        geoCache.set(ip, { country, city, location, expiresAt: Date.now() + GEO_CACHE_TTL_MS });
        return { country, city, location };
      }
    }
  } catch {
    // Timeout or network unavailability — gracefully fall back to timezone
  }

  return fallbackLocationFromTimezone(timezone);
}

export async function collectParticipantMeta(
  req: Request,
  rawTimezone?: unknown
): Promise<ParticipantMeta> {
  const ip = extractClientIp(req);
  const ua = parseUserAgent(req.headers['user-agent']);
  const timezone = sanitizeString(rawTimezone, 64);
  const geo = await resolveGeoLocation(req, ip, timezone);

  return {
    ip,
    location: geo.location,
    country: geo.country,
    city: geo.city,
    device: ua.device,
    os: ua.os,
    browser: ua.browser,
    timezone: timezone || undefined,
  };
}
