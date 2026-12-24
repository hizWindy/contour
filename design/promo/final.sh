#!/bin/bash
# final.sh <from> <to> [workers]: draw the finished pictures; run again to go on where it stopped
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"; W=${3:-3}
for w in $(seq 0 $((W-1))); do nice -n 5 node render.js final final $w $W $1 $2 & done; wait; echo "FINAL PART DONE $1 $2"
