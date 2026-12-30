import fs from 'fs';
import { RentalCategory } from '../models/RentalCategory.js';
import { SeoLocation } from '../models/SeoLocation.js';
import { ServicePage } from '../models/ServicePage.js';
import { Setting } from '../models/Setting.js';
import { VehicleType } from '../models/VehicleType.js';
import { CATALOG_VEHICLE_SEED, CATEGORY_SEED, categoryPhoto, CITY_ALIASES, LEGACY_CITIES } from '../constants/catalogSeed.js';
import { VEHICLE_TYPE_SEED } from '../constants/vehicleTypes.js';
import { destroyFromCloudinary, uploadBufferToCloudinary } from '../integrations/cloudinary.js';
import { ApiError } from '../utils/ApiError.js';
import { cacheDelPrefix, cached } from '../utils/cache.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { logger } from '../utils/logger.js';
import { slugify } from '../utils/slugify.js';
import { cityIndex, roadKm } from './geo.service.js';
import * as Content from './catalogContent.js';

const TTL = 5 * 60_000;
const SEED_VERSION = 1;
const OLD_PHONE = /7380027100|73800\s*27100/;
const NEW_PHONE = '7380027102';
/** First part of addresses that already belong to fixed pages of the website. */
const RESERVED = new Set(
  'about admin agent crm staff itinerary-packages api assets b2b blog book bus-rental bus-rental-guides bus-types bus-types-for-hire contact corporate customer forgot-password guides images industries locations login policies routes service-city services signup sitemap sitemaps vendor videos rental'.split(' '),
);
const CAR_GROUPS = ['car', 'car-service'];

export const clearCatalogCache = () => cacheDelPrefix('catalog:');

/* ---------------- First-run seed ---------------- */

const cityDoc = (c) => ({
  type: 'city',
  name: c.name,
  stateName: c.stateName,
  region: c.region,
  featured: c.featured,
  tier: c.featured ? 1 : 2,
  lat: c.lat,
  lng: c.lng,
  airport: c.airport,
  railwayStation: c.railwayStation,
  nearbyCitySlugs: c.nearby,
  touristPlaces: (c.places || []).map(([name, blurb, distanceKm]) => ({ name, blurb, distanceKm })),
  ...(c.image ? { image: c.image } : {}),
  canonicalPath: `/${c.slug}`,
});

const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);

const seedCities = async () => {
  const file = new URL('../data/indiaCities.json', import.meta.url);
  const cities = [
    ...JSON.parse(fs.readFileSync(file, 'utf8')),
    ...LEGACY_CITIES.map(([name, stateName, lat, lng]) => ({ slug: slugify(name), name, stateName, lat, lng, featured: false, region: '' })),
  ];
  const existing = new Map((await SeoLocation.find({ slug: { $in: cities.map((c) => c.slug) } }).lean()).map((r) => [r.slug, r]));
  const ops = cities.map((c) => {
    const doc = cityDoc(c);
    const old = existing.get(c.slug);
    if (!old) return { updateOne: { filter: { slug: c.slug }, update: { $setOnInsert: { ...doc, status: 'published' } }, upsert: true } };
    // The city already has a page: only fill what is missing, keep everything the team wrote.
    const set = { canonicalPath: doc.canonicalPath, featured: old.featured || doc.featured };
    for (const [key, value] of Object.entries(doc)) {
      const nested = key === 'airport' || key === 'railwayStation' ? old[key]?.name : key === 'image' ? old.image?.url : old[key];
      if (!(key in set) && isEmpty(nested) && !isEmpty(value)) set[key] = value;
    }
    return { updateOne: { filter: { _id: old._id }, update: { $set: set } } };
  });
  await SeoLocation.bulkWrite(ops, { ordered: false });
};

const insertMissing = (Model, rows, status) =>
  Model.bulkWrite(
    rows.map((row) => ({ updateOne: { filter: { slug: row.slug }, update: { $setOnInsert: { ...row, status } }, upsert: true } })),
    { ordered: false },
  );

