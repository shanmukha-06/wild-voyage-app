const { ECO_PLACES, ORIGIN_CITIES, OTHER_PLACES, FEE_PER_VISIT, GUIDE_REQUIRED } = require('./data/places');

const PLACES = [
  ...ECO_PLACES.map(place => ({ ...place, category: 'Eco-tourism' })),
  ...ORIGIN_CITIES.map(place => ({ ...place, category: 'City' })),
  ...OTHER_PLACES
];
const money = n => '₹' + Math.round(n).toLocaleString('en-IN');

function findPlace(name) {
  const q = String(name || '').trim().toLowerCase();
  return PLACES.find(p => p.name.toLowerCase() === q) || null;
}

function haversine(a, b) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]), dLon = toRad(b[1] - a[1]);
  const x = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function modesFor(km) {
  if (km <= 8) return [
    ['🚶', 'Walk', 'Free, best for short hops in town'],
    ['🚲', 'Bicycle or bike-share', 'Cheap and flexible'],
    ['🛺', 'Auto-rickshaw or cab', 'Quick door-to-door, about 15–30 min']];
  if (km <= 80) return [
    ['🚕', 'Cab or self-drive car', 'Flexible and comfortable with luggage'],
    ['🚌', 'State or private bus', 'Most economical at this distance'],
    ['🏍️', 'Motorbike', 'Fun for experienced riders; check helmet rules']];
  if (km <= 500) return [
    ['🚗', 'Road trip by car', 'Stop when you like; plan fuel stops'],
    ['🚌', 'Overnight or intercity bus', 'Budget-friendly; book seats early'],
    ['🚆', 'Train', 'Relaxed and scenic; check IRCTC timetables']];
  if (km <= 1500) return [
    ['🚆', 'Train (sleeper or AC)', 'Great value for long journeys'],
    ['✈️', 'Flight', 'Fastest; compare airports and baggage fees'],
    ['🚗', 'Multi-day road trip', 'Best if you want scenic stops']];
  return [['✈️', 'Flight', 'Recommended for this distance'],
          ['🚆', 'Long-distance train', 'Slower, but a scenic option']];
}

// Standard vs sustainable plan for the same trip
function computeBudget(km, place, people, days, sustainable) {
  const isEco = !!place.season;
  const nights = Math.max(1, days - 1);
  const rooms = Math.ceil(people / 2);               // two people per room
  const visits = Math.min(days, 3);                  // safari or guide days capped at 3
  const perKm = sustainable ? (km <= 80 ? 3 : km <= 500 ? 2 : 1.8)
                            : (km <= 80 ? 10 : km <= 500 ? 4 : 3.5);
  const transit = Math.round(people * km * 2 * perKm);
  const stay = rooms * nights * (sustainable ? 1000 : 2000);
  const entry = isEco ? (FEE_PER_VISIT[place.name] || 600) * people * visits : 0;
  const guide = (isEco && GUIDE_REQUIRED.includes(place.name)) ? 800 * visits : 0;
  const food = people * days * (sustainable ? 400 : 600);
  const fees = entry + guide;
  return { transit, stay, fees, food, total: transit + stay + fees + food };
}

function ecoTips(c, n, e, budget, sustainable, km, people) {
  const tips = [];
  const pct = v => Math.round(v / (c.total || 1) * 100);
  if (pct(c.transit) >= 30)
    tips.push(`Transit is ${pct(c.transit)}% of your spend. Shared buses or trains instead of a private cab could save about ${money(n.transit - e.transit)}.`);
  if (pct(c.stay) >= 30)
    tips.push(`Stays are ${pct(c.stay)}% of the budget. Homestays and sharing rooms keep costs down and put money into local families.`);
  if (pct(c.fees) >= 30)
    tips.push(`Permit and safari fees are ${pct(c.fees)}% of the budget. Choose one safari a day, and book official slots early to avoid touts.`);
  if (budget && c.total > budget)
    tips.push(`You are ${money(c.total - budget)} over budget. Cut one day, share a room, or switch to sustainable mode.`);
  if (budget && c.total <= budget)
    tips.push('You are within budget. Spend the spare money on a community-run guide or a conservation fee.');
  if (km > 500)
    tips.push('For a trip this long, an overnight train uses far less fuel than flying and can replace one hotel night.');
  tips.push('Carry a refillable bottle. Plastic bottles and bags are banned in most protected areas.');
  if (people > 1)
    tips.push(`Share one vehicle across your ${people} travellers. It cuts fuel use and the cost per person.`);
  if (!sustainable)
    tips.push(`Sustainable mode lowers this estimate by about ${money(n.total - e.total)}.`);
  return tips.slice(0, 6);
}

function estimate({ from, to, travellers, days, budget, sustainable }) {
  const f = findPlace(from), t = findPlace(to);
  if (!f || !t) throw Object.assign(new Error('Please choose both places from the suggestions.'), { status: 400 });
  if (f.name === t.name) throw Object.assign(new Error('Start and destination are the same. Pick a different place.'), { status: 400 });

  const km = Math.round(haversine(f.pos, t.pos) * 1.2);   // straight line x 1.2 as a rough road distance
  const normal = computeBudget(km, t, travellers, days, false);
  const eco = computeBudget(km, t, travellers, days, true);
  const selected = sustainable ? eco : normal;

  return {
    from: f.name, to: t.name, km,
    place: t,
    modes: modesFor(km),
    normal, eco, selected,
    savings: normal.total - eco.total,
    tips: ecoTips(selected, normal, eco, budget, sustainable, km, travellers),
    travellers, days, budget, sustainable
  };
}

module.exports = { PLACES, findPlace, estimate };
