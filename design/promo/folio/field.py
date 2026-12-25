"""The ground: soft hills, wide enough not to repeat in view, with the app's own opening hill at the start. python field.py [seed]"""
import numpy as np, os, sys; from scipy import ndimage as ndi; from PIL import Image
S=os.path.dirname(os.path.abspath(__file__))+'/'; seed=int(sys.argv[1]) if len(sys.argv)>1 else 5; main=np.fromfile(S+'../main.f32','<f4').reshape(2048,2048)
small,W,n=1024,16384.,4096
def noise(scale,s): g=ndi.gaussian_filter(np.random.default_rng(s).standard_normal((small,small)).astype(np.float32),scale,mode='wrap'); return g/g.std()
low=3.7+2.6*noise(24,seed)+1.35*noise(12,seed+6)+.38*noise(6,seed+18); low=np.clip(low,-1.2,9.4); low=ndi.gaussian_filter(low,1.2,mode='wrap'); low=ndi.spline_filter(low,order=3,mode='grid-wrap')
at=lambda X,Y: ndi.map_coordinates(low,[(Y/W+.5)*small-.5,(X/W+.5)*small-.5],order=3,mode='grid-wrap',prefilter=False).astype(np.float32)
yy,xx=np.mgrid[0:n,0:n].astype(np.float32); c=W/n; far=at((xx+.5)*c-W/2,(yy+.5)*c-W/2); yy,xx=np.mgrid[0:2048,0:2048].astype(np.float32); X=xx+.5-1024; Y=yy+.5-1024
d=np.hypot(np.maximum(np.abs(X)-600,0),np.maximum(np.abs(Y)-330,0)); k=np.clip((d-145)/232,0,1); k=k*k*(3-2*k); near=main*(1-k)+at(X,Y)*k
near.astype('<f4').tofile(S+'comp/assets/near2.f32'); far.astype('<f4').tofile(S+'comp/assets/far2.f32'); print('heights',far.min().round(2),far.max().round(2),far.mean().round(2))
