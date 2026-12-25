#!/bin/bash
# make.sh: from these files to PORTFOLIO-V2.mp4 (about half an hour on 4 cores).
# Every step skips what is already drawn, so run it again to go on where it stopped. The other two films' files are only read.
set -e; cd "$(dirname "$0")"; export NODE_PATH=$(npm root -g) PYTHON=${PYTHON:-python3}
[ -d ../lib/node_modules ] || npm install --prefix ../lib --no-audit --no-fund
./unpack.sh
[ -f comp/v2/site.f32 ] || $PYTHON field.py                          # the hills
$PYTHON -m http.server 8091 --bind 127.0.0.1 --directory comp > /dev/null 2>&1 & trap "kill $!" EXIT; sleep 1
[ -f comp/v2/tex/home/00246.png ] || node pages.js                   # the app's screens, as pictures
node --experimental-default-type=module list.mjs > list.txt          # how carefully each picture is drawn
mkdir -p frames/site; for w in 0 1 2 3; do node draw.js $w 4 & P="$P $!"; done; wait $P      # the office
./final.sh                                                          # the words over it
(cd audio && $PYTHON mix.py mix.wav); ./encode.sh PORTFOLIO-V2.mp4
