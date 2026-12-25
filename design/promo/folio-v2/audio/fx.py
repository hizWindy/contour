"""Every sound effect, at the moment its movement happens in the film (times in seconds, from scene.js and plan.js)."""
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
def pencil(dur, seed, up=True):                                      # a line drawn on paper
    r = np.random.default_rng(seed); x = noise(dur, lambda v: 2300 + (1500 * v if up else 1500 * (1 - v)), .42, lambda v: min(1, v / .12) * (1 - v) ** .7, None, seed); g = bp(np.abs(r.standard_normal(len(x))), None, 55, 1); return x * (g / (g.max() + 1e-9))[:, None] ** .7 * 1.3
def slam(f0=88, body=.5):                                            # a big flat thing that lands: low knock, wood, a breath of dust
    t = T(.7); x = boom(f0, 41, .7, .1); k = clack(118); x[:len(k)] += k * body; d = bp(rng.standard_normal(len(t)), 500, 2600, 1) * np.exp(-t / .07) * np.clip(t / .01, 0, 1) * .16; return x + d
S = (4.8, 7.2, 9.6)
WALLS = [(4.8, 0, -1, .06), (4.8, 0, 1, .24), (7.2, 1, -1, .30), (7.2, 1, 0, .15), (7.2, 1, 1, .45), (9.6, 2, -1, .30), (9.6, 2, 0, .15), (9.6, 2, 1, .45)]      # when, floor, place, delay
SIDES = [(4.8, 0, 0, .50), (4.8, 0, 1, .62), (7.2, 1, 0, .66), (7.2, 1, 1, .78), (9.6, 2, 0, .66), (9.6, 2, 1, .78)]; UP = .41      # upright this long after it starts
def make():
    dry, hall = buf(), buf()                                     # dry goes out as it is; hall is sent to the long room
    def both(x, t, g=1.0, p=0.0, w=.35): put(dry, x, t, g, p); put(hall, x, t, g * w, p)
    W = lambda c, dur=.8, g=.3, w=.3, **k: both(whoosh(dur, **k), c - dur * k.get('peak', .6), g, 0, w)          # its loudest point lands on c
    # 0 to 2.4: the plan draws itself
    both(boom(64, 38, 1.6, 0), .02, .34, 0, .7)
    for i, (t, d, p) in enumerate(((.02, .8, 0), (.16, .6, -.4), (.34, .55, .5), (.44, .4, -.5), (.52, .4, .2), (.62, .4, .6), (.78, .35, .1), (.92, .3, -.3), (1.02, .3, .5), (1.12, .3, -.5), (1.24, .25, .3), (1.36, .25, -.2), (1.5, .3, .4), (1.64, .3, -.4))): both(pencil(d, 300 + i, i % 2 == 0), t, .115 if i < 2 else .085, p, .45)
    for i in range(16): put(dry, tick(2100 + 70 * i, .026, 1.2, 20 + i), 1.05 + i * .042, .055, -.6 + .08 * i)
    for t, p, x in ((.02, 'F#4', 0), (.6, 'B4', .4), (1.2, 'F#5', -.4), (1.8, 'A5', .1)): both(ping(n(p), 3.0), t, .10, x, 1.5)
    both(riser(1.5, 146.8, 587.3), .92, .20, 0, .5); both(suck(.5), 1.9, .20, 0, .4); W(2.56, 1.0, .30, .45, lo=170, hi=2700, peak=.5)                                  # the dive
    # 2.4: the app stands up; a phone beside it
    both(boom(104, 37, 2.0, .3), 2.4, .66, 0, .35); both(sample('misc_cineboom'), 2.4, .16, 0, .3); both(bp(sample('drum_cymbal_soft'), 900), 2.4, .12, 0, .9); both(slam(92, .6), 2.4 + .55, .40, 0, .35)
    for i in range(9): both(pop(n(P[i]) - 12, .15), 2.74 + i * .085, .17, -.3 + .07 * i, .5); both(tick(2300 + 90 * i, .035, 1.5, i), 2.74 + i * .085, .08, -.3 + .07 * i, .2)
    both(ping(n('A5'), 1.8), 3.0, .12, 0, 1.3); W(3.2, .55, .16, .35, lo=280, hi=3000, move=(.2, .8)); both(pop(n('F#5') - 12, .18), 3.05, .22, .55, .45); both(clack(150), 3.46, .22, .55, .3)
    for i in range(6): both(pop(n(P[3 + i]) - 12, .12), 3.72 + i * .075, .10, .2 - .06 * i, .5)
    W(4.78, .8, .22, .4, lo=220, hi=2600, peak=.72)
    # 4.8, 7.2, 9.6: three floors. A slab, then each screen stands up and locks
    for f, s in enumerate(S):
        both(boom(108 - 4 * f, 37, 1.5, .3), s, .62 + .05 * f, 0, .3); both(bp(sample('drum_cymbal_soft'), 1200), s, .09 + .02 * f, 0, .8); W(s + .34, 1.0, .24 + .02 * f, .4, lo=190, hi=2900 + 300 * f, peak=.42, move=(.7, -.7) if f % 2 else (-.7, .7))
        if f: both(bp(noise(.5, lambda v: 700 - 380 * v, .5, lambda v: np.sin(np.pi * v ** .6) ** 1.4, None, 60 + f), 120, 2400), s - .12, .26, 0, .3)
    k = 0
    for s, f, b, d in sorted(WALLS, key=lambda w: w[0] + w[3]): both(swipe(True, .34, 70 + k), s + d + .04, .10, b * .5, .3); both(slam(84 + 5 * f, .8), s + d + UP, .30, b * .45, .3); both(pop(n(P[1 + f + (k % 3)]) - 12, .15), s + d + UP, .22, b * .5, .5); both(ping(n(P[2 + f + (k % 3)]), 1.5), s + d + UP + .02, .07, b * .5, 1.2); k += 1
    for s, f, b, d in SIDES: both(slam(80 + 5 * f, .8), s + d + UP, .20, .55 + .2 * b, .35); both(pop(n(P[3 + f + b]) - 12, .13), s + d + UP, .16, .6 + .2 * b, .5)
    # 11.2 to 12.0: the roof falls, and lands
    both(noise(.82, lambda v: 2600 * (.12 ** v), .75, lambda v: v ** 1.9, lambda v: .3 - .3 * v, 81), 11.18, .62, 0, .25); t = T(.80); u = t / .80; both(np.sin(2 * np.pi * np.cumsum(420 * (.22 ** u)) / SR) * u ** 2.2 * np.clip((.80 - t) / .02, 0, 1), 11.2, .16, 0, .3); both(suck(.6, 7), 11.34, .26, 0, .2)
    both(boom(122, 34, 3.0, .5), 12.0, 1.0, 0, .4); both(sample('misc_cineboom'), 12.0, .40, 0, .4); both(slam(100, 1.0), 12.0, .55, 0, .3); both(bp(sample('drum_cymbal_hard'), 700), 12.0, .19, 0, 1.0)
    W(12.5, 1.5, .24, .6, lo=240, hi=3800, peak=.34); W(13.1, 2.2, .10, .9, lo=700, hi=5200, peak=.45, move=(-.7, .7))                                                     # the light runs out over the hills
    for i, p in enumerate(('A4', 'D5', 'F#5', 'A5')): both(ping(n(p), 2.2, .8), 12.16 + i * .11, .09, -.5 + i * .33, 1.6)
    # 14.4: down to the corner; a light passes from screen to screen
    W(14.42, 1.1, .27, .4, lo=180, hi=3500, peak=.52, move=(-.8, .8)); both(boom(84, 42, .9, .1), 14.42, .30, 0, .35)
    for i, (t, x) in enumerate(((14.45, -.7), (14.58, -.35), (14.71, 0), (14.87, .4), (15.0, .75))): both(ping(n(P[2 + i]), 1.4), t + .05, .075, x, 1.0); both(pop(n(P[2 + i]) - 12, .13), t + .05, .13, x, .5); both(tick(2400 + 160 * i, .035, 1.5, 130 + i), t + .05, .08, x, .2)
    # 16.2 to 19.2: straight up, and the mark is drawn in light on the roof
    W(17.15, 2.7, .46, .6, lo=110, hi=3000, peak=.40, move=(.6, -.5)); W(18.2, 1.7, .14, .9, lo=700, hi=4400, peak=.5, move=(-.6, .6)); both(boom(80, 36, 1.6, .05), 16.8, .42, 0, .5)
    for i, p in enumerate(('D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7')): both(ping(n(p) - 12, 1.8, .9), 17.5 + i * .14, .10, -.7 + i * .14, 1.4); both(pop(n(p) - 24, .1), 17.5 + i * .14, .08, -.7 + i * .14, .4)
    both(pencil(.9, 401), 17.45, .20, -.2, .5); both(pencil(.9, 402, False), 18.0, .20, .2, .5); both(riser(3.0, 293.7, 2349.3, 8), 16.2, .52, 0, .45); both(suck(.55, 11), 18.64, .38, 0, .3)
    # 19.2: the mark is lit, and the name under it
    both(boom(120, 34, 3.2, .45), 19.2, 1.0, 0, .45); both(sample('misc_cineboom'), 19.2, .42, 0, .4); both(bp(sample('drum_cymbal_hard'), 700), 19.2, .22, 0, 1.0); W(19.8, 1.1, .12, .8, lo=600, hi=5000)
    for i, p in enumerate(('A4', 'D5', 'E5', 'F#5', 'A5', 'D6')): both(ping(n(p), 2.6, .8), 19.5 + i * .13, .07, -.6 + i * .24, 1.8)
    return dry, hall
