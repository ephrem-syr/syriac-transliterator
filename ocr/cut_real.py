"""Cut the real book-style pages into line images (work/real)."""
from PIL import Image
import numpy as np, os, subprocess
R='/Users/mark/Documents/Glaube/Syriac_liturgy/'
os.makedirs('work/real',exist_ok=True)
subprocess.run(['pdfimages','-all',R+'training_OCR/pdfs/madedono51_52.pdf','work/mad'],check=True)
def flat(p):
    g=Image.open(p).convert('RGBA'); w=Image.new('RGBA',g.size,'white'); w.alpha_composite(g); return w.convert('L')
def lines(im,pitch,y0,n,tag,up,dn):
    for k in range(n):
        c=y0+round(k*pitch); l=im.crop((0,max(0,c-up),im.width,min(im.height,c+dn)))
        a=np.array(l)<140; xs=np.where(a.any(0))[0]
        l=l.crop((max(0,xs[0]-6),0,min(l.width,xs[-1]+7),l.height)); l.save(f'work/real/{tag}_{k+1:02d}.png')
lines(flat('work/mad-000.jpg').crop((522,0,912,1520)),57.5,556,12,'mad51',33,24)
lines(flat('work/mad-001.jpg').crop((556,0,945,1520)),56.4,196,18,'mad52',33,24)
lines(flat(R+'Transliteration/Baba_Source_Files/OCR/Gospel.png'),88.6,72,8,'gospel',52,36)
