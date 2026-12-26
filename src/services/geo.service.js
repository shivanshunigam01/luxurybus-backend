import { SeoLocation } from '../models/SeoLocation.js';
import { CITY_ALIASES } from '../constants/catalogSeed.js';
import { cached } from '../utils/cache.js';
import { slugify } from '../utils/slugify.js';
import { haversineKm, geocodePlace } from './maps.service.js';
import { findPin, pinIn, pinsStartingWith } from './pin.service.js';

/** Roads are longer than a straight line; this is the usual average for Indian highways. */
const ROAD_FACTOR = 1.28;

/**
 * Hill roads wind far more than plain ones: Chandigarh to Shimla is 56 km in a straight line but about 113 km by road.
 * Without this the online fare would be too low for hill trips.
 */
const HILL_STATES = new Set(['Himachal Pradesh', 'Uttarakhand', 'Jammu & Kashmir', 'Ladakh', 'Sikkim', 'Arunachal Pradesh', 'Nagaland', 'Manipur', 'Mizoram', 'Meghalaya']);
const PLAINS_IN_HILL_STATES = new Set(['baddi', 'paonta-sahib', 'una', 'nurpur', 'jammu', 'kathua', 'dehradun', 'haldwani', 'haridwar', 'kashipur', 'kotdwar', 'ramnagar', 'rishikesh', 'roorkee', 'rudrapur', 'vikasnagar', 'dimapur', 'chumoukedima', 'niuland']);
const HILL_TOWNS = new Set(['darjeeling', 'kalimpong', 'mount-abu', 'madikeri', 'munnar', 'wayanad', 'kodaikanal', 'ooty', 'yercaud', 'mahabaleshwar']);
const isHill = (c) => HILL_TOWNS.has(c.slug) || (HILL_STATES.has(c.stateName) && !PLAINS_IN_HILL_STATES.has(c.slug));

export const roadKm = (a, b) => {
  const straight = haversineKm(a.lat, a.lng, b.lat, b.lng);
  const hillStretch = Math.min(straight, 60 * (Number(isHill(a)) + Number(isHill(b))));
  return Math.max(1, Math.round(straight * ROAD_FACTOR + hillStretch * 0.75));
};

/** All live cities (also those kept off Google), small enough to keep in memory for search and distance work. */
export const cityIndex = () =>
  cached('catalog:city-index', 5 * 60_000, async () => {
    const rows = await SeoLocation.find({ type: 'city', status: { $in: ['published', 'noindex'] } })
      .select('slug name stateName region featured status lat lng airport railwayStation localAreas image.url')
      .sort({ name: 1 })
      .lean();
    return rows.filter((c) => !CITY_ALIASES[c.slug]);
  });

const pinTown = (place, cities) => cities.find((c) => c.slug === place.slug)?.name || place.district;
const pinLabel = (area, town, place) => [...new Set([area, town, place.stateName])].filter(Boolean).join(', ') + ` ${place.pin}`;

/** The town, then each area of a full PIN code, or one per PIN code while it is still being typed. */
const searchPins = async (digits, cities, limit) => {
  const full = digits.length === 6 ? await findPin(digits) : null;
  const rows = full ? ['', ...full.areas].map((area) => [area, full]) : (await pinsStartingWith(digits, limit)).map((place) => [place.areas[0], place]);
  const labels = rows.map(([area, place]) => ({ label: pinLabel(area, pinTown(place, cities), place), type: 'pin', slug: place.slug }));
  return labels.filter((row, i) => labels.findIndex((other) => other.label === row.label) === i).slice(0, limit);
};

