/** Page text built from real catalog and city facts. Admin-written text always wins over these. */
const BRAND = 'Luxury Bus Rental';
const join = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const lower = (s = '') => s.charAt(0).toLowerCase() + s.slice(1);

export const seatsLabel = (v) =>
  !v?.seatsMax ? '' : v.seatsMin && v.seatsMin !== v.seatsMax ? `${v.seatsMin} to ${v.seatsMax} seats` : `${v.seatsMax} seats`;

/** The admin may leave the code or the distance empty, so both are optional in every sentence. */
const airportName = (city) => `${city.airport.name}${city.airport.code ? ` (${city.airport.code})` : ''}`;
const about = (km, tail) => (km == null ? '' : `, about ${Math.max(1, km)} km ${tail}`);

const travelFacts = (city) => {
  const out = [];
  if (city.airport?.name) {
    out.push(
      (city.airport.distanceKm ?? 0) <= 60
        ? `The nearest airport is ${airportName(city)}${about(city.airport.distanceKm, 'away')}.`
        : `The nearest airport is ${airportName(city)}, around ${city.airport.distanceKm} km away, so groups usually finish the journey by road.`,
    );
  }
  if (city.railwayStation?.name) {
    out.push(
      city.railwayStation.distanceKm <= 60
        ? `Trains stop at ${city.railwayStation.name} railway station${city.railwayStation.distanceKm > 3 ? `, about ${city.railwayStation.distanceKm} km away` : ''}.`
        : `The nearest railhead is ${city.railwayStation.name}, about ${city.railwayStation.distanceKm} km away.`,
    );
  }
  return out;
};

export const cityIntro = (city, nearby = []) => {
  if (city.description && !/is a key mobility market/.test(city.description)) return city.description;
  const places = (city.touristPlaces || []).slice(0, 3).map((p) => p.name);
  return [
    `Book a bus, tempo traveller, Urbania or taxi with driver in ${city.name}, ${city.stateName}.`,
    places.length ? `Groups often travel here for ${join(places)}.` : '',
    ...travelFacts(city),
    nearby.length ? `Road trips to ${join(nearby.slice(0, 3).map((n) => n.name))} are easy to add to the same booking.` : '',
  ]
    .filter(Boolean)
    .join(' ');
};

export const cityFaqs = (city, nearby = []) => {
  if (city.faqs?.length) return city.faqs;
  const out = [
    {
      question: `How do I book a bus or taxi in ${city.name}?`,
      answer: `Enter your pickup and drop address, choose the date and pick a vehicle. You see the fare with GST before you pay, and you can pay a part of it online to confirm.`,
    },
  ];
  if (city.airport?.name) {
    out.push({
      question: `Which airport is nearest to ${city.name}?`,
      answer: `${airportName(city)}${about(city.airport.distanceKm, 'from the city')}. We arrange airport pickup and drop for single cars and full groups.`,
    });
  }
  if (city.railwayStation?.name) {
    out.push({
      question: `Can you pick up a group from the railway station in ${city.name}?`,
      answer: `Yes. Share your train number and we send the vehicle to ${city.railwayStation.name} railway station${city.railwayStation.distanceKm > 20 ? `, which is about ${city.railwayStation.distanceKm} km from ${city.name}` : ''}.`,
    });
  }
  if (nearby.length) {
    out.push({
      question: `Which places can we visit near ${city.name} by bus?`,
      answer: `${join(nearby.slice(0, 4).map((n) => `${n.name} (about ${n.distanceKm} km by road)`))} are close by and work well as a day trip or a next stop.`,
    });
  }
  out.push({
    question: `Which vehicle should I choose for my group?`,
    answer: `Up to 4 people fit in a hatchback or sedan, 6 to 7 in an SUV, 9 to 26 in a tempo traveller or Urbania, 25 to 27 in a mini bus, and 35 or more in a full-size coach.`,
  });
  return out;
};

const categoryFaqs = (category, city, vehicles) => {
  if (category.faqs?.length) return category.faqs;
  const where = city ? ` in ${city.name}` : '';
  const priced = vehicles.some((v) => v.perKm > 0);
  const out = [];
  if (category.bookingMode === 'quote') {
    out.push({
      question: `How is the price of ${lower(category.name)}${where} decided?`,
      answer: `It depends on the number of vehicles, the route, timings and how long you need them. Send us your requirement and our team replies with a price. There is no charge for asking.`,
    });
  } else if (priced) {
    out.push({
      question: `What is the price of ${lower(category.name)}${where}?`,
      answer: 'It depends on the vehicle, the route and the number of days. Enter your pickup and drop address to see the full fare for your trip with GST before you pay.',
    });
  }
  if (category.options?.length) {
    out.push({ question: `What options do you have for ${lower(category.name)}?`, answer: `You can choose from ${join(category.options)}. Tell us your group size if you are not sure which one fits.` });
  }
  if (city?.airport?.name && city.airport.distanceKm <= 80) {
    out.push({
      question: `Do you pick up from ${city.airport.name}?`,
      answer: `Yes, pickup and drop at ${airportName(city)} can be added. Type the airport as your pickup address while booking.`,
    });
  }
  out.push(
    { question: 'What does the fare include?', answer: 'The vehicle, driver, driver allowance and fuel for the planned distance. Toll, parking, state entry tax and extra kilometres are paid as used.' },
    { question: 'Can I cancel a booking?', answer: 'Yes. Cancellation charges depend on how close you are to the travel date. See our refund and cancellation policy for the exact terms.' },
  );
  return out;
};

