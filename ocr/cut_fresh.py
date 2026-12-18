"""Cut lines from other pages of the same scans into work/fresh (test pages not looked at while improving the training)."""
import numpy as np,glob
from PIL import Image
BOX={'old':(.588,.458,.905,.632,7),'india':(.618,.095,.99,.36,6),'hand':(.135,.377,.825,.548,4)}   # left, top, right, bottom, lines
sheet=Image.new('L',(1560,2400),128); Y=0
for n,(x0,y0,x1,y1,k) in BOX.items():
    im=Image.open(glob.glob(f'work/scan2/{n}-*.png')[0]).convert('L'); W,H=im.size; im=im.crop((int(x0*W),int(y0*H),int(x1*W),int(y1*H)))
    best=max((np.var((np.array(im.rotate(a,2,fillcolor=255))<150).sum(1)),a) for a in np.arange(-2,2.1,.1))[1]; im=im.rotate(best,3,fillcolor=255)
    p=np.convolve((np.array(im)<150).sum(1),np.ones(5)/5,'same'); d=im.height/k; pk=[]
    for y in np.argsort(-p):
        if all(abs(y-q)>.6*d for q in pk): pk.append(y)
        if len(pk)==k: break
    pk.sort(); cut=[]
    for a,c in zip([pk[0]-d]+pk,pk+[pk[-1]+d]):
        lo,hi=int(max(0,a+d/6)),int(min(len(p),c-d/6)); cut.append(lo+int(np.argmin(p[lo:hi])) if hi>lo else lo)
    for i,(t,e) in enumerate(zip(cut,cut[1:])):
        l=im.crop((0,max(0,t-2),im.width,e+3)); m=np.where((np.array(l)<150).any(0))[0]; l=l.crop((max(0,m[0]-8),0,min(l.width,m[-1]+8),l.height)); l.save(f'work/fresh/{n}_{i+1:02d}.png')
        z=min(1550/l.width,130/l.height); s=l.resize((int(l.width*z),int(l.height*z)),3); sheet.paste(s,(0,Y)); Y+=s.height+6
sheet.crop((0,0,1560,Y)).save('work/zoom.png')
from common import canon
GT={'old':['ܬܠܝܬܐ ܡ̇ܘܕܝܢܢ ܠܟ ܡܪܝܐ ܐܠـܗܢ','ܘܝܬܝܪܐܝܬ ܡ̇ܘܕܝܢܢ ܠܟ ܡܛـܠ','ܣܓܝܐܘܬ ܪܚܡܬ ܐ̱ܢܫܘܬܐ ܕܝܠܟ ܪܒـܬܐ','ܘܠܐ ܡܬܡܠܠܢܝܬܐ ܡܪܝܐ. ܗ̇ܘ ܕܐܫܘ̣ܝـܬ','ܠܢ ܠܡܫܬܘܬܦܘ ܠܦܬܘܪܐ ܕܝܠـܟ','ܫܡܝܢܐ. ܠܐ ܬܚܰܝ̣ܶܒ ܠܢ ܡܛܠ ܢܣܝܒـܘܬܐ','ܕܪ̈ܐܙܐ ܕܝܠܟ ܩܕ̈ܝܫܐ ܘܠܐ ܡܛ̈ܘܫܐ. ܐܠܐ ܢ̣ܛܪ'],
'india':['ܘܠܰܢ ܘܰܠܗܽܘܢ ܐܰܫܘܳܐ ܠܫܽܘܠܳܡܳܐ','ܡܫܺܝܚܳܝܳܐ ܟܰܕ ܠܳܐ ܥܳܗܶܕ ܐܰܢ̱ܬ','ܠܣܰܟ̣̈ܠܘܳܬ̣ܳܐ ܕܺܝܠܰܢ ܘܕܺܝܠܗܽܘܢ.','ܐܰܝܟܰܢܳܐ ܕܰܒܗܳܕܶܐ ܐܰܟ̣ܡܳܐ ܕܰܒܟܽܠܗܶܝܢ','ܢܶܫܬܰܒܰܚ ܘܢܶܬ̣ܩܰܠܰܣ ܘܢܶܬ̣ܗܰܕܰܪ','ܫܡܳܐ ܕܺܝܠܳܟ. ܡܝܰܩܰܪ ܒܟ̣ܽܠ'],
'hand':['ܒܝܰܘܡܳܐ ܗܰܘ̇ ܕܰܩܕܳܡ ܚܰܫܳܐ ܕܺܝܠܶܗ. ܢܣܰܒ̣ ܠܠܰܚܡܳܐ ܒܺܐܝܕܰܘܗ̱̈ܝ','ܩܰܕܺܝ̈ܫܳܬܳܐ. ܘܰܐܪܺܝܡ ܥܰܝܢܰܘܗ̱̈ܝ ܠܘܳܬ̣ܳܟ ܐܰܠܳܗܳܐ ܐܰܒܽܘܗ̱ܝ ܐܰܚܺܝܕ ܟܽܠ.','ܘܐܰܘܕܺܝ ܠܳܟ ܘܒ̣ܰܪܶܟ ܘܩܰܕܶܫ. ܘܰܩܨܳܐ ܘܝܰܗ̱ܒ ܠܬܰܠܡܺܝܕܰܘܗ̱̈ܝ','ܟܰܕ ܐܳܡ̇ܰܪ: ܣܰܒ̣ܘ ܐܰܟ̣ܽܘܠܘ ܡܶܢܶܗ ܟܽܠܟܽܘܢ.']}
for n,L in GT.items():          # the Indian and handwritten books use a comma here; it is written as a full stop
    for i,t in enumerate(L): open(f'work/fresh/{n}_{i+1:02d}.gt.txt','w').write(canon(t))