const seedVehicles = async () => {
  await insertMissing(VehicleType, CATALOG_VEHICLE_SEED, 'active');
  // Vehicles that were in the old list get their category, rate and photo without losing edits.
  for (const row of CATALOG_VEHICLE_SEED) {
    const fill = { rentalCategorySlugs: row.rentalCategorySlugs, perKm: row.perKm, minKmPerDay: row.minKmPerDay, driverPerDay: row.driverPerDay, localDayFare: row.localDayFare };
    await VehicleType.updateOne({ slug: row.slug, perKm: { $in: [0, null] } }, { $set: fill });
    await VehicleType.updateOne({ slug: row.slug, imageUrl: { $in: ['', null] } }, { $set: { imageUrl: row.imageUrl } });
  }
  const taken = new Set(CATALOG_VEHICLE_SEED.map((v) => v.slug));
  await insertMissing(VehicleType, VEHICLE_TYPE_SEED.filter((v) => !taken.has(v.slug)), 'active');
};

const seedSettings = async () => {
  const settings = (await Setting.findOne().sort({ createdAt: -1 })) || new Setting({});
  if (!settings.contactPhone || OLD_PHONE.test(settings.contactPhone)) settings.contactPhone = NEW_PHONE;
  settings.catalogSeedVersion = SEED_VERSION;
  await settings.save();
};

let seeding = null;
/** Fills an empty catalog once per database. Safe to call on every request. */
export const ensureCatalogSeeded = () => {
  seeding ??= (async () => {
    const done = await Setting.findOne().sort({ createdAt: -1 }).select('catalogSeedVersion').lean();
    if ((done?.catalogSeedVersion || 0) >= SEED_VERSION) return;
    await insertMissing(RentalCategory, CATEGORY_SEED.map((c) => ({ ...c, imageUrl: categoryPhoto(c.slug) })), 'active');
    await seedVehicles();
    await seedCities();
    await seedSettings();
    clearCatalogCache();
    logger.info('catalog_seeded', { categories: CATEGORY_SEED.length, vehicles: CATALOG_VEHICLE_SEED.length });
  })().catch((err) => {
    seeding = null;
    throw err;
  });
  return seeding;
};

/* ---------------- Reading ---------------- */

const pickCategory = (c) => ({
  id: String(c._id), slug: c.slug, name: c.name, group: c.group, tagline: c.tagline, options: c.options, features: c.features,
  imageUrl: c.imageUrl, bookingMode: c.bookingMode, featured: c.featured,
});
const pickVehicle = (v) => ({
  id: String(v._id), slug: v.slug, name: v.name, category: v.category, seatsMin: v.seatsMin, seatsMax: v.seatsMax, seats: Content.seatsLabel(v),
  description: v.description, imageUrl: v.imageUrl, rentalCategorySlugs: v.rentalCategorySlugs || [],
  // The per km rate is private to the admin. Customers only learn whether an online fare exists.
  onlineFare: false,
});
const pickCity = (c) => ({ slug: c.slug, name: c.name, stateName: c.stateName, region: c.region, featured: c.featured, imageUrl: c.image?.url || '' });

export const listCategories = () =>
  cached('catalog:categories', TTL, async () => {
    await ensureCatalogSeeded();
    return RentalCategory.find({ status: 'active' }).sort({ sortOrder: 1, name: 1 }).lean();
  });

export const listVehicles = () =>
  cached('catalog:vehicles', TTL, async () => {
    await ensureCatalogSeeded();
    return VehicleType.find({ status: 'active', 'rentalCategorySlugs.0': { $exists: true } }).sort({ sortOrder: 1, name: 1 }).lean();
  });

const listIndustries = () =>
  cached('catalog:industries', TTL, async () => {
    // A few industries (e.g. airline crew) also exist as a rental category; that page is the main one.
    const slugs = (await listCategories()).map((c) => c.slug);
    return ServicePage.find({ category: 'industry', status: 'published', slug: { $nin: slugs } })
      .select('title slug shortDescription overview')
      .sort({ sortOrder: 1, title: 1 })
      .lean();
  });

