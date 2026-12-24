# contact.py <folder> <from s> <to s> <step s> <out> [columns] [width]: a sheet of small stills with their times
import sys, os; from PIL import Image, ImageDraw, ImageFont
d,a,b,st,out=sys.argv[1],float(sys.argv[2]),float(sys.argv[3]),float(sys.argv[4]),sys.argv[5]; C=int(sys.argv[6]) if len(sys.argv)>6 else 5; W=int(sys.argv[7]) if len(sys.argv)>7 else 384; H=W*9//16; S=os.path.dirname(os.path.abspath(__file__)) + '/'
ts=[]; t=a
while t<b-1e-6: ts.append(t); t+=st
R=-(-len(ts)//C); im=Image.new('RGB',(C*(W+4),R*(H+4)),(255,0,120)); dr=ImageDraw.Draw(im); fo=ImageFont.load_default(15)
for i,t in enumerate(ts):
    f=round(t*60); p=next((S+f'frames/{d}/{f:04d}.{e}' for e in ('png','jpg') if os.path.exists(S+f'frames/{d}/{f:04d}.{e}')),None); x,y=(i%C)*(W+4),(i//C)*(H+4)
    if p: im.paste(Image.open(p).convert('RGB').resize((W,H),Image.LANCZOS),(x,y))
    dr.rectangle((x,y,x+50,y+17),fill=(0,0,0)); dr.text((x+3,y),f'{t:.2f}',fill=(255,255,0),font=fo)
im.save(out); print(im.size,len(ts))
