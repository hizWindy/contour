// Draws the landscape to pictures. node prerender.js <out dir> <from frame> <to frame> <samples> <width> [camera file] [step]
const { chromium } = require('playwright'); const fs = require('fs');
(async () => { const [out, a, b, n, W, cam = 'cam.js', step = 1] = process.argv.slice(2).map((v, i) => i === 0 || i === 5 ? v : +v); fs.mkdirSync(out, { recursive: true });
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', e => { console.log('ERR', e.message.slice(0, 1200)); process.exit(1); });
  await p.goto('http://127.0.0.1:8090/' + (cam === 'aus.js' ? 'terrain-aus.html' : 'terrain-test.html')); await p.waitForFunction('window.ready', null, { timeout: 60000 });
  await p.evaluate(async ([W, cam]) => { const c = document.getElementById('c'); c.width = W; c.height = W * 9 / 16; window.cam = await import('./' + cam); }, [W, cam]);
  let t0 = Date.now(), k = 0; for (let f = a; f <= b; f += step) { const name = `${out}/${String(f).padStart(5, '0')}.png`; if (fs.existsSync(name)) continue;
    const s = await p.evaluate(async ([f, n]) => { T.draw(cam.frame(f / 60, n), f); const bl = await new Promise(r => document.getElementById('c').toBlob(r, 'image/png')); const u = new Uint8Array(await bl.arrayBuffer()); let o = ''; for (let i = 0; i < u.length; i += 32768) o += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(o); }, [f, n]);
    fs.writeFileSync(name + '.tmp', Buffer.from(s, 'base64')); fs.renameSync(name + '.tmp', name); k++; if (k === 3 || k % 60 === 0) console.log(f, ((Date.now() - t0) / k / 1000).toFixed(2), 's a frame'); }
  await br.close(); console.log('done', k); })();
