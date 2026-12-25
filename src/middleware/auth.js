import { verifyAccessToken } from '../utils/jwt.js';
import { ApiError } from '../utils/ApiError.js';
import { User } from '../models/User.js';

const bearerToken = (req) => {
  const [type, token] = String(req.headers.authorization || '').split(' ');
  return type === 'Bearer' && token ? token : null;
};

/**
 * Token claims are only trusted for identity. Role, vendor and company come from the
 * database so blocking, role changes and password resets take effect immediately.
 */
const loadSession = async (token) => {
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw new ApiError(401, 'Invalid or expired token');
  }
  const user = await User.findById(claims.sub).select('role vendorId companyId blocked sessionsValidFrom').lean();
  if (!user) throw new ApiError(401, 'Invalid or expired token');
  if (user.blocked) throw new ApiError(401, 'This account is blocked. Please contact support.');
  if (user.sessionsValidFrom && claims.iat < Math.floor(user.sessionsValidFrom.getTime() / 1000)) {
    throw new ApiError(401, 'Your password was changed. Please log in again.');
  }
  return {
    ...claims,
    role: user.role,
    vendorId: user.vendorId ? String(user.vendorId) : null,
    companyId: user.companyId ? String(user.companyId) : null,
  };
};

export const requireAuth = async (req, _res, next) => {
  try {
    const token = bearerToken(req);
    if (!token) throw new ApiError(401, 'Authentication required');
    req.user = await loadSession(token);
    next();
  } catch (err) {
    next(err);
  }
};

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(new ApiError(401, 'Authentication required'));
  return roles.includes(req.user.role) ? next() : next(new ApiError(403, 'Access denied'));
};

export const optionalAuth = async (req, _res, next) => {
  const token = bearerToken(req);
  req.user = null;
  if (!token) return next();
  try {
    req.user = await loadSession(token);
    return next();
  } catch (err) {
    // A bad token means "guest"; anything else (e.g. database down) is a real error.
    return err instanceof ApiError ? next() : next(err);
  }
};
