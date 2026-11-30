import { Request, Response, NextFunction } from 'express';

// Refuses a JSON body with a list longer than any the apps send (2026-11-29, dependency audit). zod 3 checks every item of a list
// even when the list is already too long, and keeps an error for each bad one (advisory GHSA-mrhx-c7xc-m3w5, fixed only in zod 4.6.6):
// a 5 MB body of about 2 million empty items could use more memory than the server has. The biggest real list is the HQ label import
// (5,000 rows, labelCleanup.controller.ts), so a list of more than 10,000 items, or more than 20,000 list items in one body, is refused
// before any route sees it. Mounted right after express.json in index.ts.
export const MAX_LIST_ITEMS = 10_000;
export const MAX_TOTAL_LIST_ITEMS = 20_000;

export function listLimit(req: Request, res: Response, next: NextFunction): void {
  const body = req.body;
  if (!body || typeof body !== 'object') { next(); return; }
  const stack: unknown[] = [body];
  let total = 0;
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      total += v.length;
      if (v.length > MAX_LIST_ITEMS || total > MAX_TOTAL_LIST_ITEMS) {
        res.status(413).json({ success: false, error: 'That list is too long to send at once. Send it in smaller parts.' });
        return;
      }
      for (const x of v) if (x && typeof x === 'object') stack.push(x);
    } else if (v && typeof v === 'object') {
      for (const k of Object.keys(v as Record<string, unknown>)) {
        const x = (v as Record<string, unknown>)[k];
        if (x && typeof x === 'object') stack.push(x);
      }
    }
  }
  next();
}
