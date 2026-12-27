// What sharing saves. One shared seat counts as one vehicle trip not made, of the same kind as the ride.
// kg of CO2 per km: India GHG Program, Road Transport Technical Paper 2015: petrol hatchback under 1400 cc, scooter under 110 cc.
export const PER_KM = { car: .13, bike: .035 };
const PER_LITRE = 2.27; // kg of CO2 from a litre of petrol
const LEVELS = [['Seed', 0], ['Sprout', 10], ['Sapling', 50], ['Tree', 150], ['Forest', 500]];

export function total(trips) {
  const sum = f => trips.reduce((n, t) => n + f(t), 0), co2 = sum(t => t.co2), i = LEVELS.findLastIndex(l => co2 >= l[1]), next = LEVELS[i + 1];
  return { count: trips.length, co2, km: sum(t => t.km), litres: co2 / PER_LITRE, level: LEVELS[i][0], next: next && { name: next[0], left: next[1] - co2 }, part: next ? (co2 - LEVELS[i][1]) / (next[1] - LEVELS[i][1]) : 1 };
}
export const show = n => n >= 100 ? Math.round(n).toLocaleString('en-IN') : n.toFixed(1);
export const vehicles = n => `${n} vehicle ${n === 1 ? 'trip' : 'trips'}`;

// Draws the certificate, 1200 x 850. dots are the pickup places as [x, y] from 0 to 1.
export async function drawCertificate(canvas, { name, sum, from, to, dots }) {
  await Promise.all(['400', '600', '800'].map(w => document.fonts.load(`${w} 30px Overpass`))).catch(() => {});
  const c = canvas.getContext('2d'), W = canvas.width = 1200, H = canvas.height = 850, ink = '#15171a', soft = '#5d636b', green = '#0c8a50';
  const text = (s, x, y, size, weight = 400, colour = ink, align = 'left') => { c.font = `${weight} ${size}px Overpass, Roboto, sans-serif`; c.fillStyle = colour; c.textAlign = align; c.fillText(s, x, y); };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  c.fillStyle = green; c.fillRect(0, 0, 430, H);
  c.fillStyle = 'rgba(255,255,255,.3)'; for (const [x, y] of dots) { c.beginPath(); c.arc(30 + x * 370, 60 + y * 350, 3.5, 0, 7); c.fill(); }
  text('CO₂ saved, estimated', 50, 540, 25, 600, '#fff');
  let size = 124; const big = show(sum.co2); c.font = `800 ${size}px Overpass`; while (c.measureText(big).width > 260) c.font = `800 ${--size}px Overpass`;
  text(big, 46, 660, size, 800, '#fff'); const w = c.measureText(big).width; text('kg', 60 + w, 660, 46, 800, '#fff');
  c.fillStyle = '#f8c81c'; c.beginPath(); c.roundRect(50, 715, 330, 66, 12); c.fill(); text(`Level: ${sum.level}`, 215, 759, 29, 800, ink, 'center');
  text('Hyderabad Pool', 490, 100, 28, 800); text('Green certificate', 490, 205, 62, 800);
  text('Presented to', 490, 290, 25, 400, soft);
  size = 54; c.font = `800 ${size}px Overpass`; while (c.measureText(name).width > 650 && size > 20) c.font = `800 ${--size}px Overpass`; text(name, 490, 352, size, 800);
  text('for sharing rides instead of driving separately.', 490, 402, 25, 400, soft);
  c.fillStyle = '#e4e6e9'; c.fillRect(490, 450, 650, 2);
  [[String(sum.count), sum.count === 1 ? 'vehicle trip' : 'vehicle trips', 'off the road'], [show(sum.km), 'km', 'shared'], [show(sum.litres), 'litres of', 'petrol saved']].forEach(([n, a, b], i) => { const x = 490 + i * 225; text(n, x, 532, 52, 800); text(a, x, 572, 23, 400, soft); text(b, x, 602, 23, 400, soft); });
  c.fillStyle = '#e4e6e9'; c.fillRect(490, 646, 650, 2);
  text(from === to ? from : `${from} to ${to}`, 490, 694, 24, 600);
  text('Estimate from trips confirmed with a pickup code. Not an official carbon credit.', 490, 742, 18, 400, soft);
  text('adibatla-pool.web.app', 490, 781, 22, 600, green);
}
