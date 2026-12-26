import { ApiError } from '../utils/ApiError.js';

/** Names as they appear on the forms, for fields whose code name would not make sense to the person filling them in. */
const LABELS = {
  stateName: 'State', lat: 'Latitude', lng: 'Longitude', slug: 'Web address', busStand: 'Main bus stand', bestTime: 'Best time to visit',
  airport: 'Nearest airport', railwayStation: 'Nearest railway station', distanceKm: 'Km away', touristPlaces: 'Places to visit', blurb: 'What it is',
  localAreas: 'Pickup areas', nearbyCitySlugs: 'Nearby cities', metaTitle: 'Google title', metaDescription: 'Google description',
  seatsMin: 'Seats from', seatsMax: 'Seats up to', perKm: 'Price per km', minKmPerDay: 'Minimum km per day', driverPerDay: 'Driver allowance per day',
  localDayFare: 'Full day in the city', rentalCategorySlugs: 'Categories', sortOrder: 'Order', faqs: 'FAQs', guestName: 'Name', guestEmail: 'Email', guestPhone: 'Phone',
};
const labelOf = (key) => LABELS[key] || String(key).replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const reasonOf = (issue) => {
  if (issue.code === 'invalid_type' && issue.received === 'undefined') return 'is required';
  if (issue.code === 'invalid_type' && issue.expected === 'number') return 'must be a number';
  if (issue.code === 'too_small' && issue.type === 'string') return issue.minimum <= 1 ? 'is required' : `must have at least ${issue.minimum} letters`;
  if (issue.code === 'too_big' && issue.type === 'string') return `is too long (at most ${issue.maximum} letters)`;
  if (issue.code === 'too_small' && issue.type === 'number') return issue.inclusive ? `must be ${issue.minimum} or more` : `must be more than ${issue.minimum}`;
  if (issue.code === 'too_big' && issue.type === 'number') return `must be ${issue.maximum} or less`;
  if (issue.code === 'too_big' && issue.type === 'array') return `can have at most ${issue.maximum} lines`;
  return issue.message;
};

/** "Places to visit, line 3, Km away must be a number" instead of a bare "Validation failed". */
const describe = (issue) => {
  // Messages written by us are full sentences already.
  if (/^Please /.test(issue.message)) return issue.message;
  const where = issue.path.slice(1).map((part) => (typeof part === 'number' ? `line ${part + 1}` : labelOf(part))).join(', ');
  return where ? `${where}: ${reasonOf(issue)}` : reasonOf(issue);
};

export const validate = (schema) => (req, _res, next) => {
  const parsed = schema.safeParse({ body: req.body, params: req.params, query: req.query });
  if (!parsed.success) {
    const problems = [...new Set(parsed.error.issues.map(describe))];
    const message = problems.slice(0, 3).join('. ') + (problems.length > 3 ? `. And ${problems.length - 3} more` : '');
    return next(new ApiError(400, message || 'Validation failed', parsed.error.flatten()));
  }
  req.validated = parsed.data; next();
};
