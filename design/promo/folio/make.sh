#!/bin/bash
# make.sh: from these files to PORTFOLIO.mp4 (about an hour on 4 cores).
# Every step skips what is already drawn, so run it again to go on where it stopped. The first film's files are only read.
set -e; cd "$(dirname "$0")"; export NODE_PATH=$(npm root -g) PYTHON=${PYTHON:-python3}
[ -d ../lib/node_modules ] || npm install --prefix ../lib --no-audit --no-fund
./unpack.sh
[ -f ../main.f32 ] || (cd .. && $PYTHON height.py)
[ -f comp/assets/far2.f32 ] || $PYTHON field.py
$PYTHON -m http.server 8090 --bind 127.0.0.1 --directory comp > /dev/null 2>&1 & trap "kill $!" EXIT; sleep 1
./queue.sh                                                          # the landscape
if [ ! -f speed.txt ]; then for w in 0 1 2 3; do node speed.js $w 4 & P="$P $!"; done; wait $P; sort -n test/speed[0-3].txt > speed.txt; fi   # how fast things move, for the movement blur
./final.sh 0 2664 4                                                 # the pictures
(cd audio && $PYTHON mix.py mix.wav); ./encode.sh PORTFOLIO.mp4
