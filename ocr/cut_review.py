"""Cut lines from scanned books into work/review (lines for hand correction). Pages used here are not test pages."""
import numpy as np,os,glob
from PIL import Image,ImageDraw,ImageFilter
from scipy.signal import find_peaks
from scipy import ndimage
Image.MAX_IMAGE_PIXELS=None
# page: list of (left, top, right, bottom as share of page, first line, how many lines)
B={'madedono-180':[(.48,.105,.86,.65,1,8)],'madedono-320':[(.48,.105,.86,.485,0,8)],'madedono-430':[(.48,.105,.86,.87,4,8)],
'west-040':[(.505,.45,.965,.71,1,6)],'west-058':[(.50,.47,.965,.78,1,6)],
'india-030':[(.585,.14,.998,.68,2,6)],'india-050':[(.612,.085,.998,.70,3,6)],'india-080':[(.585,.1,.998,.72,0,6)],
'mass-09':[(.10,.20,.89,.35,0,5)],'mass-22':[(.10,.08,.89,.25,0,5)],
'missale-120':[(.415,.115,.735,.67,4,8)],'missale-180':[(.43,.11,.785,.50,0,8)]}
for v,(a,b) in {1:(131,306),2:(184,431),3:(140,328),4:(272,636),5:(151,354),6:(204,478),7:(165,385)}.items():
    B[f'fanqitho{v}-{a}']=[('L' if v==3 else 'R',.05,0,.95,7,6)]; B[f'fanqitho{v}-{b}']=[('L',.05,0,.95,5 if v!=4 else 2,6)]
os.makedirs('work/review',exist_ok=True)
for f in glob.glob('work/review/*.png'): os.remove(f)
def flat(im):
    "even out grey paper: divide by the paper brightness around each spot"
    s=im.resize((im.width//8,im.height//8),Image.BOX).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(10)).resize(im.size,2)
    return Image.fromarray(np.clip(np.array(im,float)/np.maximum(np.array(s,float),1)*255,0,255).astype('uint8'))
S=[];tot=0
for n,L in sorted(B.items()):
    im=Image.open(f'work/scan3/{n.rstrip("b")}.png').convert('L')
    if n[0]=='f': im=im.resize((2600,im.height*2600//im.width),Image.LANCZOS)
    im=flat(im); W,H=im.size
    for x0,y0,x1,y1,first,k in L:
        if x0 in('L','R'):
            c=(np.array(im)[int(.2*H):int(.9*H)]<165).sum(0).astype(float); c=np.convolve(c,np.ones(25)/25,'same'); c=c[int(.40*W):int(.62*W)]; r=np.where(c<=c.min()+.1*np.median(c))[0]; r=max(np.split(r,np.where(np.diff(r)>1)[0]+1),key=len); g=int(.40*W)+int(r.mean())
            x0,x1=(g/W,.975) if x0=='R' else (.02,g/W)
        q=im.crop((int(x0*W),int(y0*H),int(x1*W),int(y1*H)))
        best=max((np.var((np.array(q.rotate(a,2,fillcolor=255))<130).sum(1)),a) for a in np.arange(-2,2.1,.1))[1]; q=q.rotate(best,3,fillcolor=255)
        p=np.convolve((np.array(q)<130).sum(1).astype(float),np.ones(7)/7,'same'); z=p-p.mean(); ac=np.correlate(z,z,'full')[len(z)-1:]
        lo={'i':130,'m':75}.get(n[0],75); pk,_=find_peaks(ac[lo:],prominence=.1*ac[0]); d=lo+int(pk[0]) if len(pk) else 100
        pk,_=find_peaks(p,distance=int(.6*d),height=.2*np.percentile(p,98)); cut=[]
        for a,c in zip([pk[0]-d,*pk],[*pk,pk[-1]+d]):
            lo,hi=int(max(0,a+d/6)),int(min(len(p),c-d/6)); w=p[lo:hi]; cut.append(lo+int(np.mean(np.where(w<=w.min()+.5)[0])) if hi>lo else lo)
        print(n,'tilt',round(best,1),'pitch',d,'lines',len(pk))
        for i,(t,e) in list(enumerate(zip(cut,cut[1:])))[first:first+k]:
            # take a generous band, then keep only ink pieces whose centre is nearest this line's body
            # the profile peak sits on the baseline; the middle of the letters is about d/5 higher
            mid=[x-.2*d for x in pk]; c0,c1=int(max(0,mid[i]-.85*d)),int(min(q.height,mid[i]+.85*d)); A=np.array(q.crop((0,c0,q.width,c1)))
            lab,nl=ndimage.label(A<175); keep=np.zeros(nl+1,bool)
            for j,sl in enumerate(ndimage.find_objects(lab),1):
                ys=np.where(lab[sl]==j)[0]+sl[0].start+c0; cy=ys.mean()
                keep[j]=abs(cy-mid[i])<=min([abs(cy-x) for k2,x in enumerate(mid) if k2!=i]+[1e9]) and abs(cy-mid[i])<.62*d
            drop=ndimage.binary_dilation(~keep[lab]&(lab>0),iterations=2); A=A.copy(); A[drop]=255
            r=np.where((A<175).sum(1)>0)[0]; A=A[max(0,r[0]-6):r[-1]+7]
            l=Image.fromarray(A); m=np.where((np.array(l)<130).sum(0)>1)[0]; l=l.crop((max(0,m[0]-10),0,min(l.width,m[-1]+10),l.height))
            if l.height>110: l=l.resize((l.width*110//l.height,110),Image.LANCZOS)
            l.save(f'work/review/{n}_{i+1:02d}.png'); tot+=1; S.append((n,i+1,l))
print(tot)
for j in range(0,len(S),48):
    s=Image.new('L',(1900,24*80),128)
    for i,(n,k,l) in enumerate(S[j:j+48]):
        z=min(860/l.width,76/l.height); x,y=i//24*950,i%24*80; s.paste(l.resize((int(l.width*z),int(l.height*z)),3),(x+85,y)); ImageDraw.Draw(s).text((x,y+30),f'{n[:5]}{n[8:]}_{k}',fill=255)
    s.save(f'work/rev{j//48}.png')
