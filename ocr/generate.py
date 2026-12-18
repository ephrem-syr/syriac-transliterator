"""Render synthetic Serto line images: python generate.py N OUTDIR train|val|test"""
import sys,os,io,glob,random,subprocess,docx,re
import numpy as np
from PIL import Image,ImageFilter
from multiprocessing import Pool
from common import canon,consonants
import unicodedata as u
R='/Users/mark/Documents/Glaube/Syriac_liturgy/training_OCR/'
FD=os.path.expanduser('~/Library/Fonts/SyrCOM')
FONTS=[('Jerusalem',4),('JerusalemBold',4),('Batnan',2),('BatnanBold',2),('Mardin',2),('MardinBold',2),('Kharput',1),('Urhoy',1),('UrhoyBold',1)]
NOJOIN=set('ܐܕܗܘܙܨܪܬ')
L='../'
# file, has plural dots and flat silent-letter lines, weight
SOURCES=[('docx/syriac_Leviticus.docx',1,2),('Syriac_Acts.docx',0,1),('Syriac_John.docx',0,1),('docx/syriac_matthew.docx',0,1),
 (L+'syriac_missal/missal_in_syriac.docx',1,1.6),(L+'رتبة القداس السرياني الانطاكيGottesdienst München - Kopie.docx',1,.5),
 (L+'funeral/print/syriac_funeral_hymns.docx',1,.15),(L+'Exultation_of_the_cross/Exultation_of_the_cross.docx',1,.08),
 (L+'bath_malko/bath_malko_garshuni_baba.docx',1,.06),('docx/Fawlos.docx',1,.08),('missal_30_31.docx',1,.07)]
SPARSE=float(os.environ.get('SPARSE',0))   # share of lines with few vowels
SPLITS={'train':0,'val':1,'test':2}
def external():      # 3-word runs on the real test pages; passages containing them are never used
    S=set()
    for f in glob.glob('work/real/*.gt.txt')+glob.glob('work/hard/*.gt.txt')+glob.glob('work/fresh/*.gt.txt'):
        w=[consonants(x) for x in open(f).read().split()]; S|={tuple(w[i:i+3]) for i in range(len(w)-2)}
    assert S; return S
def words(f,X):
    D=docx.Document(R+f); t='\n'.join([p.text for p in D.paragraphs]+[c.text for tb in D.tables for r in tb.rows for c in r.cells])
    t=''.join(c if ('\u0700'<=c<='\u072f' or u.combining(c) or c in ' .:') else ' ' for c in canon(t).replace('ـ',''))
    w=[x for x in t.split() if any('\u0710'<=c<='\u072f' for c in x) and not u.combining(x[0])]
    k=[consonants(x) for x in w]; bad=set()
    for i in range(len(w)-2):
        if tuple(k[i:i+3]) in X: bad|=set(range(i-4,i+7))
    return [x for i,x in enumerate(w) if i not in bad],len(bad)
def load(split):     # in every block of 400 words: 360 train, 20 validation, 20 internal test
    X=external(); o=[]
    for f,lev,wt in SOURCES:
        w,nb=words(f,X); B=[]
        for i in range(0,len(w),400):
            b=w[i:i+400]; n=len(b); c=[0,int(n*.9),int(n*.95),n]; p=b[c[split]:c[split+1]]
            if len(p)>8: B.append(p)
        if split==0: print(f'{f[-40:]:42}{len(w):7} words, {nb} dropped for overlap with test pages')
        if B: o.append((B,lev,wt))
    return o
def clusters(w): return re.findall(r'[^̀-ͯܰ-݊][̀-ͯܰ-݊]*',w)
def restyle(w,r,lev,drop):
    if drop: w=w.replace('݁','').replace('݂','')
    c=clusters(w); L=[i for i,x in enumerate(c) if 'ܐ'<=x[0]<='ܯ']
    if not lev and len(L)>2 and r.random()<.16:      # the NT files have no plural dots
        R_=[i for i in L if c[i][0]=='ܪ']; i=r.choice(R_ if R_ and r.random()<.7 else L[1:]); c[i]+='̈'
    if r.random()<.02 and len(L)>1: c[r.choice(L)]+='̱'
    return canon(''.join(c))
def sparse(w,r,keep):   # old prints: few vowels, single dots above or below instead
    o=''
    for x in clusters(w):
        m=''.join(c for c in x[1:] if not ('\u0730'<=c<='\u073e') or r.random()<keep)
        if 'ܐ'<=x[0]<='ܯ' and not m:
            q=r.random(); m='\u0323' if q<.05 else '\u0307' if q<.1 else '\u0308' if q<.13 else ''
        o+=x[0]+m
    return canon(o)
