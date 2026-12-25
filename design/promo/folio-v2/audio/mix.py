"""Mix the score and the effects, then set the level: python mix.py [out.wav]"""
import sys, time, warnings; from dsp import *; from dsp import _smooth; import music as M, fx, pyloudnorm as pl; from concurrent.futures import ThreadPoolExecutor; from ref import show, B as BANDS
warnings.filterwarnings('ignore'); T0 = time.time(); meter = pl.Meter(SR)
def level(x, target): L = meter.integrated_loudness(x[:int(LEN * SR)]); return x * 10 ** ((target - L) / 20)
import hashlib, os, pickle
key = hashlib.md5(open('music.py', 'rb').read() + open('dsp.py', 'rb').read()).hexdigest()[:10]; store = f'cache-{key}.pkl'      # the instruments are played once, then kept
if os.path.exists(store): P, kick, bass_, pad_, clap_, hats_, shaker_, perc_, syn_lo, syn_hi, warm_ = pickle.load(open(store, 'rb'))
else:
    with ThreadPoolExecutor(4) as ex:                             # the sampled instruments are played side by side
        jobs = {k: ex.submit(play, *a) for k, a in {'mar': (12, M.arp('lo')), 'kal': (108, M.arp('hi')), 'vib': (11, M.lead()), 'pno': (0, M.piano()), 'str': (48, M.strings()), 'cho': (52, M.choir()), 'har': (46, [(t, d, p, v * .8) for t, d, p, v in M.arp('hi') if t < 2.4 or t > 11.9])}.items()}
        P = {k: j.result().astype('f4') for k, j in jobs.items()}
    kick, bass_, pad_, clap_, hats_, shaker_, perc_, syn_lo, syn_hi, warm_ = [x.astype('f4') for x in (M.kick(), M.bass(), M.pad(), M.clap(), M.hats(), M.shaker(), M.perc(), M.plucksynth(M.arp('lo'), .8), M.plucksynth(M.arp('hi'), 1.3), M.warm())]
    pickle.dump((P, kick, bass_, pad_, clap_, hats_, shaker_, perc_, syn_lo, syn_hi, warm_), open(store, 'wb'), 4)
soft, mid = M.pump(.62), M.pump(.34, .02, .16)
tracks = {  # sound, level, long room, short room, echo, breathing
 'kick': (kick, -19.0, 0, .02, 0, None), 'bass': (bass_, -21.6, 0, 0, 0, mid), 'pad': (pad_, -25.4, .30, 0, 0, soft), 'clap': (clap_, -26.6, .10, .32, 0, None), 'hats': (hats_, -34.5, .03, .12, 0, None), 'shaker': (shaker_, -37.5, .02, .10, 0, None), 'perc': (perc_, -31.5, .10, .30, .12, None),
 'mar': (level(P['mar'], -25) + level(syn_lo, -28), -24.8, .16, .22, .10, mid), 'kal': (level(P['kal'], -25) + level(syn_hi, -27), -27.6, .30, .12, .34, mid), 'vib': (level(P['vib'], -25) + level(warm_, -27.5), -26.4, .34, .08, .24, mid), 'har': (P['har'], -32.5, .3, .1, .2, mid), 'pno': (lp(P['pno'], 5200, .7), -26.0, .40, .06, .10, None), 'str': (bp(P['str'], 220), -29.0, .36, 0, 0, soft), 'cho': (bp(P['cho'], 260, 6500), -30.5, .60, 0, 0, None)}
music, longs, shorts, echo = buf(), buf(), buf(), buf(); solo = {}
for k, (x, L, a, b, e, g) in tracks.items():
    x = level(x, L); x = x * g if g is not None else x; solo[k] = x; music += x; longs += x * a; shorts += x * b; echo += x * e
echo = delay(echo, .45, .40, 6); longs += echo * .35; fdry, fsend = fx.make(); HALL, ROOM, VAST = room(2.3, 220, 7500, .022, seed=36), room(.55, 260, 9000, .006, seed=1), room(3.6, 260, 8200, .03, seed=29)   # the seeds whose echo treats every note evenly (seeds.py)
mw = echo * .9 + wet(longs, HALL) * .9 + wet(shorts, ROOM) * .8
# One breath of silence before each big hit, so the hit lands.
gap = np.ones(N); 
for t, d, lo in ((2.4, .07, .3), (12.0, .12, .04), (19.2, .16, .03)):
    i, j = int((t - d) * SR), int(t * SR); k = int(.03 * SR); gap[i:j] = lo; gap[i - k:i] = np.linspace(1, lo, k)
