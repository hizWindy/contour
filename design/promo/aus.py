# Australia as stacked paper: two steps of sea shelf, the coast, then layers inland.
import json, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
import os; P=os.path.dirname(os.path.abspath(__file__)) + '/'; n=2048; ss=2
im=Image.new('L',(n*ss,n*ss),0); d=ImageDraw.Draw(im)
for p in json.load(open(P+'aus-poly.json')):
    if len(p)>8: d.polygon([(x*ss,y*ss) for x,y in p],fill=255)
soft=np.asarray(im.resize((n,n),Image.BOX),np.float32)/255.; soft=ndi.gaussian_filter(soft,3.0); m=soft>.5
sd=ndi.distance_transform_edt(m)-ndi.distance_transform_edt(~m); sd=ndi.gaussian_filter(sd.astype(np.float32),1.2)
smooth=ndi.gaussian_filter(sd,9)                          # inland and out at sea the lines run rounder than the coast
k=np.clip((np.abs(sd)-6)/34,0,1); s=sd*(1-k)+smooth*k
rng=np.random.default_rng(11); small=256
def noise(sig,seed):
    g=ndi.gaussian_filter(np.random.default_rng(seed).standard_normal((small,small)).astype(np.float32),sig,mode='wrap'); return ndi.zoom(g/g.std(),n/small,order=3)
yy,xx=np.mgrid[0:n,0:n].astype(np.float32)
east=np.exp(-((ndi.gaussian_filter(sd,30)-95)/70)**2)*np.clip((xx-1120)/330,0,1)          # the Great Dividing Range
cap=2.5+1.25*noise(11,3)+.5*noise(6,8)+2.6*east; cap=np.clip(cap,.7,6.6); cap=ndi.gaussian_filter(cap,6)
h=np.where(s>0,3+np.minimum(s/31.,cap),3+s/31.); h=np.maximum(h,-1.5).astype(np.float32)
gy,gx=np.gradient(h); print('steepest',np.hypot(gx,gy).max(),'top',h.max())
os.makedirs(P+'comp/assets/aus',exist_ok=True)
h.astype('<f4').tofile(P+'comp/assets/aus/near.f32'); np.full((64,64),-1.5,'<f4').tofile(P+'comp/assets/aus/far.f32')
v=np.clip(np.floor(h),0,10)/10*255; 
