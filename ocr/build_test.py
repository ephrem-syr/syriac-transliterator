"""Real-page test set: DOCX lines with corrections made against the page images."""
import docx,glob,os
from PIL import Image,ImageDraw
from common import canon
import cut_real
R='/Users/mark/Documents/Glaube/Syriac_liturgy/'
L=lambda f:[p.text.strip() for p in docx.Document(R+f).paragraphs if p.text.strip()]
m=L('training_OCR/docx/madedono51_52.docx'); g=L('Transliteration/Baba_Source_Files/OCR/gospel.docx')
del m[3]                                   # line that is not on the page
a,b=m[:12],m[12:30]
def fix(l,i,old,new):
    assert old in l[i],(i,old,l[i]); l[i]=l[i].replace(old,new)
a[3]='ܩܰܕܺܝܫܬܳܐ. ܪܳܡܺܝܢ ܫܰܪ̈ܒܰܝܟـܝ̱ ܡܶـܢ'
b[3]='ܐܺܝܬܰܝܟـܝ̱. ܡܰܪܝܰـܡ ܒܰـܪ̱ܬ ܕܰܘܺܝـܕ.'; b[17]=b[3]
fix(b,7,'ܘܬܶܐ','ܘܬܺܐ'); fix(b,10,'،','.')
for tag,ls in (('mad51',a),('mad52',b),('gospel',g)):
    for i,t in enumerate(ls,1):
        p=f'work/real/{tag}_{i:02d}.png'; im=Image.open(p).convert('L')
        if '✠' in t: im=im.crop((0,0,im.width-32,im.height)); t=t.replace('✠','')
        if tag=='mad52' and i==1:          # footnote number
            w=im.width; ImageDraw.Draw(im).rectangle((int(w*.40),0,int(w*.462),int(im.height*.5)),fill=255)
        im.save(p); open(p[:-4]+'.gt.txt','w').write(canon(t))
print(len(glob.glob('work/real/*.gt.txt')),'lines')
