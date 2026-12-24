"""Every sound effect, at the moment its movement happens in the film (times in seconds, from the scene files)."""
from dsp import *
P = ['B4', 'D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6']
def T(sec): return np.arange(int(sec * SR)) / SR
def whoosh(dur=.8, lo=300, hi=3200, peak=.6, width=.62, move=(-.6, .6), seed=None, down=False):
    f = (lambda u: lo * (hi / lo) ** np.sin(np.pi * min(1, u / (2 * peak)) if u < peak else np.pi / 2 + np.pi / 2 * (u - peak) / (1 - peak)) ** 1.2 + 1); a = lambda u: (u / peak) ** 2.4 if u < peak else (1 - (u - peak) / (1 - peak)) ** 1.9
    g = (lambda u: f(1 - u)) if down else f; return noise(dur, g, width, a, lambda u: move[0] + (move[1] - move[0]) * u, seed)
def boom(f0=95, f1=37, dur=1.6, click=.25):
    t = T(dur); ph = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / .055)) / SR; x = np.sin(ph) * np.exp(-t / (dur * .27)); x = np.tanh(x * 1.7) / 1.4; x[:600] *= np.linspace(0, 1, 600) ** .5; x += click * bp(rng.standard_normal(len(t)), 700, 5000) * np.exp(-t / .012); return x
def ping(p, dur=2.2, bright=1.0):
    f = midi(p); t = T(dur); x = sum(a * np.sin(2 * np.pi * f * r * t + k) * np.exp(-t / (d * dur * .3)) for k, (r, a, d) in enumerate([(1, 1, 1), (2.0, .34 * bright, .55), (3.01, .16 * bright, .32), (5.43, .07 * bright, .14)])); x[:96] *= np.linspace(0, 1, 96); return x * .6
def pop(p, dur=.16, drop=5, tone=1.0):
    f = midi(p); t = T(dur); ph = 2 * np.pi * np.cumsum(f * 2 ** (drop / 12 * np.exp(-t / .010))) / SR; x = (np.sin(ph) + .22 * tone * np.sin(2 * ph)) * np.exp(-t / .034); x[:48] *= np.linspace(0, 1, 48); return x
def tick(f=2600, dur=.03, soft=1.0, seed=1):
    t = T(dur); r = np.random.default_rng(seed); x = bp(r.standard_normal(len(t)), f * .6, f * 1.7) * np.exp(-t / (.0032 * soft)) * 1.2 + .6 * np.sin(2 * np.pi * f * t) * np.exp(-t / (.0046 * soft)); return x / (np.abs(x).max() + 1e-9)
def clack(deep=170, up=False):
    t = T(.12); x = .9 * np.sin(2 * np.pi * deep * t * (1 + .3 * np.exp(-t / .006))) * np.exp(-t / .020) + .9 * bp(rng.standard_normal(len(t)), 1300, 4600) * np.exp(-t / .0045) + .4 * bp(rng.standard_normal(len(t)), 300, 900) * np.exp(-t / .013); x /= np.abs(x).max(); return x * (.45 if up else 1)
def click(): t = T(.05); return (np.sin(2 * np.pi * 1250 * t) * np.exp(-t / .005) * .7 + bp(rng.standard_normal(len(t)), 1600, 6000) * np.exp(-t / .003) + .6 * np.sin(2 * np.pi * 240 * t) * np.exp(-t / .012)) * .7
def riser(dur, f0=220, f1=1760, seed=3):
    t = T(dur); u = t / dur; x = noise(dur, lambda v: 420 * 16 ** (v ** 1.35), .7, lambda v: v ** 2.3, lambda v: .5 * np.sin(v * 14) * (1 - v), seed)[:len(t)]; tone = np.zeros(len(t))
    for k, d in enumerate((-.10, 0, .11)): tone += np.sin(2 * np.pi * np.cumsum(f0 * (f1 / f0) ** (u ** 1.6) * 2 ** (d / 12)) / SR + k)
    m = min(len(x), len(t)); return x[:m] * .8 + st(tone[:m] * u[:m] ** 3 * .09)
