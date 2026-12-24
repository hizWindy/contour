#!/bin/bash
# make.sh: from these files to PROMO.mp4 (about 2 hours on 4 cores, most of it the 3D landscapes).
# Every step skips what is already drawn, so run it again to go on where it stopped.
set -e; cd "$(dirname "$0")"; export NODE_PATH=$(npm root -g); PY=${PYTHON:-python3}
[ -d lib/node_modules ] || npm install --prefix lib --no-audit --no-fund
[ -d comp/snap ] || tar xf snap.tar.xz -C comp
[ -f comp/assets/far.f32 ] || { $PY height.py; $PY blend.py; }
[ -f comp/assets/aus/far.f32 ] || { node aus.mjs; $PY aus.py; }
mkdir -p frames; ln -sfn ../frames comp/frames
$PY -m http.server 8090 --bind 127.0.0.1 --directory comp > /dev/null 2>&1 & trap "kill $!" EXIT; sleep 1
./land.sh; ./final.sh 0 3456 4; (cd audio && $PY mix.py mix.wav); ./encode.sh PROMO.mp4
