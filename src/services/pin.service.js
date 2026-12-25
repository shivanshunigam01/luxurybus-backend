import { readFile } from 'fs/promises';

/** Indian PIN codes from GeoNames (CC BY 4.0). Row: [areas, city slug, district, state index, lat, lng]. */
let loading;
const load = () => {
  loading ??= readFile(new URL('../data/pinCodes.json', import.meta.url), 'utf8')
    .then((text) => {
      const { states, pins } = JSON.parse(text);
      return { states, pins, codes: Object.keys(pins).sort() };
    })
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
};

/** The last PIN code in an address: "House 5, Sector 17 160017" or "160 017". Phone numbers are not PIN codes. */
export const pinIn = (address) => {
  const hits = [...String(address || '').matchAll(/(?<!\d)([1-9]\d{2}) ?(\d{3})(?!\d)/g)];
  const last = hits.at(-1);
  return last ? last[1] + last[2] : '';
};

const toPlace = ({ states, pins }, pin) => {
  const [areas, slug, district, state, lat, lng] = pins[pin];
  return { pin, areas: areas.split('|'), slug, district, stateName: states[state], lat, lng };
};

export const findPin = async (pin) => {
  const data = await load();
  return data.pins[pin] ? toPlace(data, pin) : null;
};

export const pinsStartingWith = async (prefix, limit) => {
  const data = await load();
  const from = data.codes.findIndex((code) => code.startsWith(prefix));
  if (from < 0) return [];
  return data.codes.slice(from, from + limit).filter((code) => code.startsWith(prefix)).map((code) => toPlace(data, code));
};
