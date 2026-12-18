"""Training lines from real DOCX files: text -> DOCX -> printed to PDF -> page image -> one image per line.
python docx_lines.py N OUTDIR train|val|test [clean]      (DOCX and PDF files are kept in OUTDIR/pages)"""
import sys,os,io,random,subprocess,collections,tempfile,shutil
import numpy as np, docx
from PIL import Image
from docx.shared import Pt,Cm
from docx.enum.text import WD_LINE_SPACING
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from concurrent.futures import ProcessPoolExecutor
import multiprocessing as mp
from functools import lru_cache
import generate as g
from common import exact,BGD
g.canon=exact                                  # exact labels everywhere
SO='/Applications/LibreOffice.app/Contents/MacOS/soffice'
FONTS=[('Serto Jerusalem',0,4),('Serto Jerusalem',1,4),('Serto Batnan',0,2),('Serto Batnan',1,2),('Serto Mardin',0,2),('Serto Mardin',1,2),('Serto Kharput',0,1.5),('Serto Urhoy',0,1.5),('Serto Urhoy',1,1.5)]
EAST_B='ܼܸܹ'; EAST_A='ܵܲܿ'
BELOW='̣̥̱݈݂'+EAST_B; ABOVE='݀̄̈݁̇'+EAST_A
WEST_A='ܰܳܶܺܽ'; WEST_B='ܱܴܷܻܾ'
LET='ܐܒܓܕܗܘܙܚܛܝܟܠܡܢܣܥܦܨܩܪܫܬ'; FREE='܀♱♰ܞ'; STOPS='܁܂.܃:'
PER=20; SEED=os.environ.get('SEED','')
def put(x,s):                                  # letter with marks + sign: at most one sign above and one below
    side,west=(BELOW,WEST_B) if s in BELOW else (ABOVE,WEST_A)
    drop=side+(WEST_A+WEST_B if s in EAST_A+EAST_B else '')
    return x[0]+''.join(c for c in x[1:] if c not in drop)+s
def sprinkle(w,r,p): return ''.join(put(x,r.choice(BELOW+ABOVE)) if x[0] in LET and r.random()<p else x for x in g.clusters(w))
E_={'ܰ':'ܲ','ܱ':'ܲ','ܳ':'ܵ','ܴ':'ܵ','ܶ':'ܸܹ','ܷ':'ܸܹ','ܺ':'ܼ','ܻ':'ܼ','ܽ':'ܼܿ','ܾ':'ܼܿ'}
def eastern(w,r): return ''.join(r.choice(E_[c]) if c in E_ else c for c in w)
def line(r):
    if r.random()<.13:                         # drill: separate letters or short groups, one sign each
        W=[''.join(r.choice(LET)+(r.choice(BELOW+ABOVE) if r.random()<.7 else '') for _ in range(r.choice([1,1,2,3]))) for _ in range(r.randint(3,12))]
    else:
        B,lev,_=r.choices(T,[t[2] for t in T])[0]; ws=r.choice(B); k=r.randint(1,7); s=r.randrange(len(ws)-k)
        drop=r.random()<.5; W=[g.restyle(w,r,lev,drop) for w in ws[s:s+k]]
        q=r.random()
        if q<.3: kp=r.choice([0,.05,.2,.35]); W=[g.sparse(w,r,kp) for w in W]
        elif q<.45: W=[eastern(w,r) for w in W]
        if r.random()<.4: p=r.choice([.05,.15,.3]); W=[sprinkle(w,r,p) for w in W]
        if r.random()<.35: r.shuffle(W)
    for i in range(len(W)):
        q=r.random()
        if q<.03: W[i]='('+W[i]
        elif q<.06: W[i]=W[i].rstrip('.:')+')'
        elif q<.2: W[i]=W[i].rstrip('.:')+r.choice(STOPS)
    if r.random()<.35: W.insert(r.randint(1,len(W)),r.choice(FREE))
    if r.random()<.1: W.append('܀')
    p=r.choice([0,.05,.15,.3]); W=[g.stretch(w,r,p) for w in W]
    return ' '.join(W)
HB={('Serto '+n,b):os.path.expanduser('~/Library/Fonts/SyrCOM')+n+('Bold' if b else '')+'.otf' for n in ('Jerusalem','Batnan','Mardin','Kharput','Urhoy') for b in (0,1)}
@lru_cache(200000)
def ink(font,w):
    p=subprocess.run(['hb-view','--font-file='+font,'--font-size=40','--margin=30','--direction=rtl','--script=syrc','--language=syr','-O','png'],input=w.encode(),capture_output=True,env={**os.environ,'LC_ALL':'en_US.UTF-8'}).stdout
    return 255-np.array(Image.open(io.BytesIO(p)).convert('L')).astype(int)
def added(font,w,v):                           # ink that w has and v lacks
    a,b=ink(font,w),ink(font,v); h,k=max(a.shape[0],b.shape[0]),max(a.shape[1],b.shape[1]); A=np.zeros((h,k),int); B=A.copy(); A[:a.shape[0],:a.shape[1]]=a; B[:b.shape[0],:b.shape[1]]=b
    return (A-B).clip(0).sum()