export const searchPlaces = async (query, limit = 8) => {
  const q = String(query || '').trim().toLowerCase();
  const cities = await cityIndex();
  const digits = q.replace(/\s/g, '');
  if (/^[1-9]\d{2,5}$/.test(digits)) return searchPins(digits, cities, limit);
  if (q.length < 2) {
    return cities.filter((c) => c.featured).slice(0, limit).map((c) => ({ label: `${c.name}, ${c.stateName}`, type: 'city', slug: c.slug }));
  }
  const alias = CITY_ALIASES[slugify(q)];
  const scored = [];
  const push = (score, label, type, slug) => scored.push({ score, label, type, slug });
  for (const c of cities) {
    const name = c.name.toLowerCase();
    const bonus = c.featured ? 0 : 1;
    if (c.slug === alias || name === q) push(0, `${c.name}, ${c.stateName}`, 'city', c.slug);
    else if (name.startsWith(q)) push(1 + bonus, `${c.name}, ${c.stateName}`, 'city', c.slug);
    else if (name.includes(q)) push(5 + bonus, `${c.name}, ${c.stateName}`, 'city', c.slug);
    if (name.startsWith(q) || q.includes(name) || q.includes('airport') || q.includes('station')) {
      const wanted = q.replace(/airport|railway|station/g, '').trim();
      if (wanted.length > 1 && !name.startsWith(wanted)) continue;
      if (wanted.length <= 1 && !c.featured) continue;
      if (c.airport?.name && c.airport.distanceKm <= 45) {
        push(q.includes('airport') ? 0.5 : 3 + bonus, `${c.airport.name}${c.airport.code ? ` (${c.airport.code})` : ''}, ${c.name}`, 'airport', c.slug);
      }
      if (c.railwayStation?.name && c.railwayStation.distanceKm <= 15) {
        push(q.includes('station') ? 0.5 : 4 + bonus, `${c.railwayStation.name} Railway Station, ${c.name}`, 'station', c.slug);
      }
    }
    for (const area of c.localAreas || []) {
      if (area.toLowerCase().startsWith(q)) push(4, `${area}, ${c.name}`, 'area', c.slug);
    }
  }
  const seen = new Set();
  return scored
    .sort((a, b) => a.score - b.score || a.label.length - b.label.length)
    .filter((r) => !seen.has(r.label) && seen.add(r.label))
    .slice(0, limit)
    .map(({ score, ...row }) => row);
};

const wordAt = (text, word) => {
  const i = text.lastIndexOf(` ${word} `);
  return i < 0 ? -1 : i;
};

/** Finds which city a typed address belongs to. Addresses end with the city, so the last match wins. */
export const locateCity = async (address) => {
  const text = ` ${String(address || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  let best = null;
  for (const c of await cityIndex()) {
    if (c.lat == null || c.lng == null) continue;
    const name = c.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    let at = wordAt(text, name);
    if (at < 0) {
      const alias = Object.keys(CITY_ALIASES).find((k) => CITY_ALIASES[k] === c.slug && wordAt(text, k.replace(/-/g, ' ')) >= 0);
      if (!alias) continue;
      at = wordAt(text, alias.replace(/-/g, ' '));
    }
    const stateNamed = wordAt(text, String(c.stateName).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()) >= 0;
    // A state shares its name with a city now and then (Delhi, Chandigarh), so position still decides.
    const score = at + name.length + (stateNamed ? 1000 : 0);
    if (!best || score > best.score) best = { score, city: c };
  }
  return best?.city || null;
};

/** Coordinates for an address: our own city list first, the public map service only as a fallback. */
export const locateAddress = async (address) => {
  const pin = pinIn(address);
  const place = pin ? await findPin(pin) : null;
  if (place) {
    const town = (await cityIndex()).find((c) => c.slug === place.slug);
    return { lat: place.lat, lng: place.lng, name: town?.name || place.district, slug: place.slug, stateName: place.stateName };
  }
  const city = await locateCity(address);
  if (city) return { lat: city.lat, lng: city.lng, name: city.name, slug: city.slug, stateName: city.stateName };
  try {
    const hit = await geocodePlace(address);
    return { lat: hit.lat, lng: hit.lng, name: String(hit.label).split(',')[0], slug: '', stateName: '' };
  } catch {
    return null;
  }
};

/**
 * Adds the town and state to an address that has only a PIN code. Vendors are matched by city name,
 * so "160017" alone would reach nobody.
 */
export const completeAddress = async (address) => {
  const text = String(address || '').trim();
  const pin = pinIn(text);
  const place = pin ? await findPin(pin) : null;
  if (!place) return text;
  const town = pinTown(place, await cityIndex());
  const missing = [...new Set([town, place.stateName])].filter((part) => !text.toLowerCase().includes(part.toLowerCase()));
  return missing.length ? `${text}, ${missing.join(', ')}` : text;
};
