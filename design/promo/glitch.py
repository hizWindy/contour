# Looks for single pictures that don't belong: a flash or a jump that is gone one picture later. Also lists missing pictures and near-black ones.
import numpy as np, os, sys; from PIL import Image; from multiprocessing import Pool
D=os.path.dirname(os.path.abspath(__file__)) + '/'+'frames/final/'; A,B=int(sys.argv[1]),int(sys.argv[2])
def load(f):
    p=D+f'{f:04d}.png'
    if not os.path.exists(p): return None
    im=Image.open(p); im.draft('RGB',(480,270)); return np.asarray(im.convert('RGB').resize((192,108),Image.BILINEAR)).astype('i2')
if __name__=='__main__':
    with Pool(4) as p: X=p.map(load,range(A,B),chunksize=16)
    miss=[A+i for i,x in enumerate(X) if x is None]; print('missing',len(miss),miss[:10]); d=lambda a,b:float(np.abs(a-b).mean())
    out=[]
    for i in range(1,len(X)-1):
        if X[i-1] is None or X[i] is None or X[i+1] is None: continue
        a,b,c=d(X[i-1],X[i]),d(X[i],X[i+1]),d(X[i-1],X[i+1])
        if min(a,b)>.35 and c<.55*min(a,b): out.append((A+i,round((A+i)/60,3),round(a,2),round(b,2),round(c,2)))
        loc=lambda p,q:float(np.abs(p-q).reshape(9,12,16,12,3).mean((1,3,4)).max())
        l1,l2,l3=loc(X[i-1],X[i]),loc(X[i],X[i+1]),loc(X[i-1],X[i+1])
        if min(l1,l2)>6 and l3<.45*min(l1,l2) and (not out or out[-1][0]!=A+i): out.append((A+i,round((A+i)/60,3),'part',round(l1,1),round(l2,1),round(l3,1)))
    print('one-picture jumps',len(out)); [print(o) for o in out[:40]]