music = (music + mw) * gap[:, None]; music = music + bp(music, 380, 4200, 1) * M.curve([(0, .25), (2.3, .3), (2.4, .5), (4.8, .62), (7.2, .52), (9.6, .40), (11.9, .35), (12, .2), (16.8, .25), (19.1, .2), (19.2, .3), (24, .3)])[:, None]      # the tune stays clear on small speakers
FXG = .52; fxs = (fdry + wet(fsend, VAST) * .62) * FXG
# Effects stand up more where the beat is full; their deep hits stay as they are. The music dips a little under each one.
FXR = 10 ** (M.curve([(0, 2), (2.3, 1), (2.4, 0), (2.7, 3), (4.7, 3), (4.8, 1), (5.1, 4), (7.1, 4), (7.2, 2), (7.5, 5), (9.5, 5), (9.6, 3), (9.9, 6), (11.2, 6), (11.9, 2), (12, 0), (12.3, 3), (14.3, 4), (16.2, 4), (16.9, 4), (18.4, 2), (19.1, 0), (24, 0)]) / 20)[:, None]; fhi = bp(fxs, 190); fxs = (fxs - fhi) + fhi * FXR
ev = np.sqrt(np.convolve((bp(fxs, 300, 7000) ** 2).mean(1), np.ones(480) / 480, 'same')); ev = -_smooth(-ev, 1 - np.exp(-1 / (.003 * SR)), 1 - np.exp(-1 / (.11 * SR))); dip = 1 - .34 * np.clip(ev / .045, 0, 1); dip[:int(2.4 * SR)] = 1; mhi = bp(music, 260); music = (music - mhi) + mhi * dip[:, None]
fade = np.ones(N); i, j = int(22.7 * SR), int(23.97 * SR); fade[i:j] = np.linspace(1, 0, j - i) ** 1.5; fade[j:] = 0
RIDE = M.curve([(0, -4.4), (2.2, -3.6), (2.39, -3), (2.4, -1.6), (4.6, -2), (4.8, -1), (7.2, -.5), (9.6, -.2), (11.2, -.4), (11.99, -1.2), (12, 1.4), (16.1, 1), (16.8, -1.4), (18.3, -.4), (19.19, 1.2), (19.2, 1), (21.6, 0), (24, 0)])          # the quiet parts stay quiet
def master(m, f):
    x = bp((m + f) * fade[:, None], 24); low = lp(x, 120, .7); mono = low.mean(1, keepdims=True); x = x - low + mono                      # the lows sit in the middle
    x = comp(x, -20, 1.8) * 10 ** (RIDE / 20)[:, None]; x = level(x, -14.0); sub = bp(x, None, 58, 2); x = x - sub * SUB; air = bp(x, 6500, None, 1); x = x + air * AIR + bp(x, 1800, 6500, 1) * PRES; x = np.tanh(x * .9) / .9 * 1.0
    for _ in range(3): x = limit(level(x, -14.0), .86)
    return x
AIR, PRES, SUB = .55, .20, .22; out = master(music, fxs)[:int(LEN * SR)]; f = sys.argv[1] if len(sys.argv) > 1 else 'mix.wav'
sf.write(f, out, SR, subtype='PCM_24'); np.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'stems.npy'), np.stack([music, fxs]).astype('f4'))
up = resample_poly(out, 4, 1, axis=0); print('true peak', round(20 * np.log10(np.abs(up).max()), 2), 'seconds', round(time.time() - T0, 1)); print(' ' * 58, ' '.join(f'{lo:>6}' for lo, _ in BANDS)); show(f)
for a, b, k in ((0, 2.4, 'plan'), (2.4, 4.8, 'app'), (4.8, 7.2, 'find'), (7.2, 9.6, 'win'), (9.6, 12, 'run'), (12, 14.4, 'roof'), (14.4, 16.8, 'team'), (16.8, 19.2, 'climb'), (19.2, 24, 'end')): print(k, end=' '); show(f, a, b)
