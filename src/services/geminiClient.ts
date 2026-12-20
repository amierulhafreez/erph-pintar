import { SlotJadualWaktu } from '../types/rph';
import { analyzeTimetableFileClientSide } from '../utils/timetableParser';

function normalizeMimeType(rawMime: string, fileName: string): string {
  const mime = String(rawMime || '').toLowerCase().trim();
  const lower = String(fileName || '').toLowerCase().trim();
  if (
    mime === 'image/jpg' ||
    mime === 'image/pjpeg' ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg')
  ) {
    return 'image/jpeg';
  }
  if (mime === 'image/png' || lower.endsWith('.png')) {
    return 'image/png';
  }
  if (mime === 'image/webp' || lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return 'application/pdf';
  }
  return 'image/png';
}

function calculateDurationFromTimes(startStr: string, endStr: string): number {
  const [h1, m1] = String(startStr || '')
    .split(':')
    .map(Number);
  const [h2, m2] = String(endStr || '')
    .split(':')
    .map(Number);
  if (!isNaN(h1) && !isNaN(m1) && !isNaN(h2) && !isNaN(m2)) {
    const diff = h2 * 60 + m2 - (h1 * 60 + m1);
    if (diff > 0 && diff <= 300) return diff;
  }
  return 60;
}

/**
 * Parses an uploaded Teacher Timetable (PNG, JPEG, WebP, or PDF) using Gemini Vision
 * directly in the browser (leveraging AI Studio's iframe fetch bridge) just like the original
 * implementation, extracting every single class slot in the timetable.
 */
export async function parseTeacherTimetableWithAi(
  file: File,
  base64Data: string,
  dataUrl: string,
  defaultKelas: string = '4 Sains 1'
): Promise<SlotJadualWaktu[]> {
  const mimeType = normalizeMimeType(file.type, file.name);

  // 1. Primary path: Call backend server endpoint (keeps GEMINI_API_KEY strictly server-side)
  try {
    const res = await fetch('/api/gemini/parse-timetable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mimeType,
        base64Data,
        fileName: file.name,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && Array.isArray(json.slots) && json.slots.length > 0) {
        return json.slots.map((s: any, idx: number) => ({
          id: `slot_${Date.now()}_${idx}`,
          hari: s.hari || 'Isnin',
          masaMula: s.masaMula || '08:00',
          masaTamat: s.masaTamat || '09:00',
          tempohMinit:
            Number(s.tempohMinit) ||
            calculateDurationFromTimes(s.masaMula, s.masaTamat),
          tingkatan:
            s.tingkatan === 'Tingkatan 5' ||
            String(s.kelas || '').trim().startsWith('5')
              ? 'Tingkatan 5'
              : 'Tingkatan 4',
          kelas: s.kelas || defaultKelas || '4 Sains 1',
          subjek: s.subjek || 'Kimia',
        }));
      }
    }
  } catch {
    // Proceed to client-side spatial OCR parser fallback
  }

  // 2. Fallback: Client-side PDF / OCR spatial parser
  const fallbackResult = await analyzeTimetableFileClientSide(file, dataUrl);
  return fallbackResult.slots.map((s, idx) => ({
    id: `slot_${Date.now()}_${idx}`,
    ...s,
  }));
}
