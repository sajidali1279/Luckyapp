// Update notes (2026-12-14, GET /app/release-notes, written by HQ in admin Settings > App): which notes belong to the version on this
// phone, which versions are newer and already out, and which are coming next. Plain functions, so the pop-up, the What's new page and
// the "A new version is ready" message all read them the same way.
import { compareVersions } from './appUpdate';

export interface NoteLine { emoji: string; en: string; es: string }
export interface Release { version: string; out: boolean; date: string | null; lines: NoteLine[] }

/** The line in the app's language; Spanish falls back to the English when HQ left it empty. */
export const lineText = (l: NoteLine, lang: string | undefined) => (lang?.startsWith('es') && l.es?.trim() ? l.es : l.en);

/** The phone's day as YYYY-MM-DD */
export const todayIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A rough date still ahead ("around Jan 15"); one that has passed says nothing (the release slipped: "soon" is still true). */
export const dateAhead = (date: string | null, today = todayIso()) => (date && date >= today ? date : null);

/** "Jan 15" / "15 ene", from a YYYY-MM-DD day */
export function shortDay(iso: string, lang: string | undefined): string {
  const [y, m, d] = iso.split('-').map(Number);
  try {
    return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(lang?.startsWith('es') ? 'es-US' : 'en-US', { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

export interface NotesForPhone {
  /** The notes for the version on this phone (shown once after the update) */
  current: Release | null;
  /** Newer versions already in the stores, newest first ("Out now: update to get it") */
  newerOut: Release[];
  /** Newer versions not out yet, soonest first */
  comingNext: Release[];
  /** Older versions, newest first */
  earlier: Release[];
}

export function notesFor(releases: Release[] | undefined, mine: string | null): NotesForPhone {
  const list = (releases ?? []).filter((r) => r && typeof r.version === 'string' && Array.isArray(r.lines) && r.lines.length > 0);
  const byNewest = [...list].sort((a, b) => compareVersions(b.version, a.version));
  if (!mine) return { current: null, newerOut: [], comingNext: byNewest.filter((r) => !r.out).reverse(), earlier: byNewest.filter((r) => r.out) };
  return {
    current: byNewest.find((r) => compareVersions(r.version, mine) === 0) ?? null,
    newerOut: byNewest.filter((r) => r.out && compareVersions(r.version, mine) > 0),
    comingNext: byNewest.filter((r) => !r.out && compareVersions(r.version, mine) > 0).reverse(),
    earlier: byNewest.filter((r) => compareVersions(r.version, mine) < 0),
  };
}
