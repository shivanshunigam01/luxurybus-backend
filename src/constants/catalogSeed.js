/**
 * Starting catalog. It is written to the database once; after that the admin panel is the
 * only source of truth, so edits and deletions made there are never overwritten.
 */
const line = (group, start) => (rows) =>
  rows.map(([slug, name, tagline, options = [], extra = {}], i) => ({
    slug,
    name,
    group,
    tagline,
    options,
    sortOrder: start + i * 10,
    ...extra,
  }));

const quote = { bookingMode: 'quote' };
const star = { featured: true };

export const CATEGORY_SEED = [
  ...line('bus', 10)([
    ['luxury-bus-rental', 'Luxury Bus Rental', 'Volvo, Scania, AC sleeper, seater and multi-axle coaches for long, comfortable group journeys.', ['Volvo', 'Scania', 'AC Sleeper', 'AC Seater', 'Multi-Axle'], star],
    ['urbania-rental', 'Urbania Rental', 'Force Urbania vans with recliner seats for families, corporate teams and small groups.', ['10 Seater', '12 Seater', '14 Seater', '16 Seater'], star],
    ['tempo-traveller-rental', 'Tempo Traveller Rental', 'The easy choice for 9 to 26 people: pushback seats, AC and space for luggage.', ['9 Seater', '12 Seater', '17 Seater', '20 Seater', '26 Seater'], star],
    ['mini-bus-rental', 'Mini Bus Rental', '25 to 27 seater AC mini buses for groups too big for a tempo traveller.', ['25 Seater', '27 Seater'], star],
    ['corporate-bus-rental', 'Corporate Bus Rental', 'Employee transport, corporate events and monthly contracts with GST billing.', ['Employee transport', 'Corporate events', 'Monthly contracts'], star],
    ['wedding-bus-rental', 'Wedding Bus Rental', 'Guest pickups, baraat movement and family transfers planned around your function timings.', ['Wedding guests', 'Baraat', 'Family transfers'], star],
    ['outstation-bus-rental', 'Outstation Bus Rental', 'One way and round trip buses to other cities, with one vehicle and driver for the whole tour.', ['One way', 'Round trip', 'Multi-city tour'], star],
    ['school-college-bus-rental', 'School & College Bus Rental', 'Buses for educational tours, trips and excursions, with seats for students and teachers together.', ['Educational tours', 'Day trips', 'Excursions']],
    ['airport-transfer-services', 'Airport Transfer Services', 'Group pickup and drop at the airport, matched to your flight timing.', ['Airport pickup', 'Airport drop', 'Group transfer'], star],
    ['religious-tour-yatra-bus-rental', 'Religious Tour & Yatra Bus Rental', 'Buses for yatras, temple tours and gurdwara visits, with halts planned for elders.', ['Char Dham', 'Vaishno Devi', 'Temple tours'], star],
    ['group-tour-travel-bus-rental', 'Group Tour & Travel Bus Rental', 'Keep friends, family or your travel group together in one vehicle.', ['Family groups', 'Friends trips', 'Tour operators']],
    ['event-exhibition-transportation', 'Event & Exhibition Transportation', 'Visitor, exhibitor and crew movement between hotels and venues.', ['Exhibitions', 'Conferences', 'Venue shuttles']],
    ['employee-transportation-services', 'Employee Transportation Services', 'Daily staff pickup and drop for day, night and rotating shifts.', ['Daily pickup & drop', 'Shift transport'], quote],
    ['factory-industrial-transportation', 'Factory & Industrial Transportation', 'Worker buses for factories, plants and industrial areas with shift-wise schedules.', ['Worker buses', 'Shift buses'], quote],
    ['government-bus-rental', 'Government Bus Rental', 'Vehicles for departments, official visits and public programmes, with proper paperwork.', ['Official duty', 'Public programmes'], quote],
    ['vip-executive-transportation', 'VIP & Executive Transportation', 'Premium cars, Urbania vans and coaches for leadership teams and special guests.', ['Premium cars', 'Executive vans']],
    ['hotel-resort-transportation', 'Hotel & Resort Transportation', 'Guest transfers, sightseeing vehicles and staff transport for hotels and resorts.', ['Guest transfers', 'Staff transport']],
    ['sports-team-transportation', 'Sports Team Transportation', 'Team buses with room for kit bags, for matches, practice and tournaments.', ['Team bus', 'Kit space']],
    ['film-shooting-crew-transportation', 'Film Shooting & Crew Transportation', 'Cast and crew vehicles for shoots, with flexible waiting and early call times.', ['Crew bus', 'Cast vehicles']],
    ['concert-festival-transportation', 'Concert & Festival Transportation', 'Audience shuttles and artist vehicles for concerts, melas and festivals.', ['Audience shuttle', 'Artist vehicles']],
    ['mice-transportation', 'MICE Transportation', 'Transport for meetings, incentives, conferences and exhibitions under one plan.', ['Meetings', 'Incentive tours', 'Conferences']],
    ['destination-wedding-transportation', 'Destination Wedding Transportation', 'Airport, station, hotel and venue transfers for guests at out-of-town weddings.', ['Guest arrivals', 'Venue shuttles']],
    ['airline-crew-transportation', 'Airline Crew Transportation', 'Round-the-clock pickup and drop for cabin crew and ground staff.', ['Crew pickup', '24x7 schedule'], quote],
    ['hospital-healthcare-staff-transportation', 'Hospital & Healthcare Staff Transportation', 'Shift transport for doctors, nurses and hospital staff.', ['Nurse shifts', 'Night duty'], quote],
    ['university-campus-shuttle-services', 'University & Campus Shuttle Services', 'Regular shuttles between hostels, campus gates and city stops.', ['Campus shuttle', 'Hostel route'], quote],
    ['project-site-transportation', 'Project & Site Transportation', 'Crew transport for construction, power, road and infrastructure sites.', ['Site crew', 'Remote locations'], quote],
    ['electric-bus-rental', 'Electric Bus Rental', 'Quiet, low-emission buses for city routes, campuses and corporate shuttles.', ['AC electric', 'City shuttle']],
    ['monthly-bus-rental', 'Monthly Bus Rental', 'A bus and driver for the month at a fixed monthly price.', ['Fixed monthly price', 'Driver included'], quote],
    ['long-term-bus-leasing', 'Long Term Bus Leasing', 'Buses on lease for six months or more, for companies and institutions.', ['6 months+', 'Yearly lease'], quote],
    ['luxury-car-suv-rental', 'Luxury Car & SUV Rental', 'Innova Crysta, premium SUVs and executive cars with a driver.', ['Innova Crysta', 'Premium SUVs', 'Executive cars'], star],
    ['bulk-bus-booking', 'Bulk Bus Booking', 'Need 5, 10, 20 or 50+ buses on one date? One team plans the full fleet.', ['5 buses', '10 buses', '20 buses', '50+ buses'], quote],
    ['dedicated-bus-on-contract', 'Dedicated Bus on Contract', 'The same bus and driver reserved only for your organisation.', ['Dedicated vehicle', 'Dedicated driver'], quote],
  ]),
  ...line('service', 1010)([
    ['travel-tourism-services', 'Travel & Tourism Services', 'Sightseeing, tour circuits and holiday transport for families and tour groups.', ['Sightseeing', 'Tour circuits'], star],
    ['amarnath-yatra-bus-rental', 'Amarnath Yatra Bus Rental', 'Buses and tempo travellers towards the Pahalgam and Baltal base camps for yatri groups.', ['Pahalgam', 'Baltal'], star],
    ['golden-temple-tour-bus-rental', 'Golden Temple Tour Bus Rental', 'Group travel to Amritsar for the Golden Temple, Jallianwala Bagh and the Wagah border ceremony.', ['Amritsar', 'Wagah border'], star],
    ['rajasthan-tour-bus-rental', 'Rajasthan Tour Bus Rental', 'Cover Jaipur, Udaipur, Jodhpur and Jaisalmer in one vehicle at your own pace.', ['Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer'], star],
    ['hill-station-tour-transportation', 'Hill Station Tour Transportation', 'Hill-experienced drivers for Manali, Shimla, Mussoorie, Nainital and Dalhousie.', ['Manali', 'Shimla', 'Mussoorie', 'Nainital', 'Dalhousie'], star],
    ['international-tourist-group-transportation', 'International Tourist Group Transportation', 'Clean coaches and airport-to-airport planning for inbound tourist groups.', ['Inbound groups', 'Multi-city tours']],
    ['it-company-employee-shuttle', 'IT Company Employee Shuttle', 'Fixed-route shuttles for IT parks, including late evening drops.', ['IT parks', 'Night drops'], { ...quote, ...star }],
    ['business-park-transportation', 'Business Park Transportation', 'Shared shuttles between business parks, metro stations and residential areas.', ['Metro feeder', 'Shared shuttle'], quote],
    ['automotive-industry-transportation', 'Automotive Industry Transportation', 'Shift buses for automobile plants and their suppliers.', ['Plant shifts'], quote],
    ['training-institute-transportation', 'Training Institute Transportation', 'Daily and batch-wise transport for trainees and faculty.', ['Batch transport'], quote],
    ['convocation-university-event-transport', 'Convocation & University Event Transport', 'Student, parent and guest movement on convocation and event days.', ['Convocation day', 'College fests']],
    ['business-delegation-transportation', 'Business Delegation Transportation', 'Cars and vans for delegations, factory visits and investor tours.', ['Delegations', 'Factory visits']],
    ['guest-shuttle-services', 'Guest Shuttle Services', 'Shuttles that keep guests moving between hotel, venue and parking.', ['Hotel shuttle', 'Parking shuttle']],
    ['religious-conference-transportation', 'Religious Conference Transportation', 'Transport for satsangs, samagams and large religious gatherings.', ['Satsang', 'Samagam']],
    ['trade-fair-shuttle-services', 'Trade Fair Shuttle Services', 'Visitor shuttles between trade fair grounds, metro and hotels.', ['Visitor shuttle']],
    ['baraat-wedding-procession-bus', 'Baraat & Wedding Procession Bus', 'Bring the whole baraat together and on time.', ['Baraat bus'], star],
    ['rally-public-gathering-transportation', 'Rally & Public Gathering Transportation', 'Multiple buses for rallies, meetings and public gatherings.', ['Multiple buses'], quote],
    ['airport-staff-shuttle', 'Airport Staff Shuttle', 'Round-the-clock shuttles for airport and ground handling staff.', ['24x7'], quote],
    ['railway-station-group-transfers', 'Railway Station Group Transfers', 'Group pickup from the station to your hotel, venue or home town.', ['Station pickup', 'Station drop']],
    ['airport-to-hotel-transfers', 'Airport to Hotel Transfers', 'A driver waiting at arrivals and a direct ride to your hotel.', ['Arrivals pickup'], star],
    ['cruise-port-passenger-transfers', 'Cruise & Port Passenger Transfers', 'Transfers between cruise terminals, ports, hotels and airports.', ['Cruise terminal', 'Port transfer']],
    ['bus-fleet-outsourcing', 'Bus Fleet Outsourcing', 'We supply and run the buses, you focus on your business.', ['Managed fleet'], quote],
    ['fleet-management-services', 'Fleet Management Services', 'Scheduling, drivers and upkeep for your existing vehicles.', ['Scheduling', 'Drivers'], quote],
    ['bus-operator-partnership-program', 'Bus Operator Partnership Program', 'Own buses? Join as a partner operator and receive trip requests.', ['Partner operators'], quote],
    ['transport-management-outsourcing', 'Transport Management Outsourcing', 'One team for routes, rosters, vehicles and monthly billing.', ['Routes', 'Rosters', 'Billing'], quote],
    ['emergency-bus-replacement-service', 'Emergency Bus Replacement Service', 'Breakdown or last-minute cancellation? Call us for a replacement vehicle.', ['Urgent replacement'], quote],
    ['dedicated-chauffeur-driver-services', 'Dedicated Chauffeur & Driver Services', 'Trained drivers for your own car or fleet, by the day or month.', ['Daily', 'Monthly'], quote],
  ]),
  ...line('car', 2010)([
    ['hatchback-taxi', 'Hatchback Taxi', 'Budget-friendly small cars for up to 4 people in the city.', ['4 Seater'], star],
    ['sedan-taxi', 'Sedan Taxi', 'Comfortable sedans with boot space for outstation and airport trips.', ['4 Seater'], star],
    ['suv-taxi', 'SUV Taxi', 'Six and seven seaters for families, luggage and hill roads.', ['6 Seater', '7 Seater'], star],
    ['luxury-taxi', 'Luxury Taxi', 'Mercedes-Benz, BMW, Audi, Volvo and Range Rover with a driver.', ['4 Seater'], star],
    ['premium-muv-group-taxi', 'Premium MUV & Group Taxi', 'Hycross, Carnival, Vellfire, Lexus LM, Urbania and V-Class for premium group travel.', ['6 Seater', '7 Seater', '10+ Seater'], star],
    ['electric-taxi', 'Electric Taxi', 'Quiet, zero-tailpipe-emission cars for city and airport rides.', ['4 Seater', '6 Seater'], star],
  ]),
  ...line('car-service', 3010)([
    ['local-taxi-rental', 'Local Taxi Rental', 'A car and driver for the day for city work, shopping or sightseeing.', ['8 hours / 80 km'], star],
    ['outstation-taxi', 'Outstation Taxi', 'City-to-city cabs with one price for the whole trip.', ['One way', 'Round trip'], star],
    ['airport-taxi', 'Airport Taxi', 'On-time airport pickup and drop, day or night.', ['Pickup', 'Drop'], star],
    ['one-way-taxi', 'One Way Taxi', 'Going only one way? Book just the one-way trip.', ['Drop only']],
    ['round-trip-taxi', 'Round Trip Taxi', 'The same car takes you there, waits and brings you back.', ['Same day', 'Multi-day']],
    ['corporate-car-rental', 'Corporate Car Rental', 'Cars for employees, clients and visitors with one GST bill.', ['GST billing'], star],
    ['monthly-car-rental', 'Monthly Car Rental', 'A car with driver for the full month at a fixed price.', ['Fixed monthly price'], quote],
    ['wedding-car-rental', 'Wedding Car Rental', 'Bride and groom cars plus vehicles for close family.', ['Bridal car', 'Family cars'], star],
    ['self-drive-car-rental', 'Self Drive Car Rental', 'Drive yourself. Share your dates and we confirm the car and documents needed.', ['Self drive'], quote],
    ['tempo-group-taxi', 'Tempo & Group Taxi', 'Tempo travellers and vans when one car is not enough.', ['9 to 26 Seater']],
  ]),
];