/** Vehicles shown on a category page. Categories without their own list use the common vehicles of that kind. */
export const vehiclesForCategory = (category, vehicles) => {
  const own = vehicles.filter((v) => v.rentalCategorySlugs?.includes(category.slug));
  if (own.length) return own;
  const isCar = CAR_GROUPS.includes(category.group);
  return vehicles.filter((v) => (v.category === 'cab') === isCar);
};

export const publicCatalog = async () => {
  const [categories, vehicles, industries] = await Promise.all([listCategories(), listVehicles(), listIndustries()]);
  return {
    categories: categories.map(pickCategory),
    vehicles: vehicles.map(pickVehicle),
    industries: industries.map((i) => ({ slug: i.slug, title: i.title, shortDescription: i.shortDescription })),
  };
};

export const publicCities = async () => {
  await ensureCatalogSeeded();
  return (await cityIndex()).map(pickCity);
};

const nearbyFor = async (city, limit = 8) => {
  if (city.lat == null) return [];
  const all = await cityIndex();
  const chosen = new Set(city.nearbyCitySlugs || []);
  return all
    .filter((c) => c.slug !== city.slug && c.lat != null)
    .map((c) => ({ ...pickCity(c), distanceKm: roadKm(city, c), chosen: chosen.has(c.slug) }))
    .sort((a, b) => Number(b.chosen) - Number(a.chosen) || a.distanceKm - b.distanceKm)
    .slice(0, limit)
    .map(({ chosen: _chosen, ...c }) => c)
    .sort((a, b) => a.distanceKm - b.distanceKm);
};

const routesFor = async (city, vehicles) => {
  if (city.lat == null) return [];
  const cheapest = vehicles.filter((v) => v.perKm > 0 && v.seatsMax >= 9).sort((a, b) => a.perKm - b.perKm)[0];
  return (await cityIndex())
    .filter((c) => c.featured && c.slug !== city.slug && c.lat != null)
    .map((c) => ({ slug: c.slug, name: c.name, stateName: c.stateName, distanceKm: roadKm(city, c) }))
    .filter((c) => c.distanceKm >= 50 && c.distanceKm <= 900)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 6)
    .map((c) => ({ ...c, vehicle: cheapest?.name || '' }));
};

const findCity = (slug) => SeoLocation.findOne({ slug, type: 'city', status: { $in: ['published', 'noindex'] } }).lean();
const strip = (slug) => slug.replace(/^bus-rental-in-/, '').replace(/-bus-rental$/, '');

const notFound = () => new ApiError(404, 'Page not found');
const redirect = (to) => ({ type: 'redirect', to });

/**
 * Finds the page for a website address:
 * /{category}, /{category}/{city}, /{category}/{city}/{vehicle}, /{category}/{vehicle}, /{city}, /{city}/{industry}
 */
export const resolvePage = async (path) => {
  await ensureCatalogSeeded();
  const parts = String(path || '').toLowerCase().split('/').filter(Boolean);
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^[a-z0-9-]{1,90}$/.test(p))) throw notFound();
  return cached(`catalog:page:${parts.join('/')}`, TTL, () => buildPage(parts));
};

