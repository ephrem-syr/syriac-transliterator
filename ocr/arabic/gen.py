"""Synthetic Arabic lines in the book's font: python gen.py N OUTDIR SEED"""
import sys,os,io,re,random,subprocess
import numpy as np
from PIL import Image,ImageFilter,ImageDraw
from multiprocessing import Pool
S='/private/tmp/claude-501/s/315233497950/scratchpad'
SL='/System/Library/Fonts/Supplemental/'
# (file, weight, size factor to match Times New Roman's width). The book's own face has ligatures (stacked lam-meem,
# fa-ya) that this Mac's Times New Roman lacks, so other Naskh faces that have them are mixed in.
FONTS=[(SL+'Times New Roman.ttf',36,1),(SL+'Times New Roman Bold.ttf',4,1),('/Applications/Microsoft Word.app/Contents/Resources/DFonts/times.ttf',8,1),
 (SL+'Arial.ttf',14,.99),(SL+'Arial Bold.ttf',2,.99),(SL+'Al Nile.ttc',8,1.15),(SL+'Al Tarikh.ttc',6,1.18),(SL+'Damascus.ttc',5,1.05),(SL+'Baghdad.ttc',4,1.08),
 (SL+'Nadeem.ttc',4,1.09),(SL+'DecoTypeNaskh.ttc',4,1.47),(SL+'Muna.ttc',2,1.02),(SL+'AlBayan.ttc',3,1.13)]
# MIX=naskh: the faces of Madedono's introductions stack ت/ن over ي and ج/ح/خ under the letter before (الّتي, بحسب,
# الإنجيل); DecoType Naskh has these, so it gets a large share
if os.environ.get('MIX')=='naskh':
    W={'DecoTypeNaskh.ttc':36,'Times New Roman.ttf':22,'times.ttf':8,'Arial.ttf':8,'Al Nile.ttc':6,'Al Tarikh.ttc':4,'Damascus.ttc':3,'Baghdad.ttc':3,'Nadeem.ttc':3,'AlBayan.ttc':3,'Muna.ttc':1,'Times New Roman Bold.ttf':2,'Arial Bold.ttf':1}
    FONTS=[(f,W[os.path.basename(f)],k) for f,_,k in FONTS]
MARKS='\u064B\u064C\u064D\u064E\u064F\u0650\u0651\u0652\u0670'
RJ=set('اأإآدذرزوؤةىء')          # letters that do not join to the next
AR=re.compile(r'[\u0621-\u064A]')
DIG='٠١٢٣٤٥٦٧٨٩'
ANRUN=re.compile(r'[٠-٩]+(?:[/,.:،][٠-٩]+)*')
BOOKS='تك خر لا عد تث يش قض را صم مل أخ عز نح أس أي مز أم جا نش أش إر مرا حز دا هو يوء عا عو يون مي نا حب صف حج زك ملا مت مر لو يو رسل أع روم قور غلا أف فل قول تس تيم طي فلم عب يع بط يه رؤ'.split()
def load():
    V=[]
    for l in open(S+'/dl/bible/x/arb-vd_vpl.txt'):
        p=l.split(' ',2)
        if len(p)<3: continue
        t=p[2].strip().replace('ٱ','ا').replace('«','"').replace('»','"')
        V.append(t.split())
    return V
def num(r,a,b): return ''.join(DIG[int(c)] for c in str(r.randint(a,b)))
def ref(r):
    def one():
        c=num(r,1,28); v=num(r,1,40)
        s=f'{c}/{v}' if r.random()<.5 else f'{v}/{c}'
        if r.random()<.35: s+=r.choice(['-','–'])+num(r,1,40)
        return r.choice(BOOKS)+' '+s
    k=r.choice([1,1,1,2,2,3]); body=r.choice(['؛ ','، ']).join(one() for _ in range(k))
    return r.choice(['('+body+')','('+body+').','('+body+')؛','('+body+')،',body])
def extra(r):
    q=r.random()
    if q<.5: return ref(r)
    if q<.7: return '('+num(r,1,2025)+')'+r.choice(['','.','،'])
    if q<.85: return num(r,1,40)+r.choice(['.','-',' -',''])
    return r.choice(['"','(',''])+num(r,1,999)+r.choice(['"',')',''])
def marks(w,r,keep):
    return ''.join(c for c in w if c not in MARKS or r.random()<keep)
def stretch(w,r,p,long):
    o=''; cs=re.findall(r'.[\u064B-\u0652\u0670]*',w)
    for i,x in enumerate(cs):
        o+=x
        if i+1<len(cs) and AR.match(x[0]) and AR.match(cs[i+1][0]) and x[0] not in RJ and x[0]!='ء' and r.random()<p:
            o+='ـ'*(r.randint(6,12) if long else r.choice([1,2,3,3,3,4,5]))
    return o
