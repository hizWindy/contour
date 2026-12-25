#!/bin/bash
# final.sh <from> <to> [workers]: draw the finished pictures; run again to go on where it stopped
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"; W=${3:-4}
for w in $(seq 0 $((W-1))); do nice -n 5 node render.js final $w $W $1 $2 & done; wait; echo "PICTURES DONE $1 $2: $(ls frames/final/*.png | wc -l)"