const buildPage = async ([first, second, third]) => {
  const [categories, vehicles, industries] = await Promise.all([listCategories(), listVehicles(), listIndustries()]);
  const category = categories.find((c) => c.slug === first);
  const wrap = (type, pathParts, content, extra) => ({
    type,
    path: `/${pathParts.join('/')}`,
    seo: { title: content.title, description: content.description, keywords: content.keywords },
    h1: content.h1,
    intro: content.intro,
    faqs: content.faqs,
    ...extra,
  });
  const cityExtra = async (city) => ({
    city: {
      ...pickCity(city),
      lat: city.lat, lng: city.lng, airport: city.airport?.name ? city.airport : null, railwayStation: city.railwayStation?.name ? city.railwayStation : null,
      busStand: city.busStand || '', bestTime: city.bestTime || '', localAreas: city.localAreas || [],
      image: city.image?.url ? { url: city.image.url, caption: city.image.caption, credit: city.image.credit, source: city.image.source } : null,
      places: (city.touristPlaces || []).map((p) => ({ name: p.name, blurb: p.blurb, distanceKm: p.distanceKm })),
    },
    nearby: await nearbyFor(city),
    noindex: city.status === 'noindex' || /noindex/.test(city.robots || ''),
  });
  const otherCategories = (current) => categories.filter((c) => c.slug !== current.slug && c.group === current.group).slice(0, 12).map(pickCategory);

  if (category) {
    const list = vehiclesForCategory(category, vehicles);
    const base = { category: pickCategory(category), vehicles: list.map(pickVehicle), related: otherCategories(category) };
    if (!second) {
      return wrap('category', [category.slug], Content.categoryContent(category, list), { ...base, popularCities: (await cityIndex()).filter((c) => c.featured).map(pickCity) });
    }
    if (CITY_ALIASES[second]) return redirect(`/${[category.slug, CITY_ALIASES[second], third].filter(Boolean).join('/')}`);
    const city = await findCity(second);
    if (!city) {
      const vehicle = !third && list.find((v) => v.slug === second);
      if (!vehicle) throw notFound();
      return wrap('category-vehicle', [category.slug, vehicle.slug], Content.vehicleContent(category, null, vehicle), {
        ...base, vehicle: pickVehicle(vehicle), popularCities: (await cityIndex()).filter((c) => c.featured).map(pickCity),
      });
    }
    const place = await cityExtra(city);
    if (!third) return wrap('category-city', [category.slug, city.slug], Content.categoryCityContent(category, city, list), { ...base, ...place });
    const vehicle = list.find((v) => v.slug === third);
    if (!vehicle) throw notFound();
    return wrap('category-city-vehicle', [category.slug, city.slug, vehicle.slug], Content.vehicleContent(category, city, vehicle), { ...base, ...place, vehicle: pickVehicle(vehicle) });
  }

  if (third) throw notFound();
  const citySlug = CITY_ALIASES[strip(first)] || strip(first);
  const city = await findCity(citySlug);
  if (!city) throw notFound();
  if (city.slug !== first && !second) return redirect(`/${city.slug}`);
  const place = await cityExtra(city);

  if (!second) {
    return wrap('city', [city.slug], Content.cityContent(city, place.nearby), {
      ...place,
      categories: categories.map(pickCategory),
      vehicles: vehicles.map(pickVehicle),
      industries: industries.map((i) => ({ slug: i.slug, title: i.title })),
      routes: await routesFor(city, vehicles),
    });
  }
  if (categories.some((c) => c.slug === second)) return redirect(`/${second}/${city.slug}`);
  const industry = industries.find((i) => i.slug === second);
  if (!industry) throw notFound();
  if (city.slug !== first) return redirect(`/${city.slug}/${second}`);
  const list = vehicles.filter((v) => v.category !== 'cab');
  return wrap('city-industry', [city.slug, industry.slug], Content.industryContent(industry, city, list), {
    ...place,
    industry: { slug: industry.slug, title: industry.title, shortDescription: industry.shortDescription },
    industries: industries.filter((i) => i.slug !== industry.slug).map((i) => ({ slug: i.slug, title: i.title })),
    vehicles: list.map(pickVehicle),
  });
};

/* ---------------- Admin ---------------- */

const upload = async (row, file, folder, urlKey, idKey) => {
  const up = await uploadBufferToCloudinary(file.buffer, folder);
  const old = row[idKey];
  row[urlKey] = up.secure_url;
  row[idKey] = up.public_id;
  if (old) await destroyFromCloudinary(old).catch(() => null);
};

/** One address can only mean one page, so categories, cities and industries may not share a slug. */
const assertSlugFree = async (slug, { categoryId = null, cityId = null } = {}) => {
  if (!slug) throw new ApiError(400, 'Name or URL is required');
  const [cat, city] = await Promise.all([
    RentalCategory.exists({ slug, _id: { $ne: categoryId } }),
    SeoLocation.exists({ slug, _id: { $ne: cityId } }),
  ]);
  if (city && !categoryId) {
    const same = await SeoLocation.findById(city._id).select('name stateName type').lean();
    // The form uses existingCityId to offer updating that city instead of losing what was typed.
    if (same?.type === 'city') throw new ApiError(409, `${same.name} (${same.stateName || 'no state'}) is already in your city list`, { existingCityId: String(same._id), existingCityName: same.name });
  }
  if (CITY_ALIASES[slug]) throw new ApiError(409, `This city is already in your list under the name "${CITY_ALIASES[slug]}"`);
  if (cat || city || RESERVED.has(slug)) throw new ApiError(409, `The web address "/${slug}" is already used by another page`);
};

