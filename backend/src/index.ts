import 'dotenv/config';
import express from 'express';
import './utils/asyncErrors';   // failed async handlers reach the error handler (our copy of express-async-errors, 2026-11-29)
import { listLimit } from './middleware/listLimit';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import routes from './routes';
import { errorResponse } from './utils/errorResponse';
import prisma from './config/prisma';
import { startBillingCron } from './utils/billing-cron';
import { startExpiryCron } from './utils/expiry-cron';
import { startTierResetCron } from './utils/tier-reset-cron';
import { startCatalogExpiryCron } from './utils/catalog-expiry-cron';
import { startDailyReportReminderCron } from './utils/daily-report-reminder-cron';
import { startLabelPriceExpiryCron } from './utils/label-price-expiry-cron';
import { startNotificationRetentionCron } from './utils/notification-retention-cron';
import { startChatRetentionCron } from './utils/chat-retention-cron';
import { startPointsExpiryCron } from './utils/points-expiry-cron';
import { startHqPresenceCron } from './utils/hq-presence-cron';
import { startDealReminderCron } from './utils/deal-reminder-cron';
import { startMissingCheckCron } from './utils/missing-check-cron';
import { startEngagementCron } from './utils/engagement-cron';
import { startReceiptRetentionCron } from './utils/receipt-retention-cron';
import { startOfferAnnounceCron } from './utils/offerAnnounce';
import { startOfferAutopilotCron } from './utils/offerAutopilot';
import { startOfferLastDayCron } from './utils/offerLastDay';
import { startNoticeAnnounceCron } from './utils/noticeAnnounce';
import { startHotFoodAutoCancelCron } from './utils/hotFoodAutoCancel';
import { startMorningSummaryCron } from './utils/morning-summary';
import { startWeeklySummaryCron } from './utils/weekly-summary';
import { startPendingExpiryCron } from './utils/pending-expiry-cron';
import { startRegisterReceiptCron } from './utils/registerReceipts';
import { startPriceReminderCron } from './utils/price-reminder-cron';
import { startOrderDayCron } from './utils/order-day-cron';
import { clientKey } from './utils/rateLimitKey';
import { startSettingsRefresh } from './utils/appSettings';

// Sign-in tokens are signed with JWT_SECRET (2026-10-31). Without it the server used to start anyway and fail on every sign-in (or,
// worse, sign with an empty key), so it now refuses to start and says why. A short one only warns: refusing it could keep the live
// server down after a deploy.
const jwtSecret = process.env.JWT_SECRET?.trim() ?? '';
if (!jwtSecret) {
  console.error('[startup] JWT_SECRET is not set. Set it in the server environment (Render > the API service > Environment) and restart.');
  process.exit(1);
}
if (jwtSecret.length < 32) console.warn('[startup] JWT_SECRET is shorter than 32 characters: a longer random one is safer (changing it signs everyone out).');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust proxy (required when running behind Render/load balancer)
app.set('trust proxy', 1);

// ─── Security Middleware ──────────────────────────────────────────────────────
app.use(helmet());

// CORS, allow only known origins (mobile app has no origin, so passes through)
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

// Only the addresses in ALLOWED_ORIGINS (2026-10-31). Any *.vercel.app used to be let in too, and anyone can put a site there under
// any name (even one that looks like this account's preview addresses). The admin is used from its own domain, which is in the
// list; to open it from another address (a Vercel preview, say), add that address to ALLOWED_ORIGINS on Render.
const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    // No origin = React Native / Postman / server-to-server, always allow
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

// Handle preflight for all routes (required for DELETE/PATCH with custom headers)
app.options('*' as string, cors(corsOptions));
app.use(cors(corsOptions));

