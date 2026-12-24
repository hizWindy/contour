# The hills around the main hill: smooth noise, joined to it at a distance. Reads main.f32 (height.py), writes the two height maps the landscape uses.
import numpy as np, sys
from scipy import ndimage as ndi
from PIL import Image
import os; S=os.path.dirname(os.path.abspath(__file__)) + '/'
seed=int(sys.argv[1]) if len(sys.argv)>1 else 5   # the film uses seed 5 and height 4.4
main=np.fromfile(S+'main.f32','<f4').reshape(2048,2048)
small=512; W=8192.; n=2048; cell=W/n
def noise(scale,s):
    g=ndi.gaussian_filter(np.random.default_rng(s).standard_normal((small,small)).astype(np.float32),scale,mode='wrap'); return g/g.std()
low=float(sys.argv[2] if len(sys.argv)>2 else 4.4)+2.7*noise(24,seed)+1.35*noise(12,seed+6)+.38*noise(6,seed+18); low=np.clip(low,-1.2,9.6)
low=ndi.gaussian_filter(low,1.2,mode='wrap'); low=ndi.spline_filter(low,order=3,mode='grid-wrap')
def at(X,Y): return ndi.map_coordinates(low,[(Y/W+.5)*small-.5,(X/W+.5)*small-.5],order=3,mode='grid-wrap',prefilter=False).astype(np.float32)
yy,xx=np.mgrid[0:n,0:n].astype(np.float32); far=at((xx+.5)*cell-W/2,(yy+.5)*cell-W/2)
X=(xx+.5)-1024; Y=(yy+.5)-1024; d=np.hypot(np.maximum(np.abs(X)-600,0),np.maximum(np.abs(Y)-330,0)); k=np.clip((d-145)/232,0,1); k=k*k*(3-2*k)
near=main*(1-k)+at(X,Y)*k
near.astype('<f4').tofile(S+'comp/assets/near.f32'); far.astype('<f4').tofile(S+'comp/assets/far.f32')
print('far',far.min(),far.max())
