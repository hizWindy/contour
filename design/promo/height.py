# The landscape: the app's own 10-layer opening hill in the middle, rolling hills around it.
import re, numpy as np, json, sys
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
import os; S=os.path.dirname(os.path.abspath(__file__)) + '/'
src=open(S+'../../engine/frontend/src/pwa/splash/laptop.ts').read()   # the hill is the app's own opening screen
paths=re.findall(r"'(M[^']+)'",src)
def pts(d,n=14):
    out=[]; 
    for cmd,args in re.findall(r'([MCLHVZ])([^MCLHVZ]*)',d):
        a=[float(x) for x in re.findall(r'-?\d*\.?\d+',args)]
        if cmd=='M': cur=(a[0],a[1]); out.append(cur)
        elif cmd=='L':
            for i in range(0,len(a),2): cur=(a[i],a[i+1]); out.append(cur)
        elif cmd=='H':
            for x in a: cur=(x,cur[1]); out.append(cur)
        elif cmd=='V':
            for y in a: cur=(cur[0],y); out.append(cur)
        elif cmd=='C':
            for i in range(0,len(a),6):
                p0=np.array(cur); p1=np.array(a[i:i+2]); p2=np.array(a[i+2:i+4]); p3=np.array(a[i+4:i+6])
                for t in np.linspace(0,1,n+1)[1:]:
                    out.append(tuple((1-t)**3*p0+3*(1-t)**2*t*p1+3*(1-t)*t*t*p2+t**3*p3))
                cur=(a[i+4],a[i+5])
    return out
L=[pts(p) for p in paths]
for i,l in enumerate(L): x=[p[0] for p in l]; y=[p[1] for p in l]; print(i,len(l),round(min(x)),round(max(x)),round(min(y)),round(max(y)))
def hill(size,cell):
    # size: units covered (square, centred on the splash's middle 720,450); cell: units per texel
    n=int(size/cell); ss=2; sds=[]
    for l in L:
        im=Image.new('L',(n*ss,n*ss),0)
        q=[((x-720+size/2)/cell*ss,(y-450+size/2)/cell*ss) for x,y in l]
        ImageDraw.Draw(im).polygon(q,fill=1); m=np.asarray(im,bool)
        sd=ndi.distance_transform_edt(m)-ndi.distance_transform_edt(~m)
        sd=ndi.zoom(sd,1/ss,order=1) if ss>1 else sd
        sds.append(sd.astype(np.float32)*cell/ss)
    h=np.zeros((n,n),np.float32); N=len(sds)
    out=sds[0]; h=np.where(out<0, 1+out/160.0, h)          # outside the foot: falls away
    for i in range(N):
        inside=sds[i]>=0
        if i<N-1:
            a=sds[i]; b=-sds[i+1]; f=a/np.maximum(a+b,1e-3); lev=(i+1)+np.clip(f,0,.9999)
            h=np.where(inside&(sds[i+1]<0),lev,h)
        else: h=np.where(inside,(i+1)+np.clip(sds[i]/170.0,0,.95),h)
    return h
def noise(n,scale,seed):
    r=np.random.default_rng(seed); g=r.standard_normal((n,n)).astype(np.float32)
    g=ndi.gaussian_filter(g,scale,mode='wrap'); return g/g.std()
near=hill(2048,1.0)
print('near',near.shape,near.min(),near.max())
W=8192; n=2048; cell=W/n
main=hill(W,cell)
small=512
def big(scale,seed): return ndi.zoom(noise(small,scale,seed),n/small,order=3)
hills=3.6+2.3*big(26,5)+1.2*big(13,11)+0.35*big(6,23)
yy,xx=np.mgrid[0:n,0:n]; X=(xx+.5)*cell-W/2; Y=(yy+.5)*cell-W/2; R=np.hypot(X/1.12,Y)
k=np.clip((R-640)/900,0,1); k=k*k*(3-2*k)           # the app's hill keeps its exact shape near the middle
far=main*(1-k)+np.clip(hills,-1,9.4)*k
far=np.where(R<640,main,far)
far=ndi.gaussian_filter(far,1.0)*(R>700)+far*(R<=700)
print('far',far.min(),far.max())
near.astype('<f4').tofile(S+'main.f32')   # blend.py adds the hills around it