def visible(t,font):                           # drop signs that the font hides behind other ink
    W=[]
    for w in t.split(' '):
        c=g.clusters(w)
        for i,x in enumerate(c):
            for m in x[1:]:
                if m in BELOW+ABOVE:
                    y=c[i].replace(m,''); v=c[:i]+[y]+c[i+1:]
                    if added(font,''.join(c),''.join(v))<.8*added(font,'ܒ'+m,'ܒ'): c=v
        W.append(''.join(c))
    return ' '.join(W)
def document(a):
    d,out,val,N,clean=a; r=random.Random(f'{SEED}{val}-{d}'); rng=np.random.default_rng(d*3+val); size=r.randint(16,30); pitch=round(size*2.7)
    D=docx.Document(); s=D.sections[0]; s.page_width=Cm(50); s.page_height=Pt(pitch*(PER+2)+100); s.top_margin=s.bottom_margin=Pt(50); s.left_margin=s.right_margin=Cm(1.5)
    s.header_distance=s.footer_distance=Pt(0); L=[]; n=min(500,N-d*500)
    for i in range(n):
        t=line(r); f,b,_=r.choices(FONTS,[x[2] for x in FONTS])[0]; t=visible(t,HB[f,b]); L.append(exact(t))
        p=D.add_paragraph(); pf=p.paragraph_format; pf.space_before=pf.space_after=Pt(0); pf.line_spacing_rule=WD_LINE_SPACING.EXACTLY; pf.line_spacing=Pt(pitch); pf.widow_control=False
        pf.page_break_before=bool(i and i%PER==0); p._p.get_or_add_pPr().insert_element_before(OxmlElement('w:bidi'),'w:adjustRightInd','w:snapToGrid','w:spacing','w:ind','w:jc','w:rPr')
        q=p.add_run(t)._r.get_or_add_rPr(); e=OxmlElement('w:rFonts'); [e.set(qn('w:'+k),f) for k in ('ascii','hAnsi','eastAsia','cs')]; q.append(e)
        if b: q.append(OxmlElement('w:b')); q.append(OxmlElement('w:bCs'))
        for k in ('w:sz','w:szCs'): z=OxmlElement(k); z.set(qn('w:val'),str(size*2)); q.append(z)
        q.append(OxmlElement('w:rtl'))
    P=f'{out}/pages'; os.makedirs(P,exist_ok=True); D.save(f'{P}/{d:03d}.docx'); prof=tempfile.mkdtemp()
    subprocess.run([SO,f'-env:UserInstallation=file://{prof}','--headless','--print-to-file','--outdir',P,f'{P}/{d:03d}.docx'],capture_output=True,check=True); shutil.rmtree(prof)
    F={x.split()[0].split('+')[-1] for x in subprocess.run(['pdffonts',f'{P}/{d:03d}.pdf'],capture_output=True,text=True).stdout.split('\n')[2:] if x.strip()}
    ok=bad=0
    for pg in range((n+PER-1)//PER):
        dpi=300 if clean else r.randint(120,300); want=L[pg*PER:(pg+1)*PER]
        subprocess.run(['pdftoppm','-gray','-r',str(dpi),'-f',str(pg+1),'-l',str(pg+1),'-singlefile',f'{P}/{d:03d}.pdf',f'{P}/{d:03d}_{pg}'],check=True); f=f'{P}/{d:03d}_{pg}.pgm'
        im=Image.open(f).convert('L'); im.load(); os.remove(f); A=np.array(im)<150; h=pitch*dpi/72; row=A.sum(1); base=50*dpi/72
        off=min(range(int(-h*.5),int(h*.5)),key=lambda o:(sum(row[max(0,int(base+o+i*h)-1):int(base+o+i*h)+2].sum() for i in range(len(want)+1)),abs(o)))
        Y=[int(base+off+i*h) for i in range(PER+2)]; ink=[A[Y[i]:Y[i+1]].any() for i in range(PER+1)]
        if ink!=[True]*len(want)+[False]*(PER+1-len(want)) or any(row[y] for y in Y[:len(want)+1]): bad+=len(want); continue   # a line wrapped or touched its neighbour
        for i,t in enumerate(want):
            B=A[Y[i]:Y[i+1]]; ys=np.where(B.any(1))[0]; xs=np.where(B.any(0))[0]; px=size*dpi/72; m=lambda: r.randint(2,max(3,int(px*.25)))
            c=im.crop((max(0,xs[0]-m()),max(0,Y[i]+ys[0]-m()),min(im.width,xs[-1]+m()),Y[i]+ys[-1]+m()))
            if not clean:
                if r.random()<.5: c=c.rotate(r.uniform(-.7,.7),3,expand=True,fillcolor=255)
                c=g.degrade(c,r,rng,px)
            k=f'{out}/{d*500+pg*PER+i:06d}'; c.save(k+'.png'); open(k+'.gt.txt','w').write(t); ok+=1
    return ok,bad,F
if __name__=='__main__':
    N,out,val,clean=int(sys.argv[1]),sys.argv[2],g.SPLITS[sys.argv[3]],'clean' in sys.argv; T=g.load(val); os.makedirs(out,exist_ok=True)
    with ProcessPoolExecutor(10,mp.get_context('fork')) as p: R=list(p.map(document,[(d,out,val,N,clean) for d in range((N+499)//500)]))
    print(sum(x[0] for x in R),'lines,',sum(x[1] for x in R),'dropped; fonts in the PDFs:',sorted(set().union(*[x[2] for x in R])))
