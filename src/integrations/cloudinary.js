import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import streamifier from 'streamifier';

import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { ApiError } from '../utils/ApiError.js';

export const uploadsRoot = path.resolve(process.cwd(), 'uploads');

const isPlaceholderSecret = (value) => {
  const v = String(value || '').trim().toLowerCase();
  return !v || /^(x+|changeme|change-me|your[_-]|placeholder|dummy|todo|secret)$/.test(v);
};

export const isCloudinaryConfigured = () =>
  Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET &&
      !isPlaceholderSecret(env.CLOUDINARY_CLOUD_NAME) &&
      !isPlaceholderSecret(env.CLOUDINARY_API_KEY) &&
      !isPlaceholderSecret(env.CLOUDINARY_API_SECRET) &&
      env.CLOUDINARY_CLOUD_NAME.length > 3 &&
      env.CLOUDINARY_API_KEY.length > 8 &&
      env.CLOUDINARY_API_SECRET.length > 8,
  );

const cloudinaryFolder = (folder) => {
  const root = String(env.CLOUDINARY_FOLDER || '')
    .trim()
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '');
  const rest = String(folder || '')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '');
  if (root && rest && rest !== root && !rest.startsWith(`${root}/`)) return `${root}/${rest}`;
  return rest || root || 'uploads';
};

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
  });
}

const publicBase = () =>
  String(env.API_PUBLIC_URL || `http://127.0.0.1:${env.PORT}`).replace(/\/$/, '');

const saveLocal = async (buffer, folder, originalName = 'file') => {
  const parts = String(folder || 'misc')
    .split(/[/\\]+/)
    .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, ''))
    .filter(Boolean);
  const dir = path.join(uploadsRoot, ...parts);
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = (path.extname(originalName || '').slice(0, 10) || '.bin').toLowerCase();
  const filename = `${Date.now()}-${randomUUID()}${ext}`;
  await fs.promises.writeFile(path.join(dir, filename), buffer);
  const rel = [...parts, filename].join('/');
  return {
    secure_url: `${publicBase()}/uploads/${rel}`,
    public_id: `local:${rel}`,
  };
};

/** Public photos are stored as WebP and at most 1600px wide, so pages stay light whatever is uploaded. */
const photoOptions = (buffer) => {
  const start = buffer.subarray(0, 12).toString('latin1');
  const isPhoto = start.startsWith('\xff\xd8\xff') || start.startsWith('\x89PNG') || (start.startsWith('RIFF') && start.endsWith('WEBP')) || /^.{4}ftyp(avif|heic|heix|mif1)/s.test(start);
  return isPhoto
    ? { resource_type: 'image', format: 'webp', transformation: [{ width: 1600, crop: 'limit', quality: 'auto:good' }] }
    : { resource_type: 'auto' };
};

const uploadToCloudinary = (buffer, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: cloudinaryFolder(folder), ...photoOptions(buffer) },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
    streamifier.createReadStream(buffer).pipe(stream);
  });

export const uploadBufferToCloudinary = async (
  buffer,
  folder = 'luxurybus',
  originalName = 'file',
) => {
  if (!buffer) throw new Error('File buffer missing');
  if (isCloudinaryConfigured()) {
    try {
      return await uploadToCloudinary(buffer, folder);
    } catch (error) {
      logger.warn('cloudinary_upload_failed_using_local', { message: error?.message || String(error) });
    }
  }
  return saveLocal(buffer, folder, originalName);
};

export const destroyFromCloudinary = async (publicId, options = {}) => {
  if (!publicId) return;
  if (String(publicId).startsWith('local:')) {
    const rel = String(publicId).slice('local:'.length);
    const parts = rel.split(/[/\\]+/).filter(Boolean);
    await fs.promises.unlink(path.join(uploadsRoot, ...parts)).catch(() => null);
    return;
  }
  if (isCloudinaryConfigured()) {
    return cloudinary.uploader.destroy(publicId, options);
  }
};

/* ---------------- Private documents (Aadhaar, PAN, bank proof) ---------------- */

const PRIVATE_LINK_SECONDS = 60 * 60;
const PRIVATE_UPLOAD_PATH = /(^|\/)vendors\/[^/]+\/docs(\/|$)/;

/**
 * Identity documents go to Cloudinary as "authenticated" files, which have no public link.
 * There is deliberately no fallback to the local uploads folder.
 */
export const uploadPrivateDocument = async (buffer, folder) => {
  if (!isCloudinaryConfigured()) {
    throw new ApiError(503, 'Document upload is not available yet. Please try again later or contact support.');
  }
  try {
    const up = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: cloudinaryFolder(folder), resource_type: 'auto', type: 'authenticated' },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
      streamifier.createReadStream(buffer).pipe(stream);
    });
    return { publicId: up.public_id, resourceType: up.resource_type, format: up.format || '' };
  } catch (error) {
    logger.error('private_document_upload_failed', { message: error?.message || String(error) });
    throw new ApiError(502, 'Could not store the document securely. Please try again.');
  }
};

export const destroyPrivateDocument = (doc) =>
  doc.deliveryType === 'authenticated'
    ? destroyFromCloudinary(doc.publicId, { type: 'authenticated', resource_type: doc.resourceType || 'image' })
    : destroyFromCloudinary(doc.publicId);

const signLocalPath = (rel, expires) =>
  createHmac('sha256', env.JWT_SECRET).update(`private-upload:${rel}:${expires}`).digest('hex');

/** Temporary link (1 hour) for someone already allowed to see the document. */
export const privateDocumentUrl = (doc) => {
  if (!doc?.publicId) return doc?.url || '';
  const expires = Math.floor(Date.now() / 1000) + PRIVATE_LINK_SECONDS;
  if (doc.deliveryType === 'authenticated') {
    if (!isCloudinaryConfigured()) return '';
    return cloudinary.utils.private_download_url(doc.publicId, doc.format || '', {
      resource_type: doc.resourceType || 'image',
      type: 'authenticated',
      expires_at: expires,
    });
  }
  if (String(doc.publicId).startsWith('local:')) {
    const rel = String(doc.publicId).slice('local:'.length);
    return `${publicBase()}/uploads/${rel}?expires=${expires}&signature=${signLocalPath(rel, expires)}`;
  }
  return doc.url || '';
};

/** Older documents may still sit in /uploads; they now open only through a signed link. */
export const protectPrivateUploads = (req, res, next) => {
  let rel;
  try {
    rel = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')).replace(/^\/+/, '');
  } catch {
    return res.status(400).json({ error: 'Invalid path' });
  }
  if (!PRIVATE_UPLOAD_PATH.test(rel.toLowerCase())) return next();
  const expires = Number(req.query.expires);
  const given = Buffer.from(String(req.query.signature || ''));
  const expected = Buffer.from(signLocalPath(rel, expires));
  const valid = expires > Date.now() / 1000 && given.length === expected.length && timingSafeEqual(given, expected);
  if (!valid) return res.status(403).json({ error: 'This document link is invalid or has expired' });
  res.setHeader('Cache-Control', 'private, no-store');
  return next();
};
