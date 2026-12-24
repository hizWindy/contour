# Prints how loud a sound file is, and how its energy is spread from low to high. The mixer uses it for its report.
import sys, numpy as np, soundfile as sf, pyloudnorm as pl
B=[(20,60),(60,120),(120,250),(250,500),(500,1000),(1000,2000),(2000,4000),(4000,8000),(8000,16000)]
def show(f,a=None,b=None):
    x,r=sf.read(f,always_2d=True)
    if a is not None: x=x[int(a*r):int(b*r)]
    m=pl.Meter(r); L=m.integrated_loudness(x); F=np.abs(np.fft.rfft(x.mean(1)*np.hanning(len(x))))**2; q=np.fft.rfftfreq(len(x),1/r); tot=F[(q>20)&(q<16000)].sum(); e=[10*np.log10(F[(q>=lo)&(q<hi)].sum()/tot+1e-12) for lo,hi in B]; s=(x[:,0]-x[:,1])/2; mid=(x[:,0]+x[:,1])/2
    print(f.split('/')[-1][:12].ljust(12), f'{len(x)/r:5.1f}s LUFS {L:6.1f} peak {20*np.log10(np.abs(x).max()+1e-9):5.1f} side/mid {10*np.log10((s**2).mean()/((mid**2).mean()+1e-12)+1e-12):6.1f} |', ' '.join(f'{v:6.1f}' for v in e))
if __name__=='__main__':
    print(' '*58,' '.join(f'{lo:>6}' for lo,_ in B))
    for a in sys.argv[1:]: show(a)
