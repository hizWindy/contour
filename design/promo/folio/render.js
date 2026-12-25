// node render.js <out folder> <worker> <workers> [from] [to]: draws the film picture by picture. Pictures already there are skipped, so it can stop and go on.
// A camera sees movement as a soft blur. So a picture where things move is the mean of several moments inside its shutter time: one for every 2.5 pixels moved (speed.txt, from speed.js), 24 at most.
const fs = require('fs'), path = require('path'), sharp = require('../lib/node_modules/sharp'); sharp.concurrency(1);
const [out, w, W, A = 0, B = 2664] = process.argv.slice(2).map((v, i) => i ? +v : v), dir = path.join(__dirname, 'frames', out), SH = .55, CH = 12, N = 1920 * 1080 * 3; fs.mkdirSync(dir, { recursive: true });
const speed = fs.readFileSync(__dirname + '/speed.txt', 'utf8').trim().split('\n').map(l => +l.split(' ')[1]), many = f => speed[f] < 1 ? 1 : Math.min(24, Math.max(2, Math.ceil(speed[f] / 2.5)));
(async () => { const v = await require('./beam.js').open('http://127.0.0.1:8090/folio.html', 2);
  const shot = async t => { const miss = await v.until(v.p.evaluate(async t => { await window.seek(t); return [...document.querySelectorAll('img')].filter(i => i.dataset.miss !== undefined && i.style.display !== 'none').map(i => i.src + ' ' + i.dataset.miss); }, t)); if (miss.length) console.log('MISSING PICTURE at', t, miss);
    const d = await v.take() ?? await v.take(); if (!d) throw new Error('no picture at ' + t); return sharp(d).removeAlpha().resize(1920, 1080, { kernel: 'lanczos3' }).raw().toBuffer(); };
  let n = 0, s = 0; const t0 = Date.now(); for (let k = Math.floor(A / CH); k * CH < B; k++) { if (k % W !== w) continue;
    for (let f = Math.max(A, k * CH); f < Math.min(B, (k + 1) * CH); f++) { const to = path.join(dir, String(f).padStart(4, '0') + '.png'); if (fs.existsSync(to)) continue; const M = many(f), sum = new Uint32Array(N); let px;
      for (let j = 0; j < M; j++) { px = await shot(Math.max(0, f / 60 + ((j + .5) / M - .5) * SH / 60)); s++; if (M > 1) for (let i = 0; i < N; i++) sum[i] += px[i]; }
      if (M > 1) { px = Buffer.alloc(N); for (let i = 0; i < N; i++) px[i] = (sum[i] + (M >> 1)) / M; }
      const tmp = to + '.' + w + '.part'; await sharp(px, { raw: { width: 1920, height: 1080, channels: 3 } }).png({ compressionLevel: 1 }).toFile(tmp); fs.renameSync(tmp, to); n++; } }
  const e = (Date.now() - t0) / 1000; console.log(`worker ${w} drew ${n} pictures (${s} samples) in ${e.toFixed(0)} s, ${(e / Math.max(1, s)).toFixed(2)} s a sample`); await v.b.close(); })().catch(e => { console.log('FAILED', w, e.message.slice(0, 400)); process.exit(1); });
