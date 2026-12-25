# The order in which the landscape is drawn: (samples, width, from, to, step). Pictures already there are skipped.
H = {'home': (4.8, .52), 'lead': (7.2, .45), 'research': (12.0, .45), 'company': (14.4, .45), 'assistant': (16.8, .45), 'deals': (21.6, .45), 'meeting': (25.2, .45), 'calendar': (28.8, .36), 'finance': (30.0, .29), 'ops': (31.2, .29), 'reporting': (32.4, .29)}
f = lambda t: round(t * 60); jobs = [(3, 1920, 0, f(4.8 - .46) - 1, 1)]; last = f(4.8 - .46)
for at, h in H.values():
    a, b = f(at - h * .88), f(at + h * .88)
    if a > last: jobs.append((2, 1600, last, a - 1, 1))
    jobs.append((4, 1280, max(a, last), b, 1)); last = b + 1
jobs += [(2, 1600, last, f(33.45) - 1, 1), (4, 1600, f(33.45), f(35.45), 1), (3, 1920, f(35.45) + 1, f(38.3), 2), (3, 1920, f(38.3), f(38.95), 1)]
if __name__ == '__main__':
    n = lambda j: len(range(j[2], j[3] + 1, j[4])); cost = {(3, 1920): 3.0, (2, 1600): .7, (4, 1280): 1.45, (4, 1600): 2.4}
    import sys
    if len(sys.argv) > 1: print(sum(n(j) for j in jobs), 'pictures,', round(sum(n(j) * (1.25 if j[2] > 2100 else cost[j[:2]]) for j in jobs) / 60), 'minutes')
    else: print('\n'.join(f'{s} {w} {a}:{b}:{k}' for s, w, a, b, k in jobs))
