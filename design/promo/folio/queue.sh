#!/bin/bash
# queue.sh: draws the landscape on 4 cores, in chunks of 40 pictures. Pictures already there are skipped, so run it again to go on where it stopped.
cd "$(dirname "$0")"; export NODE_PATH=$(npm root -g); PY=${PYTHON:-python3}
$PY jobs.py | awk '{split($3,r,":"); for(a=r[1];a<=r[2];a+=40*r[3]){b=a+39*r[3]; if(b>r[2])b=r[2]; print $1,$2,"png",a":"b":"r[3]}}' | xargs -P 4 -L 1 node land.js frames/land | grep -v "drew 0" ; echo "LANDSCAPE DONE $(ls frames/land/*.png | wc -l) pictures"
