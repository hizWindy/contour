"""The score of the third film: D major, 100 beats a minute, ten bars of 2.4 s. Each floor of the building adds a layer of the band, and the bass climbs with it (E, F#, G, A) until the roof lands on D. Every part is written here; nothing is taken from another track."""
from dsp import *
BAR = 2.4; S16 = .15
def at(bar, step=0.0): s = int(step) % 2 if step == int(step) else 0; return (bar - 1) * BAR + step * S16 + (.007 if s else 0)   # a touch of swing
CH = {  # bass root, pad voicing, the notes the plucks may use (low to high)
 'Bm9': ('B1', 'B2 F#3 C#4 D4 F#4 A4', 'D4 F#4 B4 C#5 F#5 A5'), 'Gmaj9': ('G1', 'G2 D3 B3 D4 F#4 A4', 'D4 G4 B4 F#5 A5 B5'), 'Asus': ('A1', 'A2 E3 B3 D4 E4 A4', 'E4 A4 B4 D5 E5 A5'), 'D': ('D2', 'D3 A3 D4 F#4 A4 E5', 'D4 F#4 A4 E5 F#5 A5'),
 'A': ('A1', 'A2 E3 B3 C#4 E4 A4', 'E4 A4 C#5 E5 A5 B5'), 'D/F#': ('F#1', 'F#2 D3 A3 D4 E4 A4', 'D4 F#4 A4 E5 F#5 A5'), 'Em9': ('E1', 'E2 B2 G3 D4 F#4 B4', 'E4 G4 B4 D5 F#5 G5'), 'A/C#': ('C#2', 'C#3 A3 B3 E4 A4 C#5', 'E4 A4 C#5 E5 A5 B5')}
SONG = {1: 'Gmaj9', 2: 'Bm9', 3: 'Em9', 4: 'D/F#', 5: 'Gmaj9', 5.5: 'Asus', 6: 'D', 7: 'Bm9', 8: 'Gmaj9', 8.5: 'Asus', 9: 'D', 10: 'Gmaj9', 10.5: 'D'}      # a .5 is a chord on the half bar
def chord(b, s=0): return SONG[b + .5] if s >= 8 and b + .5 in SONG else SONG[b]
def size(b): return BAR / 2 if b % 1 or b + .5 in SONG else BAR
A, B = range(3, 6), range(6, 8)                                  # three floors go up; the roof is on
R = np.random.default_rng(11)
def curve(points):                                              # straight lines through (time, value)
    t = np.arange(N) / SR; return np.interp(t, [p[0] for p in points], [p[1] for p in points])
KICK, CLAP, HAT, OPEN, SHK, PERC = [], [], [], [], [], []
def pattern():
    KICK.extend((2, s, v) for s, v in ((0, .85), (8, .5), (11, .36))); PERC.extend((2, s, v) for s, v in ((3, .34), (6, .3), (11, .36), (14, .34)))                       # the app stands up
    for b in A:                                                 # one layer more on each floor; the last bar stops when the roof starts to fall
        end = 11 if b == 5 else 16; KICK.extend((b, s, v) for s, v in (((0, 1), (7, .72), (10, .9)) if b < 5 else ((0, 1), (4, .9), (8, .95), (10, .85)))); SHK.extend((b, s, (.9, .4, .65, .45)[s % 4] * (.7 if b == 3 else 1)) for s in range(end) if b > 3 or s % 2 == 0); PERC.extend((b, s, v) for s, v in ((3, .8), (6, .5), (11, .8), (14, .6)) if s < end)
        if b > 3: CLAP.extend((b, s, 1) for s in (4, 12) if s < end); HAT.extend((b, s, .9 if s % 4 == 2 else .42) for s in range(end) if s % 2 == 0 and (b > 4 or s % 4 == 2))
    for b in (3, 4): CLAP.extend((b, s, v) for s, v in ((14, .4), (15, .6)))                                                       # a small push into the next floor
    for b in B:
        KICK.extend((b, s, v) for s, v in ((0, 1), (4, .92), (8, .97), (12, .92), (14, .55 if b % 2 else 0)) if v); CLAP.extend((b, s, 1) for s in (4, 12)); HAT.extend((b, s, .55 if s % 4 else .35) for s in range(16) if s % 4 != 2); OPEN.extend((b, s, 1) for s in (2, 6, 10, 14)); SHK.extend((b, s, (.9, .45, .7, .5)[s % 4]) for s in range(16)); PERC.extend((b, s, v) for s, v in ((3, .8), (6, .55), (11, .8), (15, .5)))
    KICK.extend((8, s, v) for s, v in ((0, .85), (4, .6), (8, .8), (10, .82), (12, .86))); CLAP.extend((8, s, .32 + .045 * s) for s in (4, 6, 8, 9, 10, 11, 12, 12.5, 13, 13.5)); SHK.extend((8, s, .34 + .035 * s) for s in range(14)); HAT.extend((8, s, .32) for s in (2, 6, 10))            # the climb
