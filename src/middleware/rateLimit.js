import rateLimit from 'express-rate-limit';

/** Cached, read-only pages that Google, the website build and place search ask for often. */
const isCatalogRead = (req) => req.method === 'GET' && /^\/public\/(catalog|places|sitemap)/.test(req.path);

export const apiLimiter = rateLimit({ windowMs: 60000, max: 300, standardHeaders: true, legacyHeaders: false, skip: isCatalogRead });
export const catalogLimiter = rateLimit({ windowMs: 60000, max: 1500, standardHeaders: true, legacyHeaders: false, skip: (req) => !isCatalogRead(req) });
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  // Dashboards call /me on normal page loads; it is not a login attempt.
  skip: (req) => req.method === 'GET' && req.path === '/me',
  message: { error: 'Too many auth requests. Please try again later.' },
});
/** Booking without an account creates records, so it is limited more tightly than reading fares. */
export const bookingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many booking attempts. Please wait a few minutes or call us.' },
});
export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  // Razorpay sends every webhook from a few shared addresses; those are checked by signature instead.
  skip: (req) => req.path === '/razorpay/webhook',
  message: { error: 'Too many payment requests. Please try again later.' },
});