const page = (title, h1, description, intro, faqs, keywords) => ({ title, h1, description: description.slice(0, 300), intro, faqs, keywords });

export const cityContent = (city, nearby) => {
  const generic = /Luxury Coach & Corporate Fleet$/.test(city.metaTitle || '');
  return page(
    (!generic && city.metaTitle) || `Bus Rental in ${city.name} | Tempo Traveller, Urbania & Taxi`,
    `Bus and taxi rental in ${city.name}`,
    (!generic && city.metaDescription) ||
      `Bus rental in ${city.name}, ${city.stateName}: luxury buses, tempo travellers, Urbania and taxis with driver. See the fare, pay online and travel. Airport and station pickup.`,
    cityIntro(city, nearby),
    cityFaqs(city, nearby),
    [`bus rental in ${city.name}`, `bus hire ${city.name}`, `tempo traveller in ${city.name}`, `taxi service ${city.name}`],
  );
};

export const categoryContent = (category, vehicles) =>
  page(
    category.metaTitle || `${category.name} in India | Book Online`,
    category.name,
    category.metaDescription || `${category.tagline} Compare vehicles, see fares with GST and book online with ${BRAND}.`,
    category.description || category.tagline,
    categoryFaqs(category, null, vehicles),
    category.keywords?.length ? category.keywords : [category.name, `${category.name} India`, `${category.name} price`],
  );

export const categoryCityContent = (category, city, vehicles) => {
  const names = vehicles.slice(0, 3).map((v) => v.name);
  return page(
    `${category.name} in ${city.name} | Fares & Online Booking`,
    `${category.name} in ${city.name}`,
    `${category.name} in ${city.name}, ${city.stateName}. ${category.tagline} See fares with GST and book online.`,
    [
      category.tagline,
      names.length ? `In ${city.name} you can choose from ${join(names)}${vehicles.length > 3 ? ' and more' : ''}.` : '',
      ...travelFacts(city),
    ]
      .filter(Boolean)
      .join(' '),
    categoryFaqs(category, city, vehicles),
    [`${category.name} in ${city.name}`, `${category.name} ${city.name}`, `${category.name} ${city.stateName}`],
  );
};

export const vehicleContent = (category, city, vehicle) => {
  const seats = seatsLabel(vehicle);
  const where = city ? ` in ${city.name}` : '';
  const faqs = [
    {
      question: `What is the ${vehicle.name} rental price${where}?`,
      answer:
        vehicle.perKm > 0
          ? 'It depends on your route and the number of days. Enter your pickup and drop address to see the full fare with GST before you pay.'
          : 'Send your trip details and our team shares the price for your dates.',
    },
    { question: `How many people can travel in the ${vehicle.name}?`, answer: seats ? `It has ${seats}. Keep a seat or two free if you carry big bags.` : 'Tell us your group size and we will confirm the right layout.' },
    ...categoryFaqs({ ...category, faqs: [], options: [] }, city, []).slice(-3),
  ];
  return page(
    `${vehicle.name} on Rent${where} | Price & Booking`,
    `${vehicle.name} on rent${where}`,
    `Hire a ${vehicle.name}${where} with driver${seats ? `, ${seats}` : ''}. See the full fare with GST and book online.`,
    [vehicle.description || `${vehicle.name}${seats ? ` with ${seats}` : ''}, with a driver.`, city ? travelFacts(city)[0] || '' : ''].filter(Boolean).join(' '),
    faqs,
    [`${vehicle.name} rental${where}`, `${vehicle.name} on rent${where}`, `${category.name}${where}`],
  );
};

export const industryContent = (service, city, vehicles) =>
  page(
    `${service.title} in ${city.name} | ${BRAND}`.replace(/ in India in /, ' in '),
    `${service.title} in ${city.name}`,
    `${service.title} in ${city.name}, ${city.stateName}. Staff buses, shuttles and cars with driver, planned for your timings with GST billing.`,
    [service.shortDescription || service.overview?.slice(0, 260) || '', `We plan vehicles, routes and timings for organisations in ${city.name}.`, ...travelFacts(city)].filter(Boolean).join(' '),
    categoryFaqs({ name: service.title, bookingMode: 'quote', options: [] }, city, vehicles),
    [`${service.title} ${city.name}`, `staff transport ${city.name}`, `corporate bus rental ${city.name}`],
  );
