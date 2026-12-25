#!/bin/bash
# encode.sh <out.mp4> [crf]: join the finished pictures and the sound
cd "$(dirname "$0")"; OUT=${1:-PORTFOLIO.mp4}; CRF=${2:-17}
ffmpeg -v error -stats -y -framerate 60 -start_number 0 -i frames/final/%04d.png -i audio/mix.wav \
  -vf "noise=alls=2:allf=t,scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=lanczos+accurate_rnd,format=yuv420p" \
  -c:v libx264 -preset slow -crf $CRF -maxrate 16M -bufsize 32M -profile:v high -level:v 4.2 -g 120 -bf 3 -x264-params "aq-mode=3:aq-strength=0.9:deblock=-1,-1" \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 256k -ar 48000 -movflags +faststart \
  -metadata title="Contour HQ" -shortest "$OUT"
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate,pix_fmt,color_space,nb_frames -of default=nw=1 "$OUT"
