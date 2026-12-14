// Settings > App (HQ): update notes for customers (2026-12-14). What each app version brings and what is coming next; the app shows
// them once after an update ("What's new in 1.9.7"), on its What's new page and in the "A new version is ready" message (app 1.9.7+).
import { useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { releaseNotesApi, type NoteRelease } from '../services/api';
import { serverMessage } from '../lib/apiError';
import { C, FONT, INPUT, RADIUS, TEXT_MUTED } from '../lib/theme';
import { Button, Card, Chip, Notice } from './kit';
import { useDraft, useUnsaved } from '../lib/unsaved';

const FALLBACK_EMOJIS = ['✨', '🎉', '🎁', '💵', '⭐', '🍀', '🔥', '🍗', '☕', '⛽', '🧾', '📱', '🔔', '🏆', '🎆', '🛠️'];
const parts = (v: string) => v.split('.').map((n) => Number(n) || 0);
const newer = (a: string, b: string) => { const x = parts(a), y = parts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; } return false; };
/** The version after the newest one in the list (1.9.7 -> 1.9.8), as a starting point to edit */
function nextVersion(list: NoteRelease[]): string {
  const top = list.map((r) => r.version).filter((v) => /^\d+(\.\d+)*$/.test(v)).sort((a, b) => (newer(a, b) ? -1 : 1))[0];
  if (!top) return '';
  const p = parts(top); while (p.length < 3) p.push(0); p[p.length - 1] += 1;
  return p.join('.');
}
const niceDay = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');

/** The first thing that stops a save, in words, or null */
function problem(list: NoteRelease[], maxLines: number): string | null {
  const seen = new Set<string>();
  for (const r of list) {
    const v = r.version.trim();
    const name = v || 'A version';
    if (!/^\d{1,4}(\.\d{1,4}){0,3}$/.test(v)) return `${name}: write the version like 1.9.7.`;
    const k = parts(v).join('.').replace(/(\.0)+$/, '');
    if (seen.has(k)) return `${v} is in the list twice.`;
    seen.add(k);
    if (!r.lines.length) return `${v}: add at least one line.`;
    if (r.lines.length > maxLines) return `${v}: at most ${maxLines} lines.`;
    if (r.lines.some((l) => !l.en.trim())) return `${v}: every line needs its English words.`;
  }
  return null;
}

