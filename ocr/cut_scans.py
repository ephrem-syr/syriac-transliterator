"""Cut lines from real scanned pages into work/hard (harder external test)."""
import numpy as np,glob,os
from PIL import Image,ImageDraw
os.makedirs('work/hard',exist_ok=True)
BOX={'old':(.09,.195,.78,.40),'india':(.615,.08,.985,.275),'hand':(.12,.02,.89,.235)}   # share of page: left, top, right, bottom
sheet=Image.new('L',(1500,2600),128); Y=0
for n,b in BOX.items():
    im=Image.open(glob.glob(f'work/scan/p_{n}-*.png')[0]).convert('L'); W,H=im.size; im=im.crop((int(b[0]*W),int(b[1]*H),int(b[2]*W),int(b[3]*H)))
    best=max((np.var((np.array(im.rotate(a,2,fillcolor=255))<150).sum(1)),a) for a in np.arange(-2,2.1,.1))[1]; im=im.rotate(best,3,fillcolor=255)
    A=(np.array(im)<150); p=A.sum(1).astype(float); p=np.convolve(p,np.ones(5)/5,'same')
    # text baselines are the strongest rows; split halfway through the emptiest row between neighbours
    pk=[]; 
    for y in np.argsort(-p):
        if p[y]<.25*p.max(): break
        if all(abs(y-q)>.030*H*{'old':.55,'india':.75,'hand':.6}[n] for q in pk): pk.append(y)
    pk.sort(); d=int(np.median(np.diff(pk))); cut=[]
    for a,c in zip([pk[0]-d]+pk,pk+[pk[-1]+d]):
        lo,hi=max(0,a+d//6),min(len(p),c-d//6); cut.append(lo+int(np.argmin(p[lo:hi]+np.linspace(0,.01,hi-lo))) if hi>lo else lo)
    if n=='hand': cut=[cut[0]+int(.45*(cut[1]-cut[0])),*cut[2:4],*cut[5:]]      # rows the automatic cut got wrong
    if n=='old': cut=sorted(cut+[(cut[2]+cut[3])//2,(cut[4]+cut[5])//2])
    print(n,'tilt',round(best,1),'lines',len(pk))
    for i,(t,e) in enumerate(zip(cut,cut[1:])):
        l=im.crop((0,max(0,t-2),im.width,e+3)); m=np.where((np.array(l)<150).any(0))[0]; l=l.crop((max(0,m[0]-8),0,min(l.width,m[-1]+8),l.height)); l.save(f'work/hard/{n}_{i+1:02d}.png')
        k=min(1430/l.width,85/l.height); s=l.resize((int(l.width*k),int(l.height*k)),3); sheet.paste(s,(60,Y)); ImageDraw.Draw(sheet).text((3,Y+20),f'{n}{i+1}',fill=255); Y+=s.height+5
sheet.crop((0,0,1500,Y)).save('work/zoom.png')
from common import canon
GT={'old_01':'ܐܒܐ ܕܩܘܫܬܐ ܗܐ ܒܪܟ ܕܒܚܐ ܕܢܪ̣ܰܥܶܐ ܠܟ. ܠܗܢܐ ܩܰܒ̣ܠ ܕܰܚܠܳܦܰܝ ܡܝ̣ܬ ܘܐܬ̇ܚܰܣܶܐ ܒܝܗ.','old_02':'ܗܢ ܩܘܪܒܢܐ ܣܰܒ̣ ܡܢ ܐܝܕ̈ܝ ܘܐܬܪ̣ܰܥܳܐ ܠܝ. ܘܠܐ ܬܬ̣ܕܟܪ ܠܝ ܚܛ̈ܗܐ ܕܣ̇ܥܪܶܬ ܩـܕܡ',
'old_03':'ܪܒܘܬܟ܀','old_04':'ܗܐ ܕܡܗ ܐܫܝܕ ܥܠ ܓܓܘܠܬܐ ܡܢ ܥ̈ܘ̇ܠܐ. ܘܒ̇ܥܐ ܚܠܳܦܰܝ ܩܒ̣ܠ ܒܥܘܬܝ ܡܛܠܬܗ.','old_05':'ܟܡܐ ܠܝ ܚܰܘ̈ܒܐ ܟܡܐ ܠܟ ܪ̈ܚܡܐ ܐܢ ܬܳ̇ܩܶܠ ܐܢܬ. ܚܳܢܢܟ ܢܳ̇ܬܰܥ ܛܳܒ ܡܢ ܛـܘܪ̈ܐ','old_06':'ܕܬܩܝܠܝܢ ܠܟ܀',
'old_07':'ܚܘ̣ܪ ܒܚܛܗ̈ܐ ܘܚܘ̣ܪ ܒܰܥܠܳܬܐ ܕܚܠܦܝܗܘܢ. ܕܣܓܝ ܪܒܐ ܥܠܳܬܳܐ ܘܕܒܚܐ ܡܢ ܚܰܘܒ̈ـܬܐ.','old_08':'ܡܛܠ ܕܚ̇ܛܝܬ ܨ̈ܨܐ ܘܪܘܡܚܐ ܣܒ̣ܰܠ ܚܒܝܒܟ ܣ̇ܦܩܝܢ ܚܫܘ̈ܗܝ ܕܰܢܪܰܥ̣ܽܘܢـܟ',
'india_01':'ܚܽܘܒܳܐ ܕܰܐܠܗܳܐ ܐܰܒܳܐ. ܘܛܰܝܒܽܘܬ̣ܶܗ','india_02':'ܕܶܝܢ ܕܺܝܚܺܝܕܳܝܳܐ ܒܪܳܐ. ܘܫܰܘܬܳܦܽܘܬ̣ܳܐ','india_03':'ܘܡܰܓ̣ܢܳܢܽܘܬ̣ܳܐ ܕܪܽܘܚܳܐ ܩܰܕܺܝܫܳܐ','india_04':'ܥܰܡ ܟܽܠܟ̣ܽܘܢ ܐܰܚ̈ܰܝ ܠܥܳܠܡܺܝܢ.',
'hand_01':'ܟܳܗܢܳܐ ܗܰܘ̇ ܕܰܟܪ̈ܽܘܒܶܐ ܘܰܣܪ̈ܳܦܶܐ. ܒܕܶܚܠܳܐ ܪܰܒܳܐ ܡ̇ܫܰܡܫܺܝܢ ܠܶܗ.','hand_02':'ܗܳܐ ܡܶ̇ܬܩܰܪܰܒ ܥܰܠ ܡܰܕܒܚܳܐ. ܘܫܳ̇ܩܠܺܝܢ ܠܶܗ ܥܰܡ̱̈ܡܶܐ ܘܚܳ̇ܐܶܝܢ.','hand_03':'ܥܰܡܳܐ ܐܰܠܗܳܐ ܕܩܰܒ̣ܶܠ ܒܪ̈ܰܚܡܰܘܗ̱ܝ. ܩܽܘܪܒܳܢܳܐ ܕܟܺܐ̈ܢܶܐ ܩܰܕ̈ܡܶܐ.','hand_04':'ܩܰܒ̣ܶܠ ܒܪ̈ܰܚܡܰܝܟ ܩܽܘܪܒܳܢܰܢ. ܘܶܐܬ̣ܪܰܥܳܐ ܒܰܨܠܰܘ̈ܳܬܰܢ܀'}
for n,(a,b) in {'old_04':(.785,.815),'old_08':(.782,.81)}.items():        # printed crosses are not text
    p=f'work/hard/{n}.png'; i=Image.open(p); ImageDraw.Draw(i).rectangle((int(a*i.width),0,int(b*i.width),i.height),fill=255); i.save(p)
for n,t in GT.items(): open(f'work/hard/{n}.gt.txt','w').write(canon(t))
assert len(GT)==len(glob.glob('work/hard/*.png'))