def suck(dur=.9, seed=5): return noise(dur, lambda v: 260 * 14 ** (v ** 1.2), .8, lambda v: v ** 3.6, None, seed)
def swipe(up=True, dur=.28, seed=9): return noise(dur, (lambda v: 1400 * 3.4 ** v) if up else (lambda v: 4600 * 3.4 ** -v), .5, lambda v: np.sin(np.pi * v ** .7) ** 1.6, lambda v: -.5 + v, seed)
def make():
    dry, hall = buf(), buf()                                     # dry goes out as it is; hall is sent to the long room
    def both(x, t, g=1.0, p=0.0, w=.35): put(dry, x, t, g, p); put(hall, x, t, g * w, p)
    W = lambda c, dur=.8, g=.3, w=.3, **k: both(whoosh(dur, **k), c - dur * k.get('peak', .6), g, 0, w)          # its loudest point lands on c
    # 1: night, the signals, the climb
    for t, p, x, g in ((1.2, 'B4', -.1, .135), (2.4, 'F#5', -.45, .105), (3.0, 'A5', .45, .10), (3.6, 'D6', 0, .12)): both(ping(n(p), 3.4), t, g, x, 1.5); both(boom(70, 40, 1.0, 0), t, .26 if t == 1.2 else .16, 0, .5); both(pop(n(p) - 12), t + .27, .08, x, .6)
    W(.95, 1.5, .10, .8, lo=240, hi=1500); W(4.2, .8, .10, .6, lo=300, hi=1700); W(5.15, 1.1, .11, .7, lo=300, hi=2200); both(riser(2.55, 146.8, 1174.7), 4.62, .34, 0, .45); both(suck(.85), 6.33, .34, 0, .4)
    # 2: the drop and the name
    both(boom(110, 36, 2.4, .4), 7.2, .85, 0, .35); both(sample('misc_cineboom'), 7.2, .28, 0, .3); both(bp(sample('drum_cymbal_soft'), 900), 7.2, .20, 0, .9)
    for i, p in enumerate(['D5', 'F#5', 'A5', 'B5', 'D6', 'F#6', 'A6']): both(ping(n(p), 1.8, .8), 7.94 + i * .045, .055, -.4 + i * .13, 1.6)
    W(7.75, .9, .12, .7, lo=600, hi=5200, move=(-.7, .7)); W(9.75, .8, .20, .5, lo=300, hi=2600)
    # 3: the app rises, ten tools fly out and home, the dive
    W(10.5, .9, .30, .4, lo=180, hi=2400, peak=.5); both(boom(80, 44, .7, .15), 10.62, .30, 0, .3)
    for i in range(10): both(pop(n(P[i]) - 12, .2), 11.1 + i * .15, .24, -.7 if i % 2 == 0 else .7, .55); both(swipe(True, .2, 20 + i), 11.06 + i * .15, .045, -.6 if i % 2 == 0 else .6, .2); both(pop(n(P[9 - i]) - 12, .09), 12.98 + i * .034, .10, 0, .3)
    W(12.9, .5, .16, .3, lo=700, hi=4200, down=True); both(clack(120), 13.05, .42, 0, .5); both(boom(90, 46, .6, .1), 13.05, .34, 0, .3); both(ping(n('D6'), 1.4), 13.08, .10, 0, 1.2); both(riser(1.12, 293.7, 1174.7, 4), 13.3, .40, 0, .4); W(14.4, 1.1, .34, .5, lo=160, hi=2600, peak=.86)
    # 4: Australia, the run, the lead
    both(boom(100, 38, 2.0, .2), 14.42, .62, 0, .5)
    for t in (14.4, 15.6, 16.8): both(ping(n('F#4'), 2.6, .5), t, .085, 0, 2.0)
    for i, (t, x) in enumerate(((15.0, .5), (15.3, .3), (15.45, .1), (15.6, .6), (15.75, .4), (16.05, -.5), (16.2, .1), (16.35, .4))): both(ping(n(P[i]), 1.6, .8), t, .1, x, 1.2)
    W(16.75, .8, .28, .35, lo=180, hi=2200, peak=.5); both(boom(80, 46, .5, .1), 16.9, .22, 0, .3)
    for i in range(14): put(dry, tick(2100 + i * 45, .025, 1, i), 16.96 + (i / 14) ** 1.25 * .56, .085, .15 * (-1) ** i); put(dry, tick(2500 + i * 45, .025, 1, 40 + i), 17.41 + (i / 14) ** 1.25 * .56, .085, .15 * (-1) ** i)
    both(ping(n('A5'), 1.6), 18.0, .20, -.1, 1.0); both(ping(n('D6'), 1.8), 18.075, .20, .1, 1.0); W(18.35, .7, .16, .3, lo=260, hi=2000)
    for i in range(3): both(tick(1700 + 240 * i, .05, 1.8, 60 + i), 18.45 + i * .13, .16, 0, .3); both(pop(n(P[1 + 2 * i]) - 12, .1), 18.45 + i * .13, .11, 0, .4)
    W(19.18, .7, .30, .4, lo=200, hi=3000, peak=.6); both(boom(86, 44, .7, .12), 19.26, .28, 0, .3)
    for i in range(18): put(dry, tick(1900 + i * 60, .022, 1, 80 + i), 19.52 + (i / 18) ** 1.8 * .85, .07, -.3)
    for i in range(6): both(swipe(True, .2, 90 + i), 20.06 + i * .15, .07, -.4 + i * .16, .2); both(pop(n(P[2 + i]) - 12, .11), 20.1 + i * .15, .15, -.4 + i * .16, .5)
    W(21.62, .7, .32, .4, lo=220, hi=4200, peak=.78)
    # 5: who to call, what to say
    for i in range(4): both(tick(1500 + i * 170, .05, 2, 110 + i), 22.0 + i * .15, .15, -.2, .3)
    both(swipe(True, .3, 120), 22.76, .09, 0, .2); both(pop(n('F#5') - 12, .2), 22.95, .26, .5, .5)
    for r in (23.4, 23.55, 23.7):
        for j, p in enumerate(('A5', 'D6')): both(pop(n(p), .09, 1), r + j * .06, .10, .5, .7)
    W(23.95, .8, .28, .35, lo=240, hi=2800, move=(.8, -.8))
    k = np.random.default_rng(5); tt = 24.42
    while tt < 25.46: put(dry, clack(200 + 60 * k.random()), tt, .12 + .05 * k.random(), -.15 + .3 * k.random()); tt += .055 + .03 * k.random()
    both(swipe(True, .34, 130), 25.42, .11, 0, .3); both(ping(n('B5'), 1.3), 25.5, .10, 0, 1.0); W(26.2, .6, .16, .4, lo=300, hi=2000, down=True)
    # 6: night again, one key, the voice, the card
    W(26.5, 1.1, .30, .9, lo=90, hi=900, peak=.45, width=.8); both(boom(62, 40, 1.8, 0), 26.42, .40, 0, .8); both(pop(n('B4') - 12, .16), 27.02, .20, 0, .5)
    both(clack(140), 27.585, .72, 0, .55); both(clack(230, True), 27.70, .42, 0, .4); both(ping(n('B5'), 1.7), 27.62, .13, 0, 1.4); W(27.95, .55, .16, .4, lo=500, hi=3000); both(pop(n('F#5') - 12, .14), 27.98, .13, 0, .4)
    says = []; t = 27.98
    for m in (7, 6, 6): says += [t + i * .1 for i in range(m)]; t += m * .1 + .13
    mel = ['B4', 'D5', 'E5', 'D5', 'F#5', 'E5', 'D5', 'B4', 'D5', 'E5', 'F#5', 'A5', 'F#5', 'E5', 'F#5', 'A5', 'B5', 'A5', 'F#5']
    for i, s in enumerate(says): both(pop(n(mel[i]) - 12, .11, 2, .5), s, .115, -.25 + .5 * (i % 3) / 2, .7)
    both(click(), 30.05, .38, .3, .3); W(30.32, .7, .22, .4, lo=260, hi=2600, move=(-.6, .8))
    for i, s in enumerate((30.66, 31.11, 31.56)): both(swipe(True, .3, 140 + i), s - .27, .10, 0, .3); both(ping(n(('F#5', 'A5', 'D6')[i]), 1.7), s, .17, .4, 1.1); both(pop(n(('F#5', 'A5', 'D6')[i]) - 12, .1), s, .10, .4, .3)
    both(ping(n('D6'), 1.0, .5), 31.86, .07, -.4, 1.0); both(ping(n('F#6'), 1.0, .5), 32.0, .07, -.4, 1.0); both(click(), 32.385, .5, .4, .3); both(clack(180), 32.385, .30, .4, .3); W(32.86, .6, .26, .4, lo=300, hi=3400, move=(.7, 0)); both(pop(n('D5') - 12, .16), 32.9, .20, 0, .4)
    for i, p in enumerate(('A5', 'D6', 'F#6')): both(ping(n(p), 2.2), 33.0 + i * .075, .20, -.1 + i * .1, 1.3)
    both(suck(.62, 6), 32.98, .22, 0, .3); W(33.62, .7, .34, .4, lo=200, hi=4200, peak=.72)
    # 7: every deal checked
    both(boom(110, 38, 1.8, .35), 33.6, .75, 0, .3); both(bp(sample('drum_cymbal_soft'), 900), 33.6, .17, 0, .8)
    for i in range(10): both(pop(n(P[[0, 2, 1, 3, 2, 4, 3, 5, 4, 6][i]]) - 12, .11), 34.05 + i * .15, .25, -.35, .45); both(tick(2300, .03, 1.4, 150 + i), 34.05 + i * .15, .13, -.35, .2)
    W(35.55, .5, .22, .35, lo=400, hi=3600); both(ping(n('B5'), 1.4), 35.42, .14, 0, 1.0); W(35.98, .7, .24, .35, lo=220, hi=2600); both(boom(84, 46, .6, .1), 36.05, .24, 0, .3); both(pop(n('D5') - 12, .12), 36.22, .15, -.4, .4)
    for i in range(12): put(dry, tick(2000 + i * 60, .022, 1, 170 + i), 36.34 + (i / 12) ** 1.6 * .62, .06, -.2)
    W(37.12, .6, .22, .35, lo=260, hi=2400); both(boom(76, 48, .5, .05), 37.2, .22, 0, .3); both(click(), 37.765, .5, -.2, .3); both(clack(180), 37.765, .28, -.2, .3); W(38.3, .8, .36, .35, lo=240, hi=3600, move=(.9, -.9))
    # 8: the meeting, the minutes
    W(39.1, .7, .24, .35, lo=220, hi=2400); both(boom(80, 46, .5, .08), 39.2, .22, 0, .3); k = np.random.default_rng(8); tt = 39.26
    while tt < 40.06: put(dry, clack(200 + 60 * k.random()), tt, .17 + .06 * k.random(), -.1 + .25 * k.random()); tt += .05 + .028 * k.random()
    both(click(), 40.125, .42, .3, .3); both(ping(n('A5'), 1.5), 40.2, .16, 0, 1.0); both(pop(n('D5') - 12, .13), 40.2, .16, 0, .4); W(40.86, .8, .30, .35, lo=240, hi=3200)
    for i in range(4): both(pop(n(P[1 + i]) - 12, .13), 41.1 + i * .3, .24, -.5, .5); both(tick(2500, .04, 1.6, 190 + i), 41.1 + i * .3, .12, -.5, .2)
    W(42.02, .5, .15, .3, lo=400, hi=2400); both(click(), 42.45, .55, 0, .35); both(clack(150), 42.45, .46, 0, .35)
    for i in range(4): both(pop(n(P[2 + 2 * i]) - 12, .14), 42.52 + i * .04, .20, -.7 + i * .46, .6)
    W(43.18, .62, .34, .35, lo=240, hi=4200, peak=.7)
    # 9: four tools, one a bar line
    for i, t in enumerate((43.2, 44.4, 45.6, 46.8)):
        both(boom(82, 46, .55, .1), t + .03, .26, .2, .25); both(pop(n(P[1 + i]) - 12, .15), t, .20, -.6, .5)
        if i: W(t, .6, .24, .35, lo=240, hi=2900)
    for i in range(12): put(dry, tick(1900 + i * 60, .022, 1, 210 + i), 43.45 + (i / 12) ** 1.6 * .62, .055, .2)
    for i in range(10): both(pop(n(P[i]) - 12, .1), 44.54 + i * .06, .18, -.2 + i * .07, .4)
    for i in range(5): both(tick(2200 + 120 * i, .04, 1.6, 230 + i), 45.8 + i * .13, .14, .3, .25); both(pop(n(P[i + 1]) - 12, .1), 45.8 + i * .13, .11, .3, .4)
    both(noise(.8, lambda v: 500 * 5 ** v, .5, lambda v: np.sin(np.pi * v) ** 1.5 * .8, None, 240), 46.98, .10, .3, .3)
    # 10: folds into the phone, the tools in orbit, the build
    W(47.82, .7, .34, .35, lo=260, hi=3600, down=True, peak=.62); both(clack(110), 47.99, .46, 0, .5); both(boom(90, 44, .8, .15), 48.0, .42, 0, .35)
    for i in range(6): both(pop(n(P[i + 1]) - 12, .15), 48.1 + i * .075, .19, -.8 + i * .32, .6)
    both(riser(2.4, 293.7, 2349.3, 8), 48.0, .50, 0, .45); both(suck(.5, 11), 49.9, .38, 0, .3)
    # 11: the last hit
    both(boom(120, 34, 3.2, .45), 50.4, 1.0, 0, .45); both(sample('misc_cineboom'), 50.4, .42, 0, .4); both(bp(sample('drum_cymbal_hard'), 700), 50.4, .22, 0, 1.0)
    for i, p in enumerate(('A4', 'D5', 'E5', 'F#5', 'A5', 'D6')): both(ping(n(p), 2.6, .8), 50.55 + i * .3, .07, (-.6, .6, .6, .4, -.4, -.6)[i], 1.8)
    W(51.05, 1.0, .10, .8, lo=600, hi=5000); W(52.4, 1.2, .08, .9, lo=400, hi=2600); W(53.9, 1.0, .05, .9, lo=400, hi=2200)
    return dry, hall
