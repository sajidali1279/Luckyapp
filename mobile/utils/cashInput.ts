// Register-style money typing (the owner, 2026-11-29): the last two digits are always the cents, like a POS or a cash
// register, so a cashier who types 1 0 0 0 gets $10.00 and can never send $1000 by forgetting the dot.
// Every key press is read as digits only: 1 -> 0.01, 10 -> 0.10, 100 -> 1.00, 1000 -> 10.00. Deleting a digit works
// the same way back. Nothing typed (or only zeros) gives '' so the box shows its placeholder.

/** The money text for whatever the box now holds. `maxDigits` 7 allows up to $99,999.99. */
export function cashText(typed: string, maxDigits = 7): string {
  const digits = typed.replace(/[^0-9]/g, '').replace(/^0+/, '').slice(0, maxDigits);
  if (digits === '') return '';
  return (Number(digits) / 100).toFixed(2);
}

/** A saved dollar amount as the box starts with it ('' when there is none). */
export function cashFromNumber(v: number | null | undefined): string {
  return v != null && Number.isFinite(v) && v > 0 ? v.toFixed(2) : '';
}
