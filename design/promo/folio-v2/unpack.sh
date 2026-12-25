#!/bin/bash
# unpack.sh: puts the web page the film is drawn from together in comp/: the second film's page (the shared parts and the saved app pages), then this film's own (page/)
set -e; cd "$(dirname "$0")"; mkdir -p comp frames test
if [ ! -d comp/snap ]; then ../folio/unpack.sh; cp -r ../folio/comp/. comp/; rm -rf comp/frames; ln -sfn ../frames comp/frames2; fi
cp -r page/. comp/
