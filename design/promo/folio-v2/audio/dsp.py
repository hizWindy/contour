"""Sound helpers: filters, rooms, limiter, noise sweeps, and General MIDI instruments played by FluidSynth."""
import numpy as np, soundfile as sf, subprocess, tempfile, os
from numba import njit
from scipy.signal import fftconvolve, butter, sosfilt, resample_poly, stft, istft
SR = 48000; LEN = 24.0; N = int((LEN + 4) * SR); SAMPLES = '/usr/share/sonic-pi/samples/'; FONT = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
rng = np.random.default_rng(7)
def midi(n): return 440.0 * 2 ** ((n - 69) / 12)
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def n(s):                                                     # 'F#4' -> 66
    k = NOTE[s[0]]; i = 1
    while s[i] in '#b': k += 1 if s[i] == '#' else -1; i += 1
    return k + 12 * (int(s[i:]) + 1)
def buf(): return np.zeros((N, 2), np.float64)
def st(x): return np.stack([x, x], 1) if x.ndim == 1 else x
def pan(x, p):                                                # -1 left, 1 right, same loudness
    x = st(x); a = (p + 1) * np.pi / 4; return x * np.array([np.cos(a), np.sin(a)]) * 1.4142
def put(b, x, t, g=1.0, p=0.0):
    x = pan(x, p) if p else st(x); i = int(round(t * SR)); s = 0
    if i < 0: s, i = -i, 0
    e = min(len(b), i + len(x) - s)
    if e > i: b[i:e] += x[s:s + e - i] * g
def sample(name, rate=1.0):
    x, r = sf.read(SAMPLES + name + '.flac', always_2d=True); up, dn = int(round(SR / 100)), int(round(r * rate / 100)); y = resample_poly(x, up, dn, axis=0); return y / (np.abs(y).max() + 1e-9)
def bp(x, lo=None, hi=None, o=2):
    if lo: x = sosfilt(butter(o, lo, 'hp', fs=SR, output='sos'), x, axis=0)
    if hi: x = sosfilt(butter(o, hi, 'lp', fs=SR, output='sos'), x, axis=0)
    return x
def env(n_, a, d, s=0.0, r=0.0, curve=5.0):                     # attack, decay to s, release: seconds
    t = np.arange(n_) / SR; e = np.where(t < a, t / max(a, 1e-6), s + (1 - s) * np.exp(-(t - a) * curve / max(d, 1e-6)))
    if r > 0: L = n_ / SR; e *= np.clip((L - t) / r, 0, 1) ** 1.5
    return e
@njit(cache=True)
def _svf(x, fc, q, sr):
    y = np.empty_like(x)
    for c in range(x.shape[1]):
        a1 = a2 = b1 = b2 = 0.0
        for i in range(x.shape[0]):
            g = np.tan(np.pi * min(fc[i], sr * .45) / sr); k = 1.0 / q; h = 1.0 / (1.0 + g * (g + k)); v3 = x[i, c] - a2; v1 = h * a1 + g * h * v3; v2 = a2 + g * h * a1 + g * g * h * v3; a1 = 2 * v1 - a1; a2 = 2 * v2 - a2
            k2 = 1.42; h2 = 1.0 / (1.0 + g * (g + k2)); w3 = v2 - b2; w1 = h2 * b1 + g * h2 * w3; w2 = b2 + g * h2 * b1 + g * g * h2 * w3; b1 = 2 * w1 - b1; b2 = 2 * w2 - b2; y[i, c] = w2
    return y
def lp(x, fc, q=.8): x = st(x).astype(np.float64).copy(); f = np.full(len(x), float(fc)) if np.isscalar(fc) else np.asarray(fc, np.float64); return _svf(x, f, q, SR)
@njit(cache=True)
def _saw(f, n_, ph, sr):
    o = np.empty(n_); d = f / sr; p = ph
    for i in range(n_):
        v = 2 * p - 1
        if p < d: u = p / d; v -= u + u - u * u - 1
        elif p > 1 - d: u = (p - 1) / d; v -= u * u + u + u + 1
        o[i] = v; p += d
        if p >= 1: p -= 1
    return o
def saw(f, n_, ph=None): return _saw(f, n_, rng.random() if ph is None else ph, SR)
def room(sec, lo=180, hi=7000, pre=.012, seed=1):             # a made-up room: noise that dies away, darker as it goes
    m = int(sec * 1.25 * SR); t = np.arange(m) / SR; x = np.random.default_rng(seed).standard_normal((m, 2)); a = bp(x, lo, hi, 1) * np.exp(-6.9 * t / sec)[:, None]; b = bp(x, lo, hi * .35, 1) * np.exp(-6.9 * t / (sec * 1.15))[:, None]; k = np.exp(-t / (sec * .22))[:, None]; h = a * k + b * (1 - k); h[:int(.004 * SR)] *= np.linspace(0, 1, int(.004 * SR))[:, None]; h = np.vstack([np.zeros((int(pre * SR), 2)), h]); return h / np.sqrt((h ** 2).sum(0)).mean()
