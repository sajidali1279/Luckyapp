// What the receipt scanner tells a customer, in Spanish for a customer whose app is in Spanish (2026-12-06). The English text stays the one
// that is saved (HQ reads it in Settings > Receipt scanning); this turns it into Spanish when it is shown. Text not in the list stays English.
import { HQ_CHECK_WHY, HQ_CHECK_AFTER, HQ_CHECK_PREPAY } from './receiptScan';

const EXACT: Record<string, string> = {
  'Receipt scanning is not available for your account yet.': 'Escanear recibos todavía no está disponible para tu cuenta.',
  'Take a photo of the receipt.': 'Toma una foto del recibo.',
  'The photo must be a JPG, PNG or WebP image.': 'La foto debe ser una imagen JPG, PNG o WebP.',
  'The photo is too large. Take it again.': 'La foto es demasiado grande. Tómala otra vez.',
  'Receipt reading is not set up on the server.': 'La lectura de recibos no está lista en el servidor.',
  'This photo has already been used.': 'Esta foto ya se usó.',
  'We could not read the receipt right now. Try again in a minute.': 'No pudimos leer el recibo en este momento. Inténtalo de nuevo en un minuto.',
  "That doesn't look like a store receipt. Take a photo of the whole paper receipt.": 'Eso no parece un recibo de la tienda. Toma una foto de todo el recibo de papel.',
  'The receipt could not be read. Lay it flat in good light and take the photo again, with the whole receipt in it.': 'No se pudo leer el recibo. Ponlo plano con buena luz y toma la foto otra vez, con todo el recibo a la vista.',
  "We couldn't tell which Lucky Stop this receipt is from. Make sure the top of the receipt, with the store's address, is in the photo.": 'No pudimos saber de qué Lucky Stop es este recibo. Asegúrate de que la parte de arriba del recibo, con la dirección de la tienda, salga en la foto.',
  'This is a void ticket: the sale was cancelled, so it does not earn points.': 'Este es un ticket anulado: la venta se canceló, así que no gana puntos.',
  'This is a refund or return receipt, so it does not earn points.': 'Este es un recibo de reembolso o devolución, así que no gana puntos.',
  "We couldn't read the date on the receipt. Take the photo again with the date in it.": 'No pudimos leer la fecha del recibo. Toma la foto otra vez con la fecha a la vista.',
  "We couldn't read the transaction number (TRAN#) at the bottom of the receipt. Take the photo again with the whole bottom of the receipt in it.": 'No pudimos leer el número de transacción (TRAN#) al final del recibo. Toma la foto otra vez con toda la parte de abajo del recibo.',
  'The date on the receipt is in the future.': 'La fecha del recibo es una fecha futura.',
  'This receipt was paid with lottery winnings, so it does not earn points.': 'Este recibo se pagó con premios de lotería, así que no gana puntos.',
  "We couldn't read the total on the receipt.": 'No pudimos leer el total del recibo.',
  'This receipt has already been scanned.': 'Este recibo ya se escaneó.',
  'This purchase already earned points at the register.': 'Esta compra ya ganó puntos en la caja.',
  "The numbers on this receipt don't match the store's register. If it is your receipt, show it to the cashier.": 'Los números de este recibo no coinciden con la caja de la tienda. Si es tu recibo, muéstraselo al cajero.',
  'Only receipts paid by card can be scanned. Show your QR code at the register for cash purchases.': 'Solo se pueden escanear recibos pagados con tarjeta. Para compras en efectivo, muestra tu código QR en la caja.',
  'Prepaid gas earns points at the register: show your QR code when you pay, or scan the receipt printed after pumping.': 'La gasolina prepagada gana puntos en la caja: muestra tu código QR al pagar, o escanea el recibo que sale después de cargar.',
  "We couldn't read the items on this receipt, so we can't tell which ones earn points (lottery and gift cards don't). Take the photo again with every line in it.": 'No pudimos leer los artículos de este recibo, así que no sabemos cuáles ganan puntos (la lotería y las tarjetas de regalo no). Toma la foto otra vez con todas las líneas.',
  'Nothing on this receipt earns points (for example lottery or gift cards).': 'Nada en este recibo gana puntos (por ejemplo, lotería o tarjetas de regalo).',
  'This store does not give points on the items on this receipt.': 'Esta tienda no da puntos por los artículos de este recibo.',
  'The photo could not be saved. Try again in a minute.': 'No se pudo guardar la foto. Inténtalo de nuevo en un minuto.',
  'We could not save this receipt. Nothing was used up: scan it again in a minute.': 'No pudimos guardar este recibo. No se gastó nada: escanéalo otra vez en un minuto.',
};