/*
 * Rates are starting values for the online fare. Set your real prices in Admin > Vehicles.
 * [slug, name, seatsMin, seatsMax, per km, min km per day, driver per day, local day package, categories]
 */
const v = (category, start) => (rows) =>
  rows.map(([slug, name, seatsMin, seatsMax, perKm, minKmPerDay, driverPerDay, localDayFare, rentalCategorySlugs, description = ''], i) => ({
    slug, name, category, seatsMin, seatsMax, perKm, minKmPerDay, driverPerDay, localDayFare, rentalCategorySlugs, description,
    sortOrder: start + i,
    featured: true,
  }));

const LUX = ['luxury-bus-rental'];
const URB = ['urbania-rental', 'tempo-group-taxi'];
const TT = ['tempo-traveller-rental', 'tempo-group-taxi'];
const MINI = ['mini-bus-rental'];

/** No correct free photo was found for these, so the site shows an icon until the admin uploads one. */
const NO_PHOTO = new Set(['maruti-wagon-r']);

export const CATALOG_VEHICLE_SEED = [
  ...v('coach', 10)([
    ['volvo-b8r', 'Volvo B8R', 41, 45, 75, 300, 800, 18000, LUX, 'Air-suspension luxury coach with pushback seats, a popular pick for long highway journeys.'],
    ['volvo-b11r', 'Volvo B11R Multi-Axle', 45, 53, 85, 300, 900, 22000, LUX, 'Three-axle coach with a smooth ride and a large luggage hold.'],
    ['volvo-9600', 'Volvo 9600', 36, 55, 90, 300, 900, 25000, LUX, 'Volvo’s premium coach range, available in seater and sleeper layouts.'],
    ['scania-coach', 'Scania Coach', 40, 53, 85, 300, 900, 22000, LUX, 'Powerful multi-axle coach known for stable high-speed cruising.'],
    ['mercedes-coach', 'Mercedes-Benz Coach', 35, 49, 85, 300, 900, 22000, LUX, 'Premium coach with wide seats and a quiet cabin.'],
    ['bharatbenz-bus', 'BharatBenz Bus', 30, 49, 62, 300, 800, 15000, LUX, 'Dependable AC coach for outstation groups.'],
    ['sleeper-bus', 'AC Sleeper Bus', 30, 36, 65, 300, 800, 16000, LUX, 'Lie-flat berths for overnight group travel.'],
    ['ac-seater-bus', 'AC Seater Bus', 35, 49, 52, 300, 700, 13000, LUX, 'Value AC coach with pushback seats for 35 to 49 people.'],
    ['multi-axle-bus', 'Multi-Axle Bus', 45, 53, 80, 300, 900, 20000, LUX, 'Bigger, steadier coach for large groups with luggage.'],
  ]),
  ...v('bus', 30)([
    ['urbania-10-seater', 'Force Urbania 10 Seater', 10, 10, 34, 250, 600, 7500, URB, 'Spacious layout with recliners and individual AC vents.'],
    ['urbania-12-seater', 'Force Urbania 12 Seater', 12, 12, 35, 250, 600, 7800, URB, 'The balanced Urbania layout for families and teams.'],
    ['urbania-14-seater', 'Force Urbania 14 Seater', 14, 14, 36, 250, 600, 8000, URB, 'More seats, same smooth ride and large windows.'],
    ['urbania-16-seater', 'Force Urbania 16 Seater', 16, 16, 38, 250, 600, 8500, URB, 'Full-size Urbania for bigger groups travelling light.'],
    ['tempo-traveller-9-seater', '9 Seater Tempo Traveller', 9, 9, 24, 250, 500, 5000, TT, 'Extra legroom and luggage space for small groups.'],
    ['tempo-traveller-12-seater', '12 Seater Tempo Traveller', 12, 12, 24, 250, 500, 5200, TT, 'The most booked size for family trips.'],
    ['tempo-traveller-17-seater', '17 Seater Tempo Traveller', 17, 17, 27, 250, 500, 6000, TT, 'Good for extended families and office teams.'],
    ['tempo-traveller-20-seater', '20 Seater Tempo Traveller', 20, 20, 30, 250, 600, 6800, TT, 'Room for a full tour group with one driver.'],
    ['tempo-traveller-26-seater', '26 Seater Tempo Traveller', 26, 26, 34, 250, 600, 7800, TT, 'The largest tempo traveller, close to a mini bus.'],
    ['mini-bus-25-seater', '25 Seater Mini Bus', 25, 25, 38, 250, 600, 8500, MINI, 'AC mini bus for weddings, school trips and tours.'],
    ['mini-bus-27-seater', '27 Seater Mini Bus', 27, 27, 40, 250, 600, 9000, MINI, 'Two more seats and a roomy aisle.'],
    ['electric-bus', 'Electric Bus', 30, 45, 60, 200, 800, 15000, ['electric-bus-rental'], 'Low-noise AC electric bus for city and campus routes.'],
  ]),
  ...v('cab', 200)([
    ['maruti-swift', 'Maruti Swift', 4, 4, 11, 250, 300, 1900, ['hatchback-taxi']],
    ['maruti-wagon-r', 'Maruti Wagon R', 4, 4, 11, 250, 300, 1800, ['hatchback-taxi']],
    ['tata-tiago', 'Tata Tiago', 4, 4, 11, 250, 300, 1800, ['hatchback-taxi']],
    ['hyundai-i20', 'Hyundai i20', 4, 4, 12, 250, 300, 2100, ['hatchback-taxi']],
    ['dzire', 'Maruti Dzire', 4, 4, 12, 250, 300, 2200, ['sedan-taxi']],
    ['maruti-ciaz', 'Maruti Ciaz', 4, 4, 14, 250, 300, 2600, ['sedan-taxi']],
    ['honda-amaze', 'Honda Amaze', 4, 4, 13, 250, 300, 2300, ['sedan-taxi']],
    ['hyundai-aura', 'Hyundai Aura', 4, 4, 13, 250, 300, 2300, ['sedan-taxi']],
    ['hyundai-verna', 'Hyundai Verna', 4, 4, 15, 250, 300, 2900, ['sedan-taxi']],
    ['ertiga', 'Maruti Ertiga', 6, 6, 15, 250, 350, 2900, ['suv-taxi']],
    ['toyota-rumion', 'Toyota Rumion', 6, 6, 16, 250, 350, 3000, ['suv-taxi']],
    ['innova-crysta', 'Toyota Innova Crysta', 6, 7, 20, 250, 400, 3900, ['suv-taxi', 'luxury-car-suv-rental']],
    ['kia-carens', 'Kia Carens', 6, 7, 17, 250, 350, 3300, ['suv-taxi']],
    ['mahindra-scorpio-n', 'Mahindra Scorpio N', 6, 7, 19, 250, 400, 3800, ['suv-taxi']],
    ['mahindra-xuv700', 'Mahindra XUV700', 6, 7, 21, 250, 400, 4300, ['suv-taxi', 'luxury-car-suv-rental']],
    ['hyundai-alcazar', 'Hyundai Alcazar', 6, 7, 20, 250, 400, 4200, ['suv-taxi']],
    ['tata-safari', 'Tata Safari', 6, 7, 20, 250, 400, 4200, ['suv-taxi']],
    ['fortuner', 'Toyota Fortuner', 6, 7, 38, 250, 500, 8000, ['suv-taxi', 'luxury-car-suv-rental']],
    ['mg-hector-plus', 'MG Hector Plus', 6, 7, 20, 250, 400, 4200, ['suv-taxi']],
    ['maruti-grand-vitara', 'Maruti Grand Vitara', 4, 5, 17, 250, 350, 3400, ['suv-taxi']],
    ['mercedes-e-class', 'Mercedes-Benz E-Class', 4, 4, 85, 250, 800, 16000, ['luxury-taxi', 'luxury-car-suv-rental']],
    ['mercedes-s-class', 'Mercedes-Benz S-Class', 4, 4, 170, 250, 1000, 32000, ['luxury-taxi']],
    ['mercedes-c-class', 'Mercedes-Benz C-Class', 4, 4, 70, 250, 800, 13000, ['luxury-taxi']],
    ['bmw-3-series', 'BMW 3 Series', 4, 4, 70, 250, 800, 13000, ['luxury-taxi']],
    ['bmw-5-series', 'BMW 5 Series', 4, 4, 85, 250, 800, 16000, ['luxury-taxi', 'luxury-car-suv-rental']],
    ['bmw-7-series', 'BMW 7 Series', 4, 4, 170, 250, 1000, 32000, ['luxury-taxi']],
    ['audi-a6', 'Audi A6', 4, 4, 80, 250, 800, 15000, ['luxury-taxi']],
    ['audi-a8-l', 'Audi A8 L', 4, 4, 165, 250, 1000, 30000, ['luxury-taxi']],
    ['volvo-s90', 'Volvo S90', 4, 4, 80, 250, 800, 15000, ['luxury-taxi']],
    ['range-rover', 'Range Rover', 4, 4, 175, 250, 1000, 34000, ['luxury-taxi']],
    ['innova-hycross', 'Toyota Innova Hycross', 6, 7, 24, 250, 400, 4800, ['premium-muv-group-taxi', 'luxury-car-suv-rental']],
    ['kia-carnival', 'Kia Carnival', 6, 7, 45, 250, 600, 9000, ['premium-muv-group-taxi', 'luxury-car-suv-rental']],
    ['toyota-vellfire', 'Toyota Vellfire', 6, 6, 95, 250, 800, 18000, ['premium-muv-group-taxi']],
    ['lexus-lm', 'Lexus LM', 4, 6, 170, 250, 1000, 32000, ['premium-muv-group-taxi']],
    ['force-urbania', 'Force Urbania', 10, 16, 36, 250, 600, 8000, ['premium-muv-group-taxi']],
    ['mercedes-v-class', 'Mercedes-Benz V-Class', 6, 7, 95, 250, 800, 18000, ['premium-muv-group-taxi']],
    ['mg-windsor-ev', 'MG Windsor EV', 4, 4, 15, 200, 300, 2600, ['electric-taxi']],
    ['tata-xpres-t-ev', 'Tata Xpres-T EV', 4, 4, 13, 180, 300, 2200, ['electric-taxi']],
    ['tata-nexon-ev', 'Tata Nexon EV', 4, 4, 15, 200, 300, 2600, ['electric-taxi']],
    ['tata-tigor-ev', 'Tata Tigor EV', 4, 4, 13, 180, 300, 2200, ['electric-taxi']],
    ['byd-emax-7', 'BYD eMAX 7', 6, 7, 22, 250, 400, 4500, ['electric-taxi']],
    ['byd-atto-3', 'BYD Atto 3', 4, 4, 20, 250, 400, 4000, ['electric-taxi']],
  ]),
].map((row) => ({ ...row, imageUrl: NO_PHOTO.has(row.slug) ? '' : `/images/vehicles/${row.slug}.webp` }));

