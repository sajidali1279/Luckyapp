// Update notes for customers (2026-12-14): what each app version brings and what is coming next. The app shows them once after an
// update ("What's new in 1.9.7"), on its "What's new" page, and in the "A new version is ready" message. HQ writes them in admin
// Settings; one AppConfig row, so changing the words never needs an app build. A version marked "coming next" shows on phones older
// than it with its rough date; "out now" means the stores have it.
import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma';
import { AuthRequest } from '../types';
import { audit } from '../utils/audit';
import { refuse } from '../utils/refusal';
import { compareVersions } from './appVersion.controller';

export const RELEASE_NOTES_KEY = 'APP_RELEASE_NOTES';
export const NOTE_EMOJIS = ['✨', '🎉', '🎁', '💵', '⭐', '🍀', '🔥', '🍗', '☕', '⛽', '🧾', '📱', '🔔', '🏆', '🎆', '🛠️'];
export const NOTE_LIMITS = { releases: 30, lines: 6, text: 140 };

export interface NoteLine { emoji: string; en: string; es: string }
export interface Release { version: string; out: boolean; date: string | null; lines: NoteLine[] }
export interface ReleaseNotes { releases: Release[]; updatedAt: string | null }

const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}$/;
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const realDay = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

const text = (what: string) => z.string().transform(tidy).pipe(z.string().max(NOTE_LIMITS.text, `${what}: keep each line to ${NOTE_LIMITS.text} letters.`));
const lineSchema = z.object({
  emoji: z.string().refine((e) => NOTE_EMOJIS.includes(e), 'Pick a picture from the list.'),
  en: text('English').pipe(z.string().min(1, 'Write each line in English.')),
  es: text('Spanish').optional().default(''),
});
const releaseSchema = z.object({
  version: z.string().trim().regex(VERSION, 'Write a version like 1.9.7.'),
  out: z.boolean(),
  date: z.string().trim().nullable().optional().transform((v) => v || null)
    .refine((v) => v === null || realDay(v), 'The date must be a real date.'),
  lines: z.array(lineSchema).min(1, 'Each version needs at least one line.').max(NOTE_LIMITS.lines, `At most ${NOTE_LIMITS.lines} lines a version.`),
});
const bodySchema = z.object({
  releases: z.array(releaseSchema).max(NOTE_LIMITS.releases, `At most ${NOTE_LIMITS.releases} versions. Remove old ones first.`),
  updatedAt: z.string().nullable().optional(),   // what the editor read: a save over someone else's newer one is refused
});

const newestFirst = (a: Release, b: Release) => compareVersions(b.version, a.version);

/** The saved notes, newest version first; anything unreadable is left out rather than shown half right. */
export async function readReleaseNotes(): Promise<ReleaseNotes> {
  const row = await prisma.appConfig.findUnique({ where: { key: RELEASE_NOTES_KEY } });
  if (!row) return { releases: [], updatedAt: null };
  let raw: unknown;
  try { raw = JSON.parse(row.value); } catch { return { releases: [], updatedAt: row.updatedAt.toISOString() }; }
  const list = Array.isArray((raw as any)?.releases) ? (raw as any).releases : [];
  const releases = list.map((r: unknown) => releaseSchema.safeParse(r)).filter((p: any) => p.success).map((p: any) => p.data as Release);
  return { releases: releases.sort(newestFirst), updatedAt: row.updatedAt.toISOString() };
}

/** GET /app/release-notes (no sign-in, like the version check; nothing private in it). */
export async function getReleaseNotes(_req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');   // the admin reads it back right after saving; the app asks at most every half hour
  res.json({ success: true, data: { ...(await readReleaseNotes()), emojis: NOTE_EMOJIS, limits: NOTE_LIMITS } });
}

/** PUT /app/release-notes (HQ) { releases, updatedAt }: the whole list at once. */
export async function putReleaseNotes(req: AuthRequest, res: Response) {
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const at = first?.path?.[0] === 'releases' && typeof first.path[1] === 'number' ? (req.body?.releases?.[first.path[1]]?.version || `Version ${first.path[1] + 1}`) : null;
    if (first?.message.endsWith('.')) { res.status(400).json({ success: false, error: at ? `${String(at).trim()}: ${first.message}` : first.message }); return; }
    refuse(res, parsed.error); return;
  }
  const releases = parsed.data.releases as Release[];
  const seen = new Set<string>();
  for (const r of releases) {
    const k = r.version.split('.').map(Number).join('.').replace(/(\.0)+$/, '');   // 1.9 and 1.9.0 are the same version
    if (seen.has(k)) { res.status(400).json({ success: false, error: `${r.version} is in the list twice.` }); return; }
    seen.add(k);
  }
  const before = await readReleaseNotes();
  const theirs = parsed.data.updatedAt ?? null;
  if (theirs !== before.updatedAt) {
    res.status(409).json({ success: false, error: 'Someone else changed the update notes since you opened them. Reload to see theirs, then make your change again.' });
    return;
  }
  releases.sort(newestFirst);
  const value = JSON.stringify({ releases });
  await prisma.appConfig.upsert({ where: { key: RELEASE_NOTES_KEY }, update: { value }, create: { key: RELEASE_NOTES_KEY, value } });

  const was = new Map(before.releases.map((r) => [r.version, r]));
  const now = new Map(releases.map((r) => [r.version, r]));
  const word = (r: Release) => (r.out ? 'out now' : 'coming next');
  const changes: string[] = [];
  for (const r of releases) {
    const old = was.get(r.version);
    if (!old) changes.push(`Added ${r.version} (${word(r)})`);
    else if (JSON.stringify(old) !== JSON.stringify(r)) changes.push(old.out !== r.out ? `${r.version} now ${word(r)}` : `Changed ${r.version}`);
  }
  for (const v of was.keys()) if (!now.has(v)) changes.push(`Removed ${v}`);
  if (changes.length) {
    audit({
      actorId: req.user!.id, actorName: req.user!.name, actorRole: req.user!.role,
      action: 'APP_RELEASE_NOTES_UPDATE', entity: 'app_config', entityId: RELEASE_NOTES_KEY,
      details: { summary: changes.join('; ') }, storeId: null,
    });
  }
  res.json({ success: true, data: { ...(await readReleaseNotes()), emojis: NOTE_EMOJIS, limits: NOTE_LIMITS }, changed: changes.length > 0 });
}