export const adminCategories = async () => {
  await ensureCatalogSeeded();
  return RentalCategory.find().sort({ group: 1, sortOrder: 1, name: 1 }).lean();
};

export const saveCategory = async (id, payload, file) => {
  const row = id ? await RentalCategory.findById(id) : new RentalCategory();
  if (!row) throw new ApiError(404, 'Category not found');
  const slug = slugify(payload.slug || row.slug || payload.name);
  if (slug !== row.slug) await assertSlugFree(slug, { categoryId: row._id });
  if (id && slug !== row.slug) await VehicleType.updateMany({ rentalCategorySlugs: row.slug }, { $set: { 'rentalCategorySlugs.$': slug } });
  Object.assign(row, payload, { slug });
  if (file) await upload(row, file, 'luxurybus/categories', 'imageUrl', 'imagePublicId');
  await row.save();
  clearCatalogCache();
  return row;
};

export const deleteCategory = async (id) => {
  const row = await RentalCategory.findByIdAndDelete(id);
  if (!row) throw new ApiError(404, 'Category not found');
  await VehicleType.updateMany({ rentalCategorySlugs: row.slug }, { $pull: { rentalCategorySlugs: row.slug } });
  if (row.imagePublicId) await destroyFromCloudinary(row.imagePublicId).catch(() => null);
  clearCatalogCache();
  return { ok: true };
};

export const adminCities = async ({ q = '', state = '', page = 1, limit = 50 } = {}) => {
  await ensureCatalogSeeded();
  const filter = { type: 'city' };
  if (state) filter.stateName = state;
  if (q) filter.name = new RegExp(escapeRegex(q), 'i');
  const size = Math.min(100, Math.max(1, Number(limit) || 50));
  const at = Math.max(1, Number(page) || 1);
  const [items, total, states] = await Promise.all([
    SeoLocation.find(filter).sort({ featured: -1, name: 1 }).skip((at - 1) * size).limit(size).lean(),
    SeoLocation.countDocuments(filter),
    SeoLocation.distinct('stateName', { type: 'city' }),
  ]);
  return { items, total, page: at, pages: Math.ceil(total / size), states: states.filter(Boolean).sort() };
};

export const saveCity = async (id, payload, file) => {
  const row = id ? await SeoLocation.findOne({ _id: id, type: 'city' }) : new SeoLocation({ type: 'city', status: 'published' });
  if (!row) throw new ApiError(404, 'City not found');
  const slug = slugify(payload.slug || row.slug || payload.name);
  if (slug !== row.slug) await assertSlugFree(slug, { cityId: row._id });
  const { image, ...rest } = payload;
  row.set({ ...rest, slug, canonicalPath: `/${slug}` });
  if (image) row.set('image', { ...(row.image?.toObject?.() || {}), ...image });
  if (file) {
    const up = await uploadBufferToCloudinary(file.buffer, 'luxurybus/cities');
    const old = row.image?.publicId;
    row.set('image', { url: up.secure_url, publicId: up.public_id, caption: row.name, credit: '', source: '' });
    if (old) await destroyFromCloudinary(old).catch(() => null);
  }
  await row.save();
  clearCatalogCache();
  return row;
};

export const deleteCity = async (id) => {
  const row = await SeoLocation.findOneAndDelete({ _id: id, type: 'city' });
  if (!row) throw new ApiError(404, 'City not found');
  if (row.image?.publicId) await destroyFromCloudinary(row.image.publicId).catch(() => null);
  clearCatalogCache();
  return { ok: true };
};