pattern()
def tail(x, d=.05): m = min(len(x), int(d * SR)); x = x.copy(); f = np.linspace(1, 0, m) ** 1.5; x[-m:] = (x[-m:].T * f).T; return x       # let a sample end softly
def kick():
    o = buf(); t = np.arange(int(.42 * SR)) / SR; body = np.sin(2 * np.pi * np.cumsum(47 + 105 * np.exp(-t / .017) + 30 * np.exp(-t / .06)) / SR) * np.exp(-t / .105); body = np.tanh(1.6 * body) / 1.25; body[:40] *= np.linspace(0, 1, 40); top = bp(sample('bd_haus'), 900, 7000)[:, 0] * .22; k = body.copy(); k[:len(top)] += top[:len(k)]
    k = tail(k, .1)
    for b, s, v in KICK: put(o, k, at(b, s), v)
    return o
def pump(depth, hold=.03, back=.24):                             # everything soft breathes with the kick
    g = np.ones(N); t = np.arange(int((hold + back) * 1.6 * SR)) / SR; e = np.where(t < hold, 1, np.exp(-(t - hold) / (back * .42)))
    for b, s, v in KICK: i = int(at(b, s) * SR); m = min(len(e), N - i); g[i:i + m] = np.minimum(g[i:i + m], 1 - depth * min(1, v) * e[:m])
    k = int(.004 * SR); return np.convolve(g, np.ones(k) / k, 'same')[:, None]
def clap():
    o = buf(); m = int(.24 * SR); t = np.arange(m) / SR; c = np.zeros((m, 2))
    for ch in (0, 1):
        x = bp(R.standard_normal(m), 850, 7200) * (np.exp(-t / .055) * .7); burst = sum(np.clip((t - d) / .0011, 0, 1) * np.exp(-np.maximum(t - d, 0) / .0042) for d in (0, .009 + ch * .001, .019)); c[:, ch] = x * np.clip(t / .02, .0, 1) + bp(R.standard_normal(m), 1000, 5600) * burst * .62
    c /= np.abs(c).max(); sn = sample('perc_snap')[:m] * .75; c[:len(sn)] += sn; c = bp(c, 320)
    for b, s, v in CLAP: put(o, c * (.92 + .16 * R.random()), at(b, s) if s == int(s) else (b - 1) * BAR + s * S16, v * v if v < 1 else 1)
    return o
def hats():
    o = buf(); cl = bp(sample('drum_cymbal_closed'), 5200) ; op = bp(sample('drum_cymbal_open'), 4800); op = op[:int(.30 * SR)] * np.exp(-np.arange(int(.30 * SR)) / SR / .085)[:, None]
    for b, s, v in HAT: put(o, cl[:int(.09 * SR)] * np.exp(-np.arange(int(.09 * SR)) / SR / .028)[:, None], at(b, s) + R.normal(0, .0015), v * (.85 + .3 * R.random()), .22)
    for b, s, v in OPEN: put(o, op, at(b, s), .75 * v, .15)
    return o
