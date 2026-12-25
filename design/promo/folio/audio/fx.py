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
    fly = lambda t, g=.32, **k: W(t, k.pop('dur', .85), g, .38, lo=k.pop('lo', 230), hi=k.pop('hi', 3300), move=(.8, -.8), **k)      # the camera flies right, so the screens pass to the left
    def press(t, p=0, deep=170, g=.38): both(click(), t, g, p, .3); both(clack(deep), t, g * .6, p, .3)
    def rise(t, g=.2, dur=.6, note=None, p=0): W(t + .2, dur, g, .35, lo=230, hi=2700); (both(pop(n(note) - 12, .15), t + .06, .16, p, .45) if note else None)      # a part lifts off its screen
    def mark(t, i, p=0): both(swipe(True, .2, 90 + i), t, .065, p, .2); both(pop(n(P[2 + i % 7]) - 12, .11), t + .04, .15, p, .5)           # the highlighter
    def roll(t, dur, m, g=.08, p=0, f=1900, e=1.35, s=0):
        for i in range(m): put(dry, tick(f + i * 55, .024, 1, s + i), t + (i / m) ** e * dur, g, p + .12 * (-1) ** i)
    # 0 to 4.8: night, four signals, the pull
    both(boom(64, 38, 1.6, 0), .02, .30, 0, .7)
    for t, p, x, g in ((.6, 'B4', .45, .11), (1.2, 'F#5', -.45, .11), (1.8, 'A5', 0, .10), (2.4, 'D6', .4, .10)): both(ping(n(p), 3.2), t, g, x, 1.5); both(boom(70, 40, 1.0, 0), t, .22 if t == 1.8 else .12, 0, .5); both(pop(n(p) - 12), t + .27, .07, x, .6)
    W(2.28, .9, .11, .7, lo=300, hi=1800); both(riser(2.55, 146.8, 1174.7), 2.22, .36, 0, .45); both(suck(.85), 3.92, .36, 0, .4); W(4.4, .5, .09, .5, lo=400, hi=2200)
    # 4.8: daylight, the app rises, ten tools light up, the phone
    both(boom(110, 36, 2.4, .4), 4.8, .85, 0, .35); both(sample('misc_cineboom'), 4.8, .28, 0, .3); both(bp(sample('drum_cymbal_soft'), 900), 4.8, .20, 0, .9); W(4.92, 1.0, .26, .5, lo=180, hi=2800, peak=.5)
    rise(5.34, .16, .6, 'D5', -.4)
    for i in range(10): both(pop(n(P[i]) - 12, .15), 5.56 + i * .072, .24, -.55, .5); both(tick(2300 + 90 * i, .035, 1.5, i), 5.56 + i * .072, .11, -.55, .2)
    both(ping(n('A6') - 12, 1.8), 6.24, .10, -.4, 1.3); W(6.12, .7, .20, .35, lo=260, hi=3000, move=(.1, .9)); both(pop(n('F#5') - 12, .18), 6.22, .22, .6, .45); both(boom(80, 46, .5, .08), 6.24, .16, .3, .3)
    # 7.2: the Lead Finder counts, opens a lead, and shows its sources
    fly(7.2); rise(7.5, .14); roll(7.84, .52, 12, .14, -.1, 1900, 1.25, 20); roll(8.2, .52, 12, .14, .1, 2300, 1.25, 40)
    for i, (t, p) in enumerate(((8.62, 'A5'), (8.73, 'D6'), (8.84, 'F#6'))): both(ping(n(p), 1.7), t, .17, -.2 + .2 * i, 1.0); both(pop(n(p) - 12, .11), t, .12, -.2 + .2 * i, .4)
    press(9.24, 0); rise(9.38, .24, .7, 'F#5'); roll(9.62, .78, 16, .07, -.35, 1900, 1.8, 60)
    for i in range(6): mark(10.32 + i * .15, i, -.4 + i * .16)
    # 12.0: Research, one page; three cards come forward
    fly(12.0); [both(tick(1500 + i * 170, .05, 2, 110 + i), 12.14 + i * .08, .12, -.1, .3) for i in range(5)]; W(12.86, .6, .20, .35, lo=230, hi=2700)
    for i in range(3): both(pop(n(('D5', 'F#5', 'A5')[i]) - 12, .15), 12.68 + i * .08, .20, (0, -.5, .5)[i], .5)
    both(ping(n('B5'), 1.4), 12.94, .13, -.3, 1.0); [mark(13.0 + i * .18, 1 + 2 * i, (-.2, .1, .4)[i]) for i in range(3)]
    # 14.4: Companies; one press, and the call is prepared
    fly(14.4); press(14.98, .1); both(swipe(True, .34, 130), 15.04, .10, .5, .3); rise(15.36, .20, .65, 'E5', .4); [both(tick(1500 + i * 60, .035, 1.8, 140 + i), 15.54 + i * .065, .09, .4, .25) for i in range(8)]; both(swipe(True, .32, 131), 15.98, .10, .3, .3); both(ping(n('B5'), 1.3), 16.06, .11, .3, 1.0)
    # 16.8: night again; the voice, the card, HubSpot
    fly(16.8, .30, lo=120, hi=1700, dur=1.0); both(boom(62, 40, 1.8, 0), 16.84, .40, 0, .8); press(17.34, .2, 150, .40); both(ping(n('B5'), 1.6), 17.36, .12, 0, 1.4); W(17.52, .5, .13, .4, lo=400, hi=2800)
    says = [17.63 + i * .075 for i in range(7)] + [18.25 + i * .075 for i in range(6)] + [18.79 + i * .075 for i in range(6)]; mel = ['B4', 'D5', 'E5', 'D5', 'F#5', 'E5', 'D5', 'B4', 'D5', 'E5', 'F#5', 'A5', 'F#5', 'E5', 'F#5', 'A5', 'B5', 'A5', 'F#5']
    for i, s in enumerate(says): both(pop(n(mel[i]) - 12, .10, 2, .5), s, .15, -.25 + .5 * (i % 3) / 2, .7)
    both(click(), 19.34, .38, .2, .3); W(19.6, .65, .20, .4, lo=260, hi=2600, move=(-.5, .7))
    for i, s in enumerate((19.86, 20.13, 20.40)): both(swipe(True, .26, 140 + i), s - .23, .10, 0, .3); both(ping(n(('F#5', 'A5', 'D6')[i]), 1.6), s, .16, .4, 1.1); both(pop(n(('F#5', 'A5', 'D6')[i]) - 12, .1), s, .10, .4, .3)
    press(20.7, .4, 180, .50); W(20.9, .45, .20, .35, lo=300, hi=3200, move=(.6, 0)); both(pop(n('D5') - 12, .16), 20.98, .20, 0, .4)
    for i, p in enumerate(('A5', 'D6', 'F#6')): both(ping(n(p), 2.0), 21.06 + i * .07, .19, -.1 + i * .1, 1.3)
    both(suck(.52, 6), 21.04, .22, 0, .3)
    # 21.6: every deal checked, one opened, its next step
    both(boom(110, 38, 1.8, .35), 21.6, .75, 0, .3); both(bp(sample('drum_cymbal_soft'), 900), 21.6, .17, 0, .8); fly(21.6, .34, hi=4200)
    for i in range(14): both(pop(n(P[[0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6, 8][i]]) - 12, .10), 21.98 + i * .0916, .22, -.35, .45); both(tick(2300, .03, 1.4, 150 + i), 21.98 + i * .0916, .12, -.35, .2)
    rise(22.98, .24, .7, 'D5'); both(ping(n('B5'), 1.4), 23.26, .13, -.3, 1.0); rise(23.82, .20, .55, 'F#5'); press(24.44, -.2)
    # 25.2: said in the meeting, sent as minutes
    fly(25.2, .34); rise(25.6, .20, .6, 'D5'); k = np.random.default_rng(8); tt = 25.76
    while tt < 26.38: put(dry, clack(200 + 60 * k.random()), tt, .17 + .06 * k.random(), -.1 + .25 * k.random()); tt += .05 + .028 * k.random()
    press(26.44, .4, 190, .40); both(ping(n('A5'), 1.5), 26.52, .16, 0, 1.0); mark(26.52, 2, -.2); W(26.86, .8, .27, .35, lo=240, hi=3200)
    for i in range(4): both(pop(n(P[1 + i]) - 12, .13), 27.2 + i * .17, .24, -.5, .5); both(tick(2500, .04, 1.6, 190 + i), 27.2 + i * .17, .13, -.5, .2)
    press(28.1, 0, 150, .55)
    for i in range(4): both(pop(n(P[2 + 2 * i]) - 12, .14), 28.17 + i * .035, .21, -.7 + i * .46, .6)
    # 28.8: four tools, one every half bar
    for i, t in enumerate((28.8, 30.0, 31.2, 32.4)): fly(t, .26, dur=.62); both(boom(82, 46, .55, .1), t + .03, .26, .2, .25); both(pop(n(P[1 + i]) - 12, .15), t + .06, .20, 0, .5)
    for i in range(10): both(pop(n(P[i]) - 12, .1), 29.0 + i * .0455, .18, -.4 + i * .08, .4)
    for i in range(5): both(tick(2200 + 120 * i, .04, 1.6, 230 + i), 30.2 + i * .09, .15, 0, .25); both(pop(n(P[i + 1]) - 12, .1), 30.2 + i * .09, .13, 0, .4)
    for i in range(7): both(tick(1700 + 90 * i, .04, 1.8, 240 + i), 31.4 + i * .05, .16, -.2, .25)
    both(noise(.7, lambda v: 500 * 5 ** v, .5, lambda v: np.sin(np.pi * v) ** 1.5 * .8, None, 240), 31.4, .10, -.2, .3); roll(32.6, .5, 13, .16, -.1, 1900, 1.6, 260); both(ping(n('A5'), 1.6), 33.12, .13, 0, 1.0)
    # 33.6: straight up; the route shows, then its names
    both(boom(92, 38, 2.2, .15), 33.62, .62, 0, .5); W(34.1, 1.9, .40, .6, lo=130, hi=2900, peak=.40, move=(-.5, .5)); W(35.0, 1.5, .14, .9, lo=700, hi=4200, peak=.5, move=(.6, -.6))
    for i, p in enumerate(('D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7')): both(ping(n(p) - 12, 1.8, .9), 35.14 + i * .07, .085, -.8 + i * .16, 1.4); both(pop(n(p) - 24, .1), 35.14 + i * .07, .08, -.8 + i * .16, .4)
    both(riser(2.9, 293.7, 2349.3, 8), 35.5, .50, 0, .45); both(suck(.55, 11), 37.84, .38, 0, .3)
    # 38.4: the route becomes the mark
    both(boom(120, 34, 3.2, .45), 38.4, 1.0, 0, .45); both(sample('misc_cineboom'), 38.4, .42, 0, .4); both(bp(sample('drum_cymbal_hard'), 700), 38.4, .22, 0, 1.0); W(39.0, 1.1, .12, .8, lo=600, hi=5000)
    for i, p in enumerate(('A4', 'D5', 'E5', 'F#5', 'A5', 'D6')): both(ping(n(p), 2.6, .8), 38.84 + i * .13, .07, -.6 + i * .24, 1.8)
    W(40.5, 1.1, .07, .9, lo=400, hi=2600)
    return dry, hall