def visual(t):     # the line as it is seen, left to right: digit runs keep their own order
    return ANRUN.sub(lambda m:m.group(0)[::-1],t)[::-1]
def label_of(t):   # what the model should emit: visual order, no vowel marks, no kashida; mirrored brackets
    return re.sub(' +',' ',visual(re.sub('['+MARKS+'ـ]','',t))).strip()
def make(a):
    n,out,seed=a; r=random.Random(seed*1000003+n); rng=np.random.default_rng(seed*1000003+n)
    vs=r.choice(V); i=r.randrange(len(V)); ws=[]
    j=i
    while len(ws)<40: ws+=V[j%len(V)]; j+=1
    k=r.choice([2,3,4,5,6,7,8,9,10,11,12,13]); s=r.randrange(0,len(ws)-k); W=ws[s:s+k]
    keep=r.choice([0,0,0,.05,.2,.5,.8,1]); W=[marks(w,r,keep) for w in W]
    if r.random()<.3: W[-1]=W[-1].rstrip('.،:؛؟')+r.choice(['.','،',':','؛','؟','.'])
    if r.random()<.08: W[0]='"'+W[0]
    if r.random()<.08: W[-1]=W[-1]+'"'
    if r.random()<.08: W[0]='('+W[0]; W[-1]=W[-1]+')'
    if r.random()<.35: W.insert(r.randrange(len(W)+1),extra(r))
    p=r.choice([0,0,0,.02,.06,.15]); long=r.random()<.15
    W=[stretch(w,r,p,long and r.random()<.3) if not re.search('[٠-٩]',w) else w for w in W]
    text=' '.join(x for x in W if x).strip(); lab=label_of(text)
    font,_,fk=r.choices(FONTS,[f[1] for f in FONTS])[0]
    q=r.random(); size=r.randint(36,42) if q<.25 else r.randint(47,55) if q<.65 else r.randint(55,66)
    size=round(size*fk)
    draw=ANRUN.sub(lambda m:m.group(0)[::-1],text)
    if r.random()<.5: draw=draw.replace(' ','  ') if r.random()<.5 else draw.replace(' ','   ')
    png=subprocess.run(['hb-view',f'--font-file={font}',f'--font-size={size}','--margin=80','--direction=rtl','--script=arab','--language=ar','-O','png'],input=draw.encode(),capture_output=True).stdout
    im=Image.open(io.BytesIO(png)).convert('L')
    A=np.array(im)<128; ys=np.where(A.any(1))[0]; xs=np.where(A.any(0))[0]
    if not len(xs): return None
    if r.random()<.04:   # underlined heading
        d=ImageDraw.Draw(im); y=ys[-1]+r.randint(3,9); x0=r.randint(xs[0],(xs[0]+xs[-1])//2); d.line([(x0,y),(xs[-1],y)],fill=0,width=max(2,size//25)); ys=np.append(ys,y+2)
    # frame the line as the page reader does: a band about 1.75-2.25 times the font size, whatever marks the line has
    H=size*r.uniform(1.75,2.25); ih=ys[-1]-ys[0]
    if ih+6<H: ex=H-ih; bot=ex*r.uniform(.15,.45); top=ex-bot
    else: top=r.randint(2,8); bot=r.randint(2,8)
    box=(max(0,xs[0]-r.randint(8,35)),max(0,int(ys[0]-top)),min(im.width,xs[-1]+r.randint(8,35)),min(im.height,int(ys[-1]+bot))); im=im.crop(box)
    if r.random()<.3: im=im.filter(ImageFilter.GaussianBlur(r.uniform(.3,.9)))
    if r.random()<.3: z=r.uniform(.6,.9); w0,h0=im.size; im=im.resize((int(w0*z),int(h0*z)),Image.BILINEAR).resize((w0,h0),Image.BILINEAR)
    a_=np.array(im).astype(float)
    if r.random()<.3: ink=r.randint(0,60); a_=ink+(a_/255)*(255-ink)
    if r.random()<.2: a_+=rng.normal(0,r.uniform(1,6),a_.shape)
    im=Image.fromarray(a_.clip(0,255).astype('uint8'))
    im=im.resize((im.width,48),Image.BILINEAR)    # as the page reader does: height to 48, width kept
    b=f'{out}/{n:06d}'; im.save(b+'.png'); open(b+'.gt.txt','w').write(lab); return 1
V=load()
if __name__=='__main__':
    N,out,seed=int(sys.argv[1]),sys.argv[2],int(sys.argv[3]); os.makedirs(out,exist_ok=True)
    with Pool(12) as p: k=sum(1 for x in p.imap_unordered(make,[(n,out,seed) for n in range(N)],64) if x)
    print(k,'lines in',out)