// Rate limiting, prevent brute force
// Most sensitive: login and PIN reset (brute-force targets)
// NOTE: dispute-submission rate limiting lives on the specific POST /api/disputes
// route in routes/index.ts, not here, app.use('/api/disputes', ...) would match
// every method/sub-path under that prefix (GET /disputes/all, /pending-count,
// /mine, etc.), starving normal admin reads on the same 5-per-hour budget meant
// only for customer submission abuse.
// Limits are per person, keyed by the real client address (see utils/rateLimitKey.ts), and sized for a store's shared
// Wi-Fi where several staff and customers share one address. Guessing PINs is stopped per ACCOUNT by the database
// lockout (5 wrong PINs, then PIN sign-in waits for Forgot PIN, 2026-11-15); these limits stop floods. A signup also needs a Firebase SMS code.
const limiter = (windowMs: number, max: number, message?: { success: boolean; error: string; code?: string }) =>
  rateLimit({ windowMs, max, keyGenerator: clientKey, ...(message ? { message } : {}) });
app.use('/api/auth/login',    limiter(15 * 60 * 1000, 30, { success: false, code: 'PIN_LOCKED', error: 'Too many sign-in tries from this connection. Tap "Forgot PIN?" to get a text code and choose a new PIN.' }));
app.use('/api/auth/register', limiter(60 * 60 * 1000, 30, { success: false, error: 'Too many registrations from this connection. Try again in a while.' }));
// General auth routes: 150 per 15 min (covers /auth/me, push-token, etc.)
app.use('/api/auth', limiter(15 * 60 * 1000, 150, { success: false, error: 'Too many requests from this connection. Wait a minute and try again.' }));
// All other API routes: 400 per minute (generous for normal use, several devices can share one address)
app.use('/api', limiter(1 * 60 * 1000, 400, { success: false, error: 'Too many requests from this connection. Wait a minute and try again.' }));   // words, not plain text (2026-11-15)

app.use(express.json({ limit: '5mb' }));
app.use(listLimit);   // refuses lists longer than the apps ever send (zod 3 memory advisory, 2026-11-29)
app.use(express.urlencoded({ extended: true }));

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api', routes);

// Health check, public, used by UptimeRobot and monitoring
app.get('/health', async (_, res) => {
  let db = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'error';
  }
  const status = db === 'ok' ? 'ok' : 'degraded';
  res.status(db === 'ok' ? 200 : 503).json({
    status,
    version: '1.1.0',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    db,
  });
});

// Root
app.get('/', (_, res) => res.json({ success: true, message: 'Lucky Stop API is running', version: '1.0.0' }));

// 404 handler
app.use((_, res) => {
  res.status(404).json({ success: false, error: 'Route not found' });
});

// Global error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const answer = errorResponse(err);
  if (answer.status >= 500) console.error(err.stack);
  else console.warn(`[${answer.status}] ${String(err.message ?? '').split(String.fromCharCode(10))[0]}`);
  res.status(answer.status).json({ success: false, error: answer.error });
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

app.listen(PORT, () => {
  console.log(`Lucky Stop API running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV}`);
  startBillingCron();
  startExpiryCron();
  startTierResetCron();
  startCatalogExpiryCron();
  startDailyReportReminderCron();
  startLabelPriceExpiryCron();
  startNotificationRetentionCron();
  startEngagementCron();            // streak/goal/gas-alert jobs and the smart nudges: all do nothing until HQ switches them on
  startMissingCheckCron();          // missing person posters: HQ's 30-day check reminders
  startPointsExpiryCron();          // points expiry and its warning push (nothing while HQ has it off)
  startHqPresenceCron();            // a Super Admin silent on HQ for 30 minutes: marked inactive, Dev Admin emailed
  startDealReminderCron();          // Coming soon deals that started: tell the people who tapped Remind me
  startChatRetentionCron();          // store chat older than 90 days (the staff privacy notice says 3 months)
  startReceiptRetentionCron();   // receipt photos older than 2 years
  startOfferAnnounceCron();
  startOfferAutopilotCron();        // Offers autopilot: once a week while HQ has it on
  startOfferLastDayCron();
  startNoticeAnnounceCron();
  startSettingsRefresh();   // HQ settings: read now and every 30 seconds (utils/appSettings.ts)
  startHotFoodAutoCancelCron();
  startMorningSummaryCron();
  startWeeklySummaryCron();
  startPendingExpiryCron();
  startRegisterReceiptCron();   // cashier receipt photos read for their TRAN# (utils/registerReceipts.ts)
  startPriceReminderCron();
  startOrderDayCron();          // order day message to HQ (utils/order-day-cron.ts)
});

export default app;