/** Adds many cities at once from pasted rows. Existing cities are skipped, never overwritten. */
export const importCities = async (rows) => {
  const added = [];
  const skipped = [];
  for (const { name, stateName, region = '' } of rows) {
    const slug = slugify(name);
    const same = await SeoLocation.findOne({ slug }).select('stateName').lean();
    const useSlug = same && same.stateName !== stateName ? slugify(`${name} ${stateName}`) : slug;
    try {
      await assertSlugFree(useSlug);
      await SeoLocation.create({ type: 'city', slug: useSlug, name, stateName, region, canonicalPath: `/${useSlug}`, status: 'published' });
      added.push(useSlug);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      skipped.push(name);
    }
  }
  clearCatalogCache();
  return { added: added.length, skipped };
};

/* ---------------- Sitemap ---------------- */

const SITE = 'https://www.luxurybusrental.in';
const xmlHead = '<?xml version="1.0" encoding="UTF-8"?>\n';
const urlset = (paths) =>
  `${xmlHead}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Map(paths.map((p) => (typeof p === 'string' ? [p, null] : [p.path, p.lastmod])))]
    .map(([p, lastmod]) => `<url><loc>${SITE}${p}</loc>${lastmod ? `<lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`)
    .join('\n')}\n</urlset>\n`;

export const sitemapIndex = async () => {
  const categories = await listCategories();
  const names = ['pages', 'cities', 'industries', ...categories.map((c) => c.slug)];
  return `${xmlHead}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${names
    .map((n) => `<sitemap><loc>${SITE}/sitemaps/${n}.xml</loc></sitemap>`)
    .join('\n')}\n</sitemapindex>\n`;
};

export const sitemapFile = (name) =>
  cached(`catalog:sitemap:${name}`, 30 * 60_000, async () => {
    const [categories, vehicles, industries] = await Promise.all([listCategories(), listVehicles(), listIndustries()]);
    const cities = (await cityIndex()).filter((c) => c.status !== 'noindex');
    const featured = cities.filter((c) => c.featured);
    if (name === 'cities') return urlset(cities.map((c) => `/${c.slug}`));
    if (name === 'industries') return urlset(featured.flatMap((c) => industries.map((i) => `/${c.slug}/${i.slug}`)));
    if (name === 'pages') {
      const { expandSitemapUrls } = await import('./seo.service.js');
      const { urls } = await expandSitemapUrls();
      return urlset([
        ...urls.filter(({ path: p }) => p !== '/kavaratti' && (!/-bus-rental$/.test(p) || categories.some((c) => `/${c.slug}` === p))),
        '/locations',
        ...categories.map((c) => `/${c.slug}`),
      ]);
    }
    const category = categories.find((c) => c.slug === name);
    if (!category) throw notFound();
    // Vehicles and buses are searched in every town; other services mainly in the bigger cities.
    const where = ['bus', 'car'].includes(category.group) ? cities : featured;
    const own = vehicles.filter((v) => v.rentalCategorySlugs.includes(category.slug));
    return urlset([
      ...where.map((c) => `/${category.slug}/${c.slug}`),
      ...own.map((v) => `/${category.slug}/${v.slug}`),
      ...featured.flatMap((c) => own.map((v) => `/${category.slug}/${c.slug}/${v.slug}`)),
    ]);
  });

/** Pages worth building as ready HTML at deploy time. */
export const prerenderPaths = async () => {
  const categories = await listCategories();
  const featured = (await cityIndex()).filter((c) => c.featured && c.status !== 'noindex');
  // Articles, services and packages written in the admin panel get ready HTML too, not only the ones known in the website code.
  const { expandSitemapUrls } = await import('./seo.service.js');
  const written = (await expandSitemapUrls()).urls.map((u) => u.path).filter((p) => /^\/(blog|services|corporate|industries|itinerary-packages)\//.test(p));
  const main = categories.filter((c) => c.featured && ['bus', 'car'].includes(c.group));
  return [
    ...written,
    ...categories.map((c) => `/${c.slug}`),
    ...featured.map((c) => `/${c.slug}`),
    ...main.flatMap((c) => featured.slice(0, 25).map((city) => `/${c.slug}/${city.slug}`)),
  ];
};
