#!/bin/bash
# land.sh: draw the 3D landscapes to pictures (about 1 hour 30 minutes on 4 cores). Run again to go on where it stopped.
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
for s in 12 6 3; do nice -n 12 node prerender.js frames/land 0 876 4 1920 cam.js $s || exit 1; done
nice -n 12 node prerender.js frames/aus 840 1062 4 1920 aus.js 6 || exit 1
nice -n 12 node prerender.js frames/land 0 876 4 1920 cam.js 1 || exit 1
nice -n 12 node prerender.js frames/aus 840 1062 4 1920 aus.js 1 || exit 1
nice -n 12 node prerender.js frames/ausfar 1062 1302 2 960 aus.js 2 || exit 1
nice -n 12 node prerender.js frames/end 3024 3456 4 1920 end.js 12 || exit 1
nice -n 12 node prerender.js frames/end 3024 3102 4 1920 end.js 1 || exit 1
nice -n 12 node prerender.js frames/end 3102 3456 4 1920 end.js 2 || exit 1
echo "LANDSCAPES DONE"
