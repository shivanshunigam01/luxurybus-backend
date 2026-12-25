import crypto from 'crypto';
import { Otp } from '../models/Otp.js';
import { ApiError } from '../utils/ApiError.js';
import { sendEmail } from '../integrations/mailer.js';
import { NotificationLog } from '../models/NotificationLog.js';
import { env } from '../config/env.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

const normalizeEmail = (target) => String(target || '').toLowerCase().trim();

export const sendOtp = async ({ channel, target, purpose = 'vendor_register' }) => {
  if (channel === 'sms') {
    throw new ApiError(400, 'SMS OTP is disabled. Please use email OTP.');
  }
  if (channel && channel !== 'email') throw new ApiError(400, 'Invalid OTP channel. Use email.');

  const normalized = normalizeEmail(target);
  if (!normalized.includes('@')) throw new ApiError(400, 'Valid email required');

  const code = String(crypto.randomInt(100000, 1000000));
  await Otp.deleteMany({ target: normalized, purpose, verified: false });
  await Otp.create({
    channel: 'email',
    target: normalized,
    purpose,
    codeHash: hashCode(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  const message = `Your Luxury Bus Rental verification code is ${code}. Valid for 10 minutes.`;
  const delivery = await sendEmail({
    to: normalized,
    subject: 'Verification OTP — Luxury Bus Rental',
    text: message,
    html: `<p>Your verification code is <strong>${code}</strong>.</p><p>Valid for 10 minutes.</p>`,
  });

  await NotificationLog.create({
    recipientType: 'guest',
    channel: 'email',
    subject: 'OTP',
    body: 'Verification code sent (code hidden)',
    message: `OTP sent to ${normalized}`,
    audience: purpose,
    status: delivery.sent ? 'sent' : 'queued',
  });

  if (env.NODE_ENV === 'production' && !delivery.sent) {
    throw new ApiError(502, 'We could not send the verification email. Please try again shortly.');
  }

  const payload = {
    ok: true,
    channel: 'email',
    target: normalized.replace(/(.{2}).+(@.+)/, '$1***$2'),
    expiresInSeconds: OTP_TTL_MS / 1000,
  };

  if (env.NODE_ENV !== 'production' && !delivery.sent) {
    payload.devCode = code;
  }
  if (env.NODE_ENV === 'production') {
    delete payload.devCode;
  }
  return payload;
};

export const verifyOtp = async ({ channel: _channel, target, code, purpose = 'vendor_register' }) => {
  const normalized = normalizeEmail(target);
  if (!normalized.includes('@')) throw new ApiError(400, 'Valid email required');

  const row = await Otp.findOne({ target: normalized, purpose, verified: false }).sort({ createdAt: -1 });
  if (!row) throw new ApiError(400, 'OTP expired or not found. Request a new code.');
  if (row.expiresAt.getTime() < Date.now()) throw new ApiError(400, 'OTP expired. Request a new code.');
  if (row.attempts >= MAX_ATTEMPTS) throw new ApiError(429, 'Too many attempts. Request a new OTP.');

  row.attempts += 1;
  if (row.codeHash !== hashCode(code)) {
    await row.save();
    throw new ApiError(400, 'Invalid OTP');
  }
  row.verified = true;
  await row.save();
  return { ok: true, verified: true, target: normalized, channel: 'email' };
};

export const assertOtpVerified = async ({ channel: _channel, target, purpose = 'vendor_register' }) => {
  const normalized = normalizeEmail(target);
  const recent = await Otp.findOne({
    target: normalized,
    purpose,
    verified: true,
    updatedAt: { $gte: new Date(Date.now() - 30 * 60 * 1000) },
  }).sort({ updatedAt: -1 });
  if (!recent) throw new ApiError(400, 'Please verify OTP via email before continuing');
  return true;
};

const RESET_PURPOSE = 'password_reset';
const RESET_COOLDOWN_MS = 60 * 1000;
const RESET_ERROR = 'Invalid or expired code. Request a new one.';

export const sendPasswordResetOtp = async (email) => {
  const target = normalizeEmail(email);
  const recent = await Otp.findOne({
    target,
    purpose: RESET_PURPOSE,
    createdAt: { $gte: new Date(Date.now() - RESET_COOLDOWN_MS) },
  });
  if (recent) return;

  const code = String(crypto.randomInt(100000, 1000000));
  await Otp.deleteMany({ target, purpose: RESET_PURPOSE });
  await Otp.create({
    channel: 'email',
    target,
    purpose: RESET_PURPOSE,
    codeHash: hashCode(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });
  const delivery = await sendEmail({
    to: target,
    subject: 'Reset your password — Luxury Bus Rental',
    text: `Your password reset code is ${code}. It is valid for 10 minutes. If you did not ask for this, ignore this email.`,
    html: `<p>Your password reset code is <strong>${code}</strong>.</p><p>It is valid for 10 minutes. If you did not ask for this, ignore this email.</p>`,
  });
  await NotificationLog.create({
    recipientType: 'guest',
    channel: 'email',
    subject: 'Password reset',
    body: 'Password reset code sent (code hidden)',
    message: `Password reset code for ${target}`,
    audience: RESET_PURPOSE,
    status: delivery.sent ? 'sent' : 'failed',
  });
};

/** Each guess is counted atomically, and a correct code works only once. */
export const consumePasswordResetOtp = async (email, code) => {
  const row = await Otp.findOneAndUpdate(
    {
      target: normalizeEmail(email),
      purpose: RESET_PURPOSE,
      verified: false,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { new: true },
  );
  if (!row || row.codeHash !== hashCode(code)) throw new ApiError(400, RESET_ERROR);
  const used = await Otp.deleteOne({ _id: row._id });
  if (!used.deletedCount) throw new ApiError(400, RESET_ERROR);
};