// Sent to HQ instead of refused (2026-12-08): why, then what happens next
const WHY_ES: Record<keyof typeof HQ_CHECK_WHY, string> = {
  NOT_A_RECEIPT: 'Nuestro lector no estaba seguro de que sea un recibo de Lucky Stop.',
  UNREADABLE: 'La foto era difícil de leer.',
  STORE_UNKNOWN: 'No pudimos saber de qué Lucky Stop es.',
  NO_DATE: 'No pudimos leer la fecha.',
  DATE_ODD: 'La fecha no parecía correcta.',
  NO_TRAN: 'No pudimos leer el número de transacción (TRAN#).',
  NO_TOTAL: 'No pudimos leer el total.',
  ITEMS_UNREAD: 'No pudimos leer los artículos.',
  NUMBERS_ODD: 'Algunos números necesitan una revisión más de cerca.',
};
for (const k of Object.keys(WHY_ES) as (keyof typeof HQ_CHECK_WHY)[]) EXACT[`${HQ_CHECK_WHY[k]} ${HQ_CHECK_AFTER}`] = `${WHY_ES[k]} Nuestro equipo lo revisará, normalmente en un día, y te avisaremos.`;
EXACT[HQ_CHECK_PREPAY] = 'Los recibos de gasolina prepagada los revisa nuestro equipo. Te avisaremos cuando esté listo, normalmente en un día.';

const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^Prepaid gas counted this time \((\d+) of (\d+)\)\. Next time, show your QR code when you pay, or scan the receipt printed after pumping\. After (\d+), our team checks each prepay receipt first\.$/,
    (n, of, after) => `La gasolina prepagada contó esta vez (${n} de ${of}). La próxima vez, muestra tu código QR al pagar, o escanea el recibo que sale después de cargar. Después de ${after}, nuestro equipo revisa primero cada recibo prepagado.`],
  [/^Prepaid gas counted this time \((\d+) of (\d+)\)\. From now on, our team checks each prepay receipt first, which can take up to a day\. To get points right away, show your QR code when you pay\.$/,
    (n, of) => `La gasolina prepagada contó esta vez (${n} de ${of}). Desde ahora, nuestro equipo revisa primero cada recibo prepagado, lo que puede tardar hasta un día. Para recibir puntos al momento, muestra tu código QR al pagar.`],
  [/^You can scan (\d+) receipts a day\. Try again tomorrow\.$/, (n) => `Puedes escanear ${n} recibos al día. Inténtalo mañana.`],
  [/^Only today's receipts can be scanned\. This one is from (.+)\.$/, (d) => `Solo se pueden escanear recibos de hoy. Este es del ${d}.`],
  [/^Receipts can be scanned for (\d+) days\. This one is from (.+)\.$/, (n, d) => `Los recibos se pueden escanear durante ${n} días. Este es del ${d}.`],
  [/^Receipts over \$([\d.]+) can't be scanned\. Ask the cashier\.$/, (n) => `Los recibos de más de $${n} no se pueden escanear. Pregúntale al cajero.`],
  [/^You can scan (\d+) cash receipts? a week\. Show your QR code at the register for cash purchases\.$/, (n) => `Puedes escanear ${n} ${n === '1' ? 'recibo' : 'recibos'} en efectivo por semana. Para compras en efectivo, muestra tu código QR en la caja.`],
];

/** The scanner's message in the customer's language (Spanish when `es`), or as it is when there is no Spanish for it */
export function scanText(text: string, es: boolean): string {
  if (!es) return text;
  if (EXACT[text]) return EXACT[text];
  for (const [re, say] of PATTERNS) {
    const m = text.match(re);
    if (m) return say(...m.slice(1));
  }
  return text;
}
