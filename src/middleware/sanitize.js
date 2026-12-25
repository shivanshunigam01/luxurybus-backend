import { sanitizeObject } from '../utils/sanitize.js';

const DEFAULT_MAX = 2000;
/** Admin content (blogs, service pages, CMS) is long-form and must not be cut short. */
const ADMIN_MAX = 500_000;

export const sanitizeBody = (req, _res, next) => {
  const max = req.path.startsWith('/api/admin/') ? ADMIN_MAX : DEFAULT_MAX;
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeObject(req.body, { max });
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObject(req.query);
  }
  next();
};
