import { env } from '../config/env.js';
import { destroyFromCloudinary, uploadBufferToCloudinary } from '../integrations/cloudinary.js';
import { sendEmail } from '../integrations/mailer.js';
import { ItineraryPackage } from '../models/ItineraryPackage.js';
import { Lead } from '../models/Lead.js';
import { ApiError } from '../utils/ApiError.js';
import { cacheDelPrefix } from '../utils/cache.js';
import { formatInr } from '../utils/formatters.js';
import { logger } from '../utils/logger.js';
import { parsePagination, paginatedResult } from '../utils/pagination.js';
import { slugify } from '../utils/slugify.js';
import { notifyAdmins } from './notify.service.js';

const MAX_GALLERY = 20;
const LIST_FIELDS = 'title slug shortDescription pickupLocation dropLocation days nights price originalPrice priceUnit cover vehicle featured';
const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

const freeSlug = async (wanted, exceptId = null) => {
  const base = slugify(wanted) || 'package';
  for (let i = 1; ; i += 1) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await ItineraryPackage.exists({ slug, _id: { $ne: exceptId } }))) return slug;
  }
};

export const listPublic = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 12, maxLimit: 50 });
  const filter = { status: 'published', ...(query.featured === 'true' ? { featured: true } : {}) };
  const [items, total] = await Promise.all([
    ItineraryPackage.find(filter).select(LIST_FIELDS).sort({ sortOrder: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    ItineraryPackage.countDocuments(filter),
  ]);
  return paginatedResult({ items, total, page, limit });
};

export const getPublic = async (slug) => {
  const row = await ItineraryPackage.findOne({ slug: slugify(slug), status: 'published' }).lean();
  if (!row) throw new ApiError(404, 'Package not found');
  return row;
};

export const listAdmin = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    ItineraryPackage.find().sort({ sortOrder: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    ItineraryPackage.countDocuments(),
  ]);
  return paginatedResult({ items, total, page, limit });
};

const store = async (file) => {
  if (!/^image\//.test(file.mimetype || '')) throw new ApiError(400, 'Please upload photos only (JPG, PNG or WEBP)');
  const up = await uploadBufferToCloudinary(file.buffer, 'luxurybus/packages', file.originalname);
  return { url: up.secure_url, publicId: up.public_id };
};

const dropPhotos = (photos) => Promise.all(photos.filter((p) => p?.publicId && !p.publicId.startsWith('site/')).map((p) => destroyFromCloudinary(p.publicId).catch(() => null)));

export const save = async (id, { keepGallery, ...data }, files = {}) => {
  const row = id ? await ItineraryPackage.findById(id) : new ItineraryPackage();
  if (!row) throw new ApiError(404, 'Package not found');
  if (!id || data.slug) data.slug = await freeSlug(data.slug || data.title, row._id);
  Object.assign(row, data);
  if (row.originalPrice != null && row.originalPrice <= row.price) throw new ApiError(400, 'Please make the old price higher than the package price, or leave it empty');

  const current = row.gallery.map((g) => ({ url: g.url, publicId: g.publicId }));
  const kept = keepGallery ? current.filter((g) => keepGallery.includes(g.publicId)) : current;
  const added = files.gallery || [];
  if (kept.length + added.length > MAX_GALLERY) throw new ApiError(400, `Please keep at most ${MAX_GALLERY} gallery photos`);
  if (row.status === 'published' && !files.cover?.[0] && !row.cover?.url) throw new ApiError(400, 'Please add a cover photo before publishing');
  await row.validate();

  const removed = current.filter((g) => !kept.includes(g));
  if (files.cover?.[0]) {
    if (row.cover?.publicId) removed.push({ publicId: row.cover.publicId });
    row.cover = await store(files.cover[0]);
  }
  row.gallery = [...kept, ...(await Promise.all(added.map(store)))];
  await row.save();
  await dropPhotos(removed);
  cacheDelPrefix('catalog:sitemap:');
  return row;
};

export const remove = async (id) => {
  const row = await ItineraryPackage.findById(id);
  if (!row) throw new ApiError(404, 'Package not found');
  await row.deleteOne();
  await dropPhotos([row.cover, ...row.gallery]);
  cacheDelPrefix('catalog:sitemap:');
  return { ok: true };
};

/** A package request becomes a normal lead, so it can be assigned and followed up in the CRM. */
export const enquire = async (slug, body, authUser = null) => {
  const pack = await getPublic(slug);
  if (body.travelDate < todayInIndia()) throw new ApiError(400, 'Please choose a travel date from today onwards');
  const total = pack.priceUnit === 'person' ? pack.price * body.travellers : pack.price;
  const lead = await Lead.create({
    customerId: authUser?.role === 'customer' ? authUser.sub : null,
    guestName: body.name,
    guestPhone: body.phone,
    guestEmail: String(body.email || '').toLowerCase(),
    pickup: pack.pickupLocation,
    drop: pack.dropLocation,
    journeyDate: body.travelDate,
    journeyTime: pack.departure || 'As per package',
    passengers: body.travellers,
    busType: pack.vehicle,
    purpose: `Package: ${pack.title}`,
    notes: body.notes || '',
    source: 'package',
    packageId: pack._id,
    crm: { budget: total },
  });
  const line = `${pack.title}, ${body.travelDate}, ${body.travellers} travellers, ${formatInr(total)}`;
  await notifyAdmins({ title: 'New package request', body: `${body.name}: ${line}`, type: 'lead', href: '/admin/crm' }).catch(() => {});
  // Not awaited: a slow mail server must not keep the customer waiting.
  sendEmail({
    to: env.BOOKING_ALERT_EMAIL || 'kartartravelsltd@gmail.com',
    subject: `New package request: ${pack.title}`,
    text: `${line}\n\nName: ${body.name}\nPhone: ${body.phone}\nEmail: ${body.email || 'Not shared'}\nNotes: ${body.notes || '-'}\n\nOpen Admin > CRM to assign it.`,
  }).catch((err) => logger.error('package_enquiry_email_failed', { message: err.message }));
  return { ok: true, leadId: String(lead._id) };
};
