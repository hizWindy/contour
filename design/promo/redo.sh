#!/bin/bash
# redo.sh "<from> <to>" ...: draw these moments again (pictures from <from> up to, not including, <to>), then join the film again
cd "$(dirname "$0")"
for r in "$@"; do read -r a b <<< "$r"; for f in $(seq "$a" $((b - 1))); do rm -f "frames/final/$(printf %04d "$f").png"; done; done
exec ./make.sh