def shaker():
    o = buf(); m = int(.085 * SR); t = np.arange(m) / SR
    for b, s, v in SHK: put(o, bp(R.standard_normal(m), 4200, 11500, 1) * np.clip(t / .018, 0, 1) ** 1.6 * np.exp(-np.maximum(t - .018, 0) / .016), at(b, s) - .012 + R.normal(0, .002), v * (.85 + .3 * R.random()), -.28)
    return o
def perc():
    o = buf(); w = [bp(sample('elec_wood', 1.0), 300, 6000), bp(sample('tabla_te_ne', 1.12), 200, 6500), bp(sample('tabla_tun1', .9), 120, 5000)]
    for i, (b, s, v) in enumerate(PERC): put(o, tail(w[(int(s) // 3) % 3][:int(.4 * SR)], .12), at(b, s), v * (.8 + .3 * R.random()), (-.45, .4, .1)[(int(s) // 3) % 3])
    for b, notes in ((5, ((11, 'hi'), (12, 'hi'), (13, 'mid'), (14, 'lo'))),):
        for s, k in notes: put(o, bp(sample(f'drum_tom_{k}_soft'), 60, 4500), at(b, s), 1.0, {'hi': .3, 'mid': 0, 'lo': -.3}[k])
    return o
def bass():
    o = buf()
    def note(p, t0, d, v=1.0, soft=False):
        m = int((d + .09) * SR); f = midi(p); t = np.arange(m) / SR; g = np.clip(t / (.03 if soft else .006), 0, 1) * np.clip((d + .09 - t) / .09, 0, 1); x = np.sin(2 * np.pi * f * t) + .28 * np.sin(4 * np.pi * f * t) * np.exp(-t / .35); s = lp(saw(f, m, 0), 130 + (180 if soft else 620) * np.exp(-t / .13), 1.1)[:, 0]; put(o, np.tanh((x * .85 + s * .55) * 1.25) * g, t0, v)
    for b, c in SONG.items():
        r = n(CH[c][0]); r = r + 12 if r < 28 else r
        if b == 1: note(r, at(b), 2.3, .40, True)
        elif b == 2: [note(r, at(b, s), d * S16, v, True) for s, d, v in ((0, 5.4, .66), (6, 1.7, .5), (8, 5.4, .62), (14, 1.7, .5))]
        elif b in A or b == 5.5:
            for s, d, k, v in ((0, 2.6, 0, 1), (3, 2.2, 0, .8), (7, 2, 0, .85), (10, 2.8, 0, .95), (14, 1.6, 12, .6)) if b < 5 else ((0, 2.6, 0, 1), (3, 2.2, 0, .8), (6, 1.6, 0, .85)) if b == 5 else ((0, 1.7, 0, .95), (2, 1.0, 0, .9)): note(r + k, at(b, s), d * S16, v)
        elif b in B:
            for s, d, k, v in ((0, 1.7, 0, .95), (2, 1.6, 0, .8), (6, 1.6, 0, .85), (8, 1.5, 0, .9), (10, 1.7, 12, .62), (13, 2.4, 7, .72)): note(r + k, at(b, s), d * S16, v)
        elif b == 8: note(r, at(b), 1.16, .82, True)
        elif b == 8.5: [note(r + 12 * (s % 4 == 2), at(b, s), .24, .72 + s * .03) for s in range(0, 7, 2)]
        elif b == 9: note(n('D1') + 12, at(b), 2.38, .85, True)
        elif b == 10: note(n('G1'), at(b), 1.18, .5, True)
        elif b == 10.5: note(n('D2'), at(b), 1.3, .5, True)
    return bp(o, 28)
def pad():
    o = buf(); last = None
    for b, c in SONG.items():
        L = size(b) + 1.3; m = int(L * SR); t = np.arange(m) / SR; g = np.clip(t / .5, 0, 1) ** 1.4 * np.clip((L - t) / 1.3, 0, 1) ** 1.3 if b not in (2, 6, 9) else np.clip(t / .035, 0, 1) * np.clip((L - t) / 1.3, 0, 1) ** 1.3
        for i, p in enumerate(CH[c][1].split()):
            f = midi(n(p)); x = np.zeros((m, 2))
            for ch in (0, 1): x[:, ch] = sum(saw(f * 2 ** (d / 1200), m) for d in ((-11, 3, 9) if ch else (-8, -2, 12))) / 3
            put(o, x * g[:, None], (b - 1) * BAR - (.0 if b in (1, 2, 6, 9) else .22), (1, .8, .7, .62, .55, .42)[i], (0, -.2, .3, -.4, .5, -.1)[i])
    lfo = 1 + .22 * np.sin(2 * np.pi * np.arange(N) / SR / 7.3); return lp(bp(o, 110), curve([(0, 300), (1.2, 560), (2.3, 1300), (2.4, 1500), (4.7, 1500), (4.8, 1700), (9.5, 2200), (11.2, 2700), (11.9, 3600), (12, 3400), (16.1, 2600), (16.9, 900), (18.2, 2300), (19.1, 5200), (19.2, 4200), (21.6, 1800), (24, 700)]) * lfo, .75)
def arp(which):
    ev = []; hi = which == 'hi'; RISE = 8
    for b in ([4, 5] if hi else [2, 3, 4, 5]) + list(B) + [RISE]:
        if hi: pat = ((2, 3, 62), (5, 5, 70), (8, 4, 58), (11, 5, 72), (14, 3, 60)) if b < 6 else ((1, 4, 50), (2, 5, 66), (5, 4, 64), (7, 3, 54), (8, 5, 66), (11, 4, 70), (13, 5, 58), (14, 3, 60))
        else: pat = ((0, 0, 92), (3, 2, 82), (6, 1, 78), (10, 3, 88), (13, 2, 76)) if b < 6 else ((0, 1, 92), (3, 3, 84), (6, 2, 80), (9, 1, 74), (10, 3, 88), (12, 2, 76), (15, 4, 70))
        if b == 2: pat = [(s, i, v - 22) for s, i, v in pat]
        if b == 5: pat = [p for p in pat if p[0] < 12]
        if b == RISE: pat = [(s, s % 6, 46 + s * 5) for s in range(14)] if hi else [(s, (s // 2) % 5, 70 + s * 2) for s in range(0, 14, 2)]
        ev += [(at(b, s), .32, n(CH[chord(b, s)][2].split()[i]), v + R.integers(-5, 6)) for s, i, v in pat]
    if hi: k = [n(x) for x in CH['Gmaj9'][2].split()]; ev += [(at(1, s), .4, k[i], 40 + 1.9 * s) for s, i in ((1, 1), (3, 3), (5, 2), (7, 4), (8, 1), (9, 3), (10, 5), (11, 2), (12, 4), (13, 3), (14, 5))]      # the plan draws itself
    return ev
def plucksynth(ev, bright=1.0):                                 # a soft wooden pluck: two sines, one pushing the other
    o = buf()
    for t0, _, p, v in ev: f = midi(p); m = int(.7 * SR); t = np.arange(m) / SR; x = np.sin(2 * np.pi * f * t + (1.5 * bright * v / 90) * np.exp(-t / .028) * np.sin(2 * np.pi * f * 3.0 * t)) * np.exp(-t / .17) + .16 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t / .07); x[:40] *= np.linspace(0, 1, 40); put(o, tail(x, .15), t0, (v / 100) ** 1.5, .35 * np.sin(p * 1.7))
    return o
LEAD = {6: ((0, 5.6, 'F#5'), (6, 1.8, 'E5'), (8, 3.6, 'D5'), (12, 3.6, 'A5')), 7: ((0, 5.6, 'B5'), (6, 1.8, 'A5'), (8, 3.6, 'F#5'), (12, 3.6, 'D5')), 8: ((0, 3.6, 'B4'), (4, 3.6, 'D5'), (8, 3.6, 'E5'), (12, 2.4, 'A5'))}
def lead(): return [(at(b, s), d * S16, n(p), 84 - (8 if s % 8 else 0)) for b, x in LEAD.items() for s, d, p in x]
def warm():                                                     # the tune's second voice: a round, slow tone
    o = buf()
    for b, x in LEAD.items():
        for s, d, p in x: f = midi(n(p)); m = int((d * S16 + .25) * SR); t = np.arange(m) / SR; vib = 1 + .0035 * np.sin(2 * np.pi * 5 * t) * np.clip(t / .5, 0, 1); y = sum(a * np.sin(k * 2 * np.pi * np.cumsum(f * vib) / SR) for k, a in ((1, 1), (2, .3), (3, .12))) * np.clip(t / .05, 0, 1) * np.clip((d * S16 + .25 - t) / .25, 0, 1); put(o, y, at(b, s), .9, -.12)
    return o
def piano():
    ev = [(.02, 2.2, 'G2', 44), (.05, 2.2, 'D3', 38)] + [(2.4 + i * .012, 2.2, p, 66 - i * 4) for i, p in enumerate(('B1', 'B2', 'F#3', 'D4', 'A4'))] + [(at(2, s), .8, p, v) for s, p, v in ((4, 'F#5', 46), (8, 'E5', 44), (12, 'D5', 46))]
    ev += [(t + i * .006, 2.0, p, v - i * 4) for t, v, c in ((4.8, 74, 'E2 B2 G3 D4 F#4'), (7.2, 78, 'F#2 D3 A3 D4 E4'), (9.6, 82, 'G2 D3 B3 D4 A4')) for i, p in enumerate(c.split())]
    ev += [(12.0 + i * .006, 2.3, p, 94 - i * 4) for i, p in enumerate(('D1', 'D2', 'D3', 'A3', 'F#4', 'A4', 'E5'))] + [(16.8 + i * .012, 1.15, p, 70 - i * 3) for i, p in enumerate(('G2', 'D3', 'B3', 'F#4'))]
    ev += [(19.2 + i * .008, 3.0, p, 104 - i * 5) for i, p in enumerate(('D1', 'D2', 'A2', 'F#3', 'A3', 'D4', 'E4', 'A4', 'F#5'))] + [(21.6 + i * .014, 1.2, p, 60 - i * 3) for i, p in enumerate(('G2', 'D3', 'B3', 'F#4'))] + [(22.8 + i * .02, 1.4, p, 58 - i * 3) for i, p in enumerate(('D2', 'A2', 'F#3', 'D4', 'E4'))]
    ev += [(t, d, p, v) for t, d, p, v in ((21.0, .55, 'A4', 54), (21.3, .55, 'D5', 58), (21.6, .85, 'F#5', 66), (22.2, .55, 'E5', 60), (22.5, .55, 'D5', 56), (22.8, 1.3, 'F#5', 60), (23.1, 1.0, 'A5', 50))]
    return [(t, d, n(p), v) for t, d, p, v in ev]
def strings(): return [(at(b) - (.12 if b not in (6, 9) else 0), size(b) + .1 if b != 10.5 else 1.4, n(p), v - (0, 24, 12)[(b == 4) + 2 * (b in (5, 5.5))]) for b in (4, 5, 5.5, 6, 7, 8, 8.5, 9, 10, 10.5) for p, v in zip(CH[SONG[b]][1].split()[2:], (70, 66, 62, 58) if b < 8 else (78, 74, 70, 66) if b < 10 else (74, 70, 64, 60))]
def choir(): return [(t, d, n(p), v) for t, d, v, ps in ((10.75, 1.1, 54, 'A4 D5 E5'), (16.7, 1.4, 64, 'G4 B4 D5'), (17.9, 1.15, 74, 'A4 D5 E5'), (19.2, 2.5, 80, 'D4 A4 F#5'), (21.6, 1.3, 58, 'D4 B4 F#5'), (22.8, 1.3, 54, 'D4 A4 F#5')) for p in ps.split()]
