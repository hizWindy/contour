"""The site: a flat plateau for the office, terraces rising behind it and falling away in front."""
import os, numpy as np; from scipy import ndimage as ndi
S=os.path.dirname(os.path.abspath(__file__))+'/'; small,W,n=1024,16384.,4096
def noise(scale,s): g=ndi.gaussian_filter(np.random.default_rng(s).standard_normal((small,small)).astype(np.float32),scale,mode='wrap'); return g/g.std()
yy,xx=np.mgrid[0:small,0:small].astype(np.float32); c=W/small; X=(xx+.5)*c-W/2; Z=(yy+.5)*c-W/2; r=np.hypot(X,(Z+540)*1.06); st=lambda a,b,x: (lambda k: k*k*(3-2*k))(np.clip((x-a)/(b-a),0,1))
out=4.3+2.7*noise(26,5)+1.3*noise(13,11)+.3*noise(7,23)+2.4*st(600,3600,-(Z+540))-1.9*st(300,2600,Z); out=np.clip(out,-1.2,9.4)
k=st(1300,2250,r+170*noise(20,31)); low=3.5*(1-k)+out*k; low=ndi.gaussian_filter(low,1.1,mode='wrap'); low=ndi.spline_filter(low,order=3,mode='grid-wrap')
yy,xx=np.mgrid[0:n,0:n].astype(np.float32); s=small/n; far=ndi.map_coordinates(low,[(yy+.5)*s-.5,(xx+.5)*s-.5],order=3,mode='grid-wrap',prefilter=False).astype('<f4'); far.tofile(S+'comp/v2/site.f32'); print('heights',far.min().round(2),far.max().round(2),'middle',far[2048-135,2048].round(3))
