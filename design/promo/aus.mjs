// Australia's outline (Natural Earth, public domain) on an equal-area map, 2048 by 2048, for the 3D model.
import fs from 'fs'; import { createRequire } from 'module'; const require = createRequire(new URL('./lib/node_modules/x.js', import.meta.url));
const topo = require('topojson-client'); const d3 = await import('./lib/node_modules/d3-geo/dist/d3-geo.mjs');
const w = JSON.parse(fs.readFileSync(new URL('./lib/node_modules/world-atlas/countries-10m.json', import.meta.url))); const g = topo.feature(w, w.objects.countries).features.find(f => f.properties.name === 'Australia');
// Keep the mainland and Tasmania and islands near them.
g.geometry.coordinates = g.geometry.coordinates.filter(p => { const [x, y] = d3.geoCentroid({ type: 'Polygon', coordinates: p }); return x > 112 && x < 155 && y > -44.5 && y < -9.5; });
const proj = d3.geoConicEqualArea().parallels([-18, -36]).rotate([-134, 0]).center([0, -27.6]).scale(1).translate([0, 0]); const b = d3.geoPath(proj).bounds(g); const k = 1500 / (b[1][0] - b[0][0]);
proj.scale(k).translate([1024 - k * (b[0][0] + b[1][0]) / 2, 1024 - k * (b[0][1] + b[1][1]) / 2]);
const cities = { Sydney: [151.21, -33.87], Melbourne: [144.96, -37.81], Brisbane: [153.03, -27.47], Perth: [115.86, -31.95], Adelaide: [138.6, -34.93], Canberra: [149.13, -35.28], Hobart: [147.33, -42.88], Darwin: [130.84, -12.46] };
const polys = []; for (const p of g.geometry.coordinates) polys.push(p[0].map(c => proj(c).map(v => Math.round(v * 100) / 100))); fs.writeFileSync('aus-poly.json', JSON.stringify(polys));
fs.writeFileSync('aus.json', JSON.stringify(Object.fromEntries(Object.entries(cities).map(([n, c]) => [n, proj(c).map(v => Math.round((v - 1024) * 10) / 10)])))); console.log(fs.readFileSync('aus.json', 'utf8'));
