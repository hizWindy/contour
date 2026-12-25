#!/bin/bash
# final.sh [from] [to] [workers]: the finished pictures, words and all; run again to go on where it stopped
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"; W=${3:-4}
for w in $(seq 0 $((W-1))); do node final.js $w $W ${1:-0} ${2:-1440} & done; wait; echo "PICTURES DONE: $(ls frames/final/*.png | wc -l)"