const VEHICLE_PHOTO = {
  'urbania-rental': 'urbania-12-seater', 'tempo-traveller-rental': 'tempo-traveller-12-seater', 'mini-bus-rental': 'mini-bus-25-seater', 'school-college-bus-rental': 'school-bus',
  'airport-transfer-services': 'tempo-traveller-17-seater', 'electric-bus-rental': 'electric-bus', 'luxury-car-suv-rental': 'innova-crysta', 'vip-executive-transportation': 'mercedes-v-class',
  'monthly-bus-rental': 'ac-seater-bus', 'long-term-bus-leasing': 'bharatbenz-bus', 'dedicated-bus-on-contract': 'mini-bus-27-seater', 'bulk-bus-booking': 'ac-seater-bus',
  'employee-transportation-services': 'mini-bus-27-seater', 'factory-industrial-transportation': 'bharatbenz-bus', 'it-company-employee-shuttle': 'mini-bus-25-seater',
  'hatchback-taxi': 'maruti-swift', 'sedan-taxi': 'dzire', 'suv-taxi': 'innova-crysta', 'luxury-taxi': 'mercedes-e-class', 'premium-muv-group-taxi': 'kia-carnival', 'electric-taxi': 'tata-nexon-ev',
  'local-taxi-rental': 'honda-amaze', 'outstation-taxi': 'ertiga', 'airport-taxi': 'maruti-ciaz', 'one-way-taxi': 'dzire', 'round-trip-taxi': 'kia-carens', 'corporate-car-rental': 'hyundai-verna',
  'monthly-car-rental': 'hyundai-aura', 'wedding-car-rental': 'mercedes-s-class', 'self-drive-car-rental': 'hyundai-i20', 'tempo-group-taxi': 'tempo-traveller-9-seater',
  'government-bus-rental': 'scania-coach', 'hotel-resort-transportation': 'urbania-14-seater', 'sports-team-transportation': 'volvo-b8r', 'mice-transportation': 'mercedes-coach',
  'airline-crew-transportation': 'force-urbania', 'hospital-healthcare-staff-transportation': 'tempo-traveller-20-seater', 'university-campus-shuttle-services': 'electric-bus', 'film-shooting-crew-transportation': 'tempo-traveller-26-seater',
  'business-delegation-transportation': 'toyota-vellfire', 'guest-shuttle-services': 'urbania-12-seater', 'airport-staff-shuttle': 'mini-bus-27-seater', 'railway-station-group-transfers': 'tempo-traveller-12-seater',
  'airport-to-hotel-transfers': 'tempo-traveller-17-seater', 'dedicated-chauffeur-driver-services': 'bmw-5-series', 'automotive-industry-transportation': 'ac-seater-bus', 'training-institute-transportation': 'mini-bus-25-seater',
  'bus-fleet-outsourcing': 'volvo-9600', 'emergency-bus-replacement-service': 'multi-axle-bus', 'baraat-wedding-procession-bus': 'volvo-b11r', 'business-park-transportation': 'mini-bus-25-seater',
};
const SCENE_PHOTO = {
  'luxury-bus-rental': 'coach-hills', 'corporate-bus-rental': 'coach-interior', 'wedding-bus-rental': 'coach-taj', 'outstation-bus-rental': 'coach-night',
  'travel-tourism-services': 'coach-taj', 'rajasthan-tour-bus-rental': 'coach-taj', 'international-tourist-group-transportation': 'coach-taj',
  'amarnath-yatra-bus-rental': 'himachal-bend', 'hill-station-tour-transportation': 'himachal-dawn', 'religious-tour-yatra-bus-rental': 'himachal-front', 'group-tour-travel-bus-rental': 'himachal-bend',
  'destination-wedding-transportation': 'coach-taj', 'concert-festival-transportation': 'coach-night', 'event-exhibition-transportation': 'himachal-front', 'project-site-transportation': 'himachal-front',
  'transport-management-outsourcing': 'coach-interior', 'fleet-management-services': 'coach-night', 'bus-operator-partnership-program': 'himachal-dawn',
};
/** Starting photo for a category. The admin can upload another one at any time. */
export const categoryPhoto = (slug) =>
  VEHICLE_PHOTO[slug] ? `/images/vehicles/${VEHICLE_PHOTO[slug]}.webp` : `/images/site/${SCENE_PHOTO[slug] || 'coach-hills'}-wide.webp`;

