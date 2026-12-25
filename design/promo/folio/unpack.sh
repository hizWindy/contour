#!/bin/bash
# unpack.sh: puts the web page the film is drawn from together in comp/: the first film's shared parts, this film's own (page/), and the saved app pages
set -e; cd "$(dirname "$0")"; mkdir -p comp frames test
if [ ! -d comp/snap ]; then cp -r ../comp/. comp/; rm -rf comp/frames comp/snap; tar xf ../snap.tar.xz -C comp; tar xf pages.tar.xz -C comp; ln -sfn ../frames comp/frames; fi
cp -r page/. comp/