def stretch(w,r,p):
    c=clusters(w); o=''
    for i,x in enumerate(c):
        o+=x
        if i+1<len(c) and 'ܐ'<=c[i+1][0]<='ܯ' and 'ܐ'<=x[0]<='ܯ' and x[0] not in NOJOIN and r.random()<p: o+='ـ'*(r.randint(1,6) if r.random()<.9 else r.randint(7,16))
    return o
def degrade(im,r,rng,size):     # blur, low resolution, grey ink and paper, shadow, noise, JPEG
    if r.random()<.35: im=im.filter(ImageFilter.MinFilter(3) if size>50 and r.random()<.5 else ImageFilter.GaussianBlur(r.uniform(.3,1.1)*size/40))
    if r.random()<.5:                                  # low resolution, like a screenshot or phone photo
        z=r.uniform(.45,.9); im=im.resize((max(8,int(im.width*z)),max(8,int(im.height*z))),r.choice([2,3,1]))
    a_=np.array(im).astype(float); ink=r.choice([0,0,r.randint(0,110)]); paper=r.choice([255,r.randint(200,255)])
    a_=ink+(a_/255)*(paper-ink)
    if r.random()<.4: a_+=np.linspace(-r.uniform(0,20),r.uniform(0,20),a_.shape[1])[None]
    if r.random()<.5: a_+=rng.normal(0,r.uniform(1,14),a_.shape)
    im=Image.fromarray(a_.clip(0,255).astype('uint8'))
    if r.random()<.5: b=io.BytesIO(); im.save(b,'JPEG',quality=r.randint(25,85)); im=Image.open(b).convert('L')
    return im
def make(a):
    n,out,val=a; r=random.Random(n*3+val+12345); rng=np.random.default_rng(n*3+val)
    B,lev,_=r.choices(T,[t[2] for t in T])[0]; ws=r.choice(B); k=r.randint(1,7); s=r.randrange(len(ws)-k)
    drop=r.random()<.7; W=[restyle(w,r,lev,drop) for w in ws[s:s+k]]
    if r.random()<SPARSE: kp=r.choice([0,.05,.1,.2,.35]); W=[sparse(w,r,kp) for w in W]
    if r.random()<.35: r.shuffle(W)
    for i in range(len(W)):
        q=r.random()
        if q<.03: W[i]='('+W[i]
        elif q<.06: W[i]=W[i].rstrip('.:')+')'
        elif q<.09: W[i]=W[i].rstrip('.:')+':'
        elif q<.14: W[i]=W[i].rstrip('.:')+'.'
    if r.random()<.1: W[-1]=W[-1].rstrip('.:')+'܀'
    p=r.choice([0,.05,.15,.3]); W=[stretch(w,r,p) for w in W]; label=canon(' '.join(W)); font=r.choices([f[0] for f in FONTS],[f[1] for f in FONTS])[0]
    gap=' '*r.choice([1,1,1,2,3]); draw=gap.join(W)
    size=r.randint(30,72)
    png=subprocess.run(['hb-view',f'--font-file={FD}{font}.otf',f'--font-size={size}','--margin=30','--direction=rtl','--script=syrc','--language=syr','-O','png'],input=draw.encode(),capture_output=True,env={**os.environ,'LC_ALL':'en_US.UTF-8'}).stdout
    im=Image.open(io.BytesIO(png)).convert('L'); 
    if r.random()<.5: im=im.rotate(r.uniform(-.7,.7),3,expand=True,fillcolor=255)
    A=np.array(im)<128; ys=np.where(A.any(1))[0]; xs=np.where(A.any(0))[0]
    P=lambda: r.randint(1,max(2,int(size*.28)))
    box=(max(0,xs[0]-P()),max(0,ys[0]-P()),min(im.width,xs[-1]+P()),min(im.height,ys[-1]+P())); im=im.crop(box)
    im=degrade(im,r,rng,size)
    b=f'{out}/{n:06d}'; im.save(b+'.png'); open(b+'.gt.txt','w').write(label)
if __name__=='__main__':
    N,out,val=int(sys.argv[1]),sys.argv[2],SPLITS[sys.argv[3]]; os.makedirs(out,exist_ok=True)
    def init(v): global T; T=load(v)
    import multiprocessing as mp; ctx=mp.get_context('fork'); T=load(val)
    with ctx.Pool(12) as p:
        for _ in p.imap_unordered(make,[(i,out,val) for i in range(N)],50): pass
    print(N,'lines in',out)