def wet(x, h): return np.stack([fftconvolve(x[:, c], h[:, c])[:len(x)] for c in (0, 1)], 1)
def delay(x, t, fb=.42, taps=6, lo=350, hi=4200):              # side to side echoes
    o = np.zeros_like(x); y = bp(x, lo, hi, 1); d = int(t * SR)
    for i in range(1, taps + 1):
        s = d * i
        if s >= len(x): break
        z = y[:-s] * fb ** (i - 1); m = z.mean(1); o[s:, i % 2] += m * 1.0; o[s:, 1 - i % 2] += m * .28
    return o
def noise(dur, f, width=.55, a=None, p=None, seed=None):        # noise whose colour moves: f, a and p are functions of 0..1
    r = np.random.default_rng(seed) if seed is not None else rng; m = int(dur * SR) + 2048; o = []
    for c in (0, 1):
        F, T, Z = stft(r.standard_normal(m), SR, nperseg=1024, noverlap=768); u = np.clip(T / dur, 0, 1); fc = np.array([f(v) for v in u]); lf = np.log2(np.maximum(F, 20))[:, None]; Z *= np.exp(-.5 * ((lf - np.log2(fc)[None]) / width) ** 2) * (np.maximum(F, 20)[:, None] / fc[None]) ** -.25; _, y = istft(Z, SR, nperseg=1024, noverlap=768); o.append(y[:int(dur * SR)])
    L = min(map(len, o)); x = np.stack([v[:L] for v in o], 1); x /= np.abs(x).max() + 1e-9; u = np.arange(L) / L
    if a: x *= np.array([a(v) for v in u[::64]]).repeat(64)[:L, None] if L % 64 == 0 else np.interp(u, u[::64], [a(v) for v in u[::64]])[:, None]
    if p: q = np.interp(u, u[::64], [p(v) for v in u[::64]]); w = (q + 1) * np.pi / 4; x = x * np.stack([np.cos(w), np.sin(w)], 1) * 1.4142
    return x
def play(prog, notes, chan=0, bank=0):                         # notes: (start, length, pitch, velocity), one General MIDI instrument
    import mido
    mf = mido.MidiFile(ticks_per_beat=960); tr = mido.MidiTrack(); mf.tracks.append(tr); tr.append(mido.MetaMessage('set_tempo', tempo=600000)); tr.append(mido.Message('program_change', program=prog, channel=chan)); ev = []
    for t, d, p, v in notes: ev += [(t, 1, p, v), (t + d, 0, p, 0)]
    ev.sort(key=lambda e: (e[0], e[1])); last = 0
    for t, on, p, v in ev: k = int(round(t / .6 * 960)); tr.append(mido.Message('note_on' if on else 'note_off', note=int(p), velocity=int(min(127, max(1, v))) if on else 0, time=k - last, channel=chan)); last = k
    d = tempfile.mkdtemp(); mf.save(d + '/a.mid'); subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.7', '-R', '0', '-C', '0', '-r', str(SR), '-F', d + '/a.wav', FONT, d + '/a.mid'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); x, _ = sf.read(d + '/a.wav', always_2d=True); o = buf(); m = min(len(x), N); o[:m] = x[:m]; return o
@njit(cache=True)
def _lim(pk, ceil, look, rel):
    g = np.ones(len(pk)); cur = 1.0
    for i in range(len(pk)):
        need = 1.0
        for j in range(i, min(len(pk), i + look), 4):
            if pk[j] > ceil: need = min(need, ceil / pk[j])
        cur = min(need, cur + (1 - cur) * rel) if need >= cur else cur + (need - cur) * .25
        g[i] = min(cur, need) if need < cur else cur
    return g
def limit(x, ceil=.84, look=.004, rel=.12):
    up = np.abs(resample_poly(x, 4, 1, axis=0)).reshape(len(x), 4, 2).max((1, 2)); w = 5; up = np.maximum.reduce([np.roll(up, i) for i in range(-w, w + 1)]); g = _lim(up, ceil, int(look * SR), 1 - np.exp(-1 / (rel * SR))); k = int(.0012 * SR); g = np.convolve(g, np.ones(k) / k, 'same'); return x * g[:, None]
def comp(x, thr=-18, ratio=2.2, att=.012, rel=.16, knee=6):      # gentle glue
    m = np.sqrt(np.convolve((x ** 2).mean(1), np.ones(480) / 480, 'same') + 1e-12); d = 20 * np.log10(m) - thr; o = np.where(d <= -knee / 2, 0, np.where(d >= knee / 2, d, (d + knee / 2) ** 2 / (2 * knee))); r = o * (1 / ratio - 1); return x * (10 ** (_smooth(r, 1 - np.exp(-1 / (att * SR)), 1 - np.exp(-1 / (rel * SR))) / 20))[:, None]
@njit(cache=True)
def _smooth(r, a, b):
    y = np.empty_like(r); c = 0.0
    for i in range(len(r)): c += (r[i] - c) * (a if r[i] < c else b); y[i] = c
    return y