/** Old names people still search for; they lead to the city’s current page. */
export const CITY_ALIASES = {
  'gurgaon': 'gurugram',
  'murwara': 'katni',
  'robertson-pet': 'kolar',
  'bangalore': 'bengaluru',
  'mysore': 'mysuru',
  'hubli': 'hubballi',
  'mangalore': 'mangaluru',
  'belgaum': 'belagavi',
  'gulbarga': 'kalaburagi',
  'bellary': 'ballari',
  'shimoga': 'shivamogga',
  'tumkur': 'tumakuru',
  'allahabad': 'prayagraj',
  'ganganagar': 'sri-ganganagar',
  'dhaulpur': 'dholpur',
  'chapra': 'chhapra',
  'arrah': 'ara',
  'trivandrum': 'thiruvananthapuram',
  'cochin': 'kochi',
  'pondicherry': 'puducherry',
  'ootacamund': 'ooty',
  'vizag': 'visakhapatnam',
  'banaras': 'varanasi',
  'calcutta': 'kolkata',
  'bombay': 'mumbai',
  'madras': 'chennai',
  'baroda': 'vadodara',
  'calicut': 'kozhikode',
  'poona': 'pune',
  'simla': 'shimla',
  'goa': 'panaji'
};

/** Cities that already had a page but are not in the client’s sheet, so old links keep working. */
export const LEGACY_CITIES = [
  ['Bagaha', 'Bihar', 27.0993, 84.09], ['Chirkunda', 'Jharkhand', 23.7476, 86.785], ['Payyanur', 'Kerala', 12.1, 75.2],
  ['Chhatarpur', 'Madhya Pradesh', 24.9165, 79.5812], ['Ichalkaranji', 'Maharashtra', 16.691, 74.46],
  ['Bhusawal', 'Maharashtra', 21.0436, 75.785], ['Kumarapalayam', 'Tamil Nadu', 11.4433, 77.6958],
  ['Habra', 'West Bengal', 22.8443, 88.6564], ['Shantipur', 'West Bengal', 23.2549, 88.4295],
  ['Raniganj', 'West Bengal', 23.6167, 87.1167], ['Bangaon', 'West Bengal', 23.045, 88.8286],
  ['Vatakara', 'Kerala', 11.6085, 75.5917], ['Port Blair', 'Andaman and Nicobar Islands', 11.6234, 92.7265], ['Silvassa', 'Dadra and Nagar Haveli', 20.2738, 72.9967],
];