export default function ReleaseNotesCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['release-notes'], queryFn: () => releaseNotesApi.get() });
  const d = q.data?.data?.data;
  const ok = !!d && Array.isArray(d.releases);
  const emojis: string[] = d?.emojis ?? FALLBACK_EMOJIS;
  const limits = { lines: d?.limits?.lines ?? 6, text: d?.limits?.text ?? 140, releases: d?.limits?.releases ?? 30 };
  const draft = useDraft<{ releases: NoteRelease[] }>({ releases: ok ? d.releases : [] });
  const list = draft.form.releases;
  // The notes as they were when the editing began: a save is refused if someone else saved since (their work is not overwritten)
  const base = useRef<string | null | undefined>(undefined);

  const edit = (next: NoteRelease[]) => {
    if (base.current === undefined) base.current = d?.updatedAt ?? null;
    draft.set('releases', next);
  };
  const setRelease = (i: number, patch: Partial<NoteRelease>) => edit(list.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const setLine = (i: number, j: number, patch: Partial<NoteRelease['lines'][number]>) =>
    setRelease(i, { lines: list[i].lines.map((l, k) => (k === j ? { ...l, ...patch } : l)) });
  const moveLine = (i: number, j: number) => {
    const lines = [...list[i].lines]; [lines[j - 1], lines[j]] = [lines[j], lines[j - 1]];
    setRelease(i, { lines });
  };
  const addVersion = () => {
    edit([{ version: nextVersion(list), out: false, date: null, lines: [{ emoji: '✨', en: '', es: '' }] }, ...list]);
  };
  const reset = () => { base.current = undefined; draft.reset(); };

  const save = useMutation({
    mutationFn: () => releaseNotesApi.save({ releases: list, updatedAt: base.current === undefined ? (d?.updatedAt ?? null) : base.current }),
    onSuccess: async () => {
      toast.success('Saved. Phones see it the next time the app opens.');
      await qc.invalidateQueries({ queryKey: ['release-notes'] });
      reset();
    },
    onError: (e) => toast.error(serverMessage(e, 'Could not save.'), { duration: 8000 }),
  });

  const changed = ok && JSON.stringify(list) !== JSON.stringify(d.releases);
  useUnsaved('release-notes', changed);
  const stop = changed ? problem(list, limits.lines) : null;

  // The preview: someone on the newest version that is out, and the first one coming after it
  const outNow = list.filter((r) => r.out && /^\d/.test(r.version)).sort((a, b) => (newer(a.version, b.version) ? -1 : 1))[0];
  const comingNext = list.filter((r) => !r.out && (!outNow || newer(r.version, outNow.version))).sort((a, b) => (newer(a.version, b.version) ? 1 : -1))[0];

  return (
    <Card padding={18}>
      <div style={{ fontSize: FONT.section, fontWeight: 700, color: C.text, marginBottom: 4 }}>Update notes for customers</div>
      <p style={{ fontSize: FONT.small, color: TEXT_MUTED, margin: '0 0 12px', lineHeight: 1.5 }}>
        What each app version brings, in a few short lines. From app 1.9.7, customers see them once after they update ("What's new in 1.9.7"),
        on the What's new page in the menu, and in the "A new version is ready" message. A version marked <strong>Coming next</strong> shows
        on older phones with its rough date ("around Jan 15"); once it is in the stores, switch it to <strong>Out now</strong>. Changes
        here need no app build.
      </p>
      {q.isLoading ? <div style={{ color: TEXT_MUTED }}>Loading…</div> : q.isError || !ok ? <Notice tone="danger">Could not load the update notes.</Notice> : (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <Button variant="secondary" onClick={addVersion} disabled={list.length >= limits.releases}>Add a version</Button>
          </div>
          {list.length === 0 && <div style={{ color: TEXT_MUTED, fontSize: FONT.body, marginBottom: 14 }}>No notes yet. Add the version customers have now, and the next one.</div>}
          <div style={{ display: 'grid', gap: 14 }}>
            {list.map((r, i) => (
              <div key={i} style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: 14, background: r.out ? C.surface : C.subtle }}>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
                  <label style={{ display: 'grid', gap: 6, width: 110 }}>
                    <span style={{ fontSize: FONT.small, fontWeight: 600, color: C.text2 }}>Version</span>
                    <input style={INPUT} value={r.version} inputMode="decimal" placeholder="1.9.7"
                      onChange={(e) => setRelease(i, { version: e.target.value })} />
                  </label>
                  <div role="group" aria-label={`Is ${r.version || 'this version'} out?`} style={{ display: 'flex', gap: 6, paddingBottom: 2 }}>
                    <Chip selected={!r.out} aria-pressed={!r.out} onClick={() => setRelease(i, { out: false })}>Coming next</Chip>
                    <Chip selected={r.out} aria-pressed={r.out} onClick={() => setRelease(i, { out: true })}>Out now</Chip>
                  </div>
                  <label style={{ display: 'grid', gap: 6, width: 170 }}>
                    <span style={{ fontSize: FONT.small, fontWeight: 600, color: C.text2 }}>{r.out ? 'Came out on (optional)' : 'Expected around (optional)'}</span>
                    <input type="date" style={INPUT} value={r.date ?? ''} onChange={(e) => setRelease(i, { date: e.target.value || null })} />
                  </label>
                  <Button variant="ghost" size="sm" style={{ marginLeft: 'auto' }} onClick={() => edit(list.filter((_, k) => k !== i))}>Remove version</Button>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {r.lines.map((l, j) => (
                    <div key={j} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <select aria-label={`Picture for line ${j + 1}`} style={{ ...INPUT, width: 64, padding: '8px 6px', fontSize: 18 }} value={l.emoji} onChange={(e) => setLine(i, j, { emoji: e.target.value })}>
                        {emojis.map((e) => <option key={e} value={e}>{e}</option>)}
                      </select>
                      <div style={{ flex: '1 1 200px' }}>
                        <input aria-label={`Line ${j + 1} in English`} style={INPUT} value={l.en} maxLength={limits.text} placeholder="English, e.g. Cuatro rings in the New Year"
                          onChange={(e) => setLine(i, j, { en: e.target.value })} />
                      </div>
                      <div style={{ flex: '1 1 200px' }}>
                        <input aria-label={`Line ${j + 1} in Spanish`} style={INPUT} value={l.es} maxLength={limits.text} placeholder="Spanish (empty: shows the English)"
                          onChange={(e) => setLine(i, j, { es: e.target.value })} />
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <Button variant="ghost" size="sm" disabled={j === 0} aria-label={`Move line ${j + 1} up`} title="Move up" onClick={() => moveLine(i, j)}>↑</Button>
                        <Button variant="ghost" size="sm" disabled={r.lines.length === 1} aria-label={`Remove line ${j + 1}`} title="Remove line"
                          onClick={() => setRelease(i, { lines: r.lines.filter((_, k) => k !== j) })}>×</Button>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
                  <Button variant="ghost" size="sm" disabled={r.lines.length >= limits.lines}
                    onClick={() => setRelease(i, { lines: [...r.lines, { emoji: '✨', en: '', es: '' }] })}>Add line</Button>
                  {r.lines.some((l) => l.en.trim() && !l.es.trim()) && (
                    <span style={{ fontSize: FONT.caption, color: C.warning }}>Spanish missing on a line: Spanish speakers see the English there.</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {outNow && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: FONT.small, fontWeight: 700, color: C.text, marginBottom: 6 }}>Preview: what a customer sees after updating to {outNow.version}</div>
              <div style={{ maxWidth: 340, border: `1px solid ${C.border}`, borderRadius: 18, padding: '16px 18px', background: '#fff', boxShadow: '0 6px 20px rgba(16,24,40,0.08)' }}>
                <div style={{ fontWeight: 800, fontSize: 18, color: C.text, textAlign: 'center', marginBottom: 10 }}>What's new in {outNow.version}</div>
                {outNow.lines.map((l, k) => (
                  <div key={k} style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 20, width: 34, height: 34, borderRadius: 10, background: C.primaryTint, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{l.emoji}</span>
                    <span style={{ fontSize: FONT.body, color: C.text }}>{l.en || <em style={{ color: TEXT_MUTED }}>(empty line)</em>}</span>
                  </div>
                ))}
                {comingNext && (
                  <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: C.warningTint }}>
                    <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, color: C.warning, marginBottom: 6 }}>
                      COMING NEXT{comingNext.date ? ` · AROUND ${niceDay(comingNext.date).toUpperCase()}` : ' · SOON'}
                    </div>
                    {comingNext.lines.map((l, k) => <div key={k} style={{ fontSize: FONT.small, color: C.text, marginBottom: 4 }}>{l.emoji} {l.en}</div>)}
                  </div>
                )}
                <div style={{ marginTop: 12, background: C.brand, color: '#fff', textAlign: 'center', borderRadius: 12, padding: '10px 0', fontWeight: 800 }}>Got it</div>
              </div>
            </div>
          )}

          {stop && <Notice tone="warning" style={{ marginTop: 14 }}>{stop}</Notice>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
            <Button variant="primary" disabled={!changed || !!stop || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            {changed && <Button variant="secondary" disabled={save.isPending} onClick={reset}>Undo changes</Button>}
          </div>
        </>
      )}
    </Card>
  );
}
