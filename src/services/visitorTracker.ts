import { doc, getDoc, setDoc, increment } from '@firebase/firestore';
import { db } from './firebase';

export interface VisitorStats {
  total: number;
  today: number;
}

const LOCAL_STORAGE_KEY = 'erph_visitor_stats_cache_v2';
const CLOUD_API_BASE = 'https://countapi.mileshilliard.com/api/v1';
const CLOUD_KEY_TOTAL = 'cikguhafreez_erph_pintar_v2_total_visits';
const BASELINE_TOTAL = 144;

function getMalaysiaDateCompact(): string {
  try {
    const now = new Date();
    const myTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kuala_Lumpur' }));
    const y = myTime.getFullYear();
    const m = String(myTime.getMonth() + 1).padStart(2, '0');
    const d = String(myTime.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10).replace(/-/g, '');
  }
}

async function cloudHit(key: string): Promise<number | null> {
  try {
    const res = await fetch(`${CLOUD_API_BASE}/hit/${key}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = await res.json();
    const val = typeof json.value === 'number' ? json.value : parseInt(json.value, 10);
    return isNaN(val) ? null : val;
  } catch {
    return null;
  }
}

async function cloudGet(key: string): Promise<number | null> {
  try {
    const res = await fetch(`${CLOUD_API_BASE}/get/${key}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = await res.json();
    const val = typeof json.value === 'number' ? json.value : parseInt(json.value, 10);
    return isNaN(val) ? null : val;
  } catch {
    return null;
  }
}

export async function recordLandingVisit(): Promise<VisitorStats> {
  let currentTotal = BASELINE_TOTAL;
  let currentToday = 1;

  // 1. Read cached stats if available for instant display
  try {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (typeof parsed.total === 'number' && parsed.total >= BASELINE_TOTAL) {
        currentTotal = parsed.total;
        currentToday = parsed.today || 1;
      }
    }
  } catch {
    // ignore
  }

  // 2. Atomic Cloud Hit on EVERY click/visit to landing page (matches Simulasi Kimia)
  const dayKey = `cikguhafreez_erph_pintar_v2_day_${getMalaysiaDateCompact()}`;
  const [cloudTotalHits, cloudTodayHits] = await Promise.all([
    cloudHit(CLOUD_KEY_TOTAL),
    cloudHit(dayKey),
  ]);

  if (cloudTotalHits !== null) {
    currentTotal = BASELINE_TOTAL + cloudTotalHits;
  } else {
    currentTotal += 1;
  }

  if (cloudTodayHits !== null) {
    currentToday = cloudTodayHits;
  } else {
    currentToday += 1;
  }

  // 3. Also record via Backend API (/api/visitors/record) as secondary log
  try {
    await fetch('/api/visitors/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: window.location.pathname,
        referrer: document.referrer || '',
      }),
    });
  } catch {
    // ignore
  }

  // 4. Try syncing with Firestore (optional secondary backup)
  try {
    const statsRef = doc(db, 'visitor_stats', 'landing_page');
    await setDoc(
      statsRef,
      {
        total: increment(1),
        lastVisitedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Firestore rules may restrict anonymous write
  }

  // 5. Save to local storage for instant hydration next time
  try {
    localStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify({ total: currentTotal, today: currentToday, timestamp: Date.now() })
    );
  } catch {
    // ignore
  }

  return { total: currentTotal, today: currentToday };
}

export async function fetchVisitorStats(): Promise<VisitorStats> {
  let cachedStats: VisitorStats = { total: BASELINE_TOTAL, today: 1 };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.total === 'number' && parsed.total >= BASELINE_TOTAL) {
        cachedStats = { total: parsed.total, today: parsed.today || 1 };
      }
    }
  } catch {
    // ignore
  }

  const dayKey = `cikguhafreez_erph_pintar_v2_day_${getMalaysiaDateCompact()}`;
  const [cloudTotalHits, cloudTodayHits] = await Promise.all([
    cloudGet(CLOUD_KEY_TOTAL),
    cloudGet(dayKey),
  ]);

  if (cloudTotalHits !== null) {
    return {
      total: BASELINE_TOTAL + cloudTotalHits,
      today: cloudTodayHits !== null ? cloudTodayHits : cachedStats.today,
    };
  }

  try {
    const statsRef = doc(db, 'visitor_stats', 'landing_page');
    const snap = await getDoc(statsRef);
    if (snap.exists() && typeof snap.data()?.total === 'number') {
      const fsTotal = snap.data().total;
      if (fsTotal > cachedStats.total) {
        return { total: fsTotal, today: cachedStats.today };
      }
    }
  } catch {
    // ignore
  }

  return cachedStats;
}
