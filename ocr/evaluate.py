"""Score an OCR model on line images: python evaluate.py tesseract|MODEL [-v] [folder]"""
import sys,glob,subprocess,warnings,logging
warnings.filterwarnings('ignore'); logging.disable(logging.WARNING)
from PIL import Image,ImageOps
from common import *
a=[x for x in sys.argv[1:] if x!='-v']; who=a[0]; folder=a[1] if len(a)>1 else 'work/real'
files=sorted(glob.glob(folder+'/*.gt.txt'))
if who=='tesseract':
    def read(p):
        im=Image.open(p).convert('L'); im=ImageOps.expand(im.resize((im.width*2,im.height*2),3),30,255); im.save('work/_t.png')
        return subprocess.run(['tesseract','work/_t.png','-','-l','syr','--psm','7'],capture_output=True,text=True).stdout
else:
    from kraken.tasks import RecognitionTaskModel
    from kraken.containers import Segmentation,BBoxLine,BaselineLine
    from kraken.configs import RecognitionInferenceConfig
    M=RecognitionTaskModel.load_model(who); cfg=RecognitionInferenceConfig(accelerator='cpu',device=1,num_line_workers=0)
    def read(p):
        im=Image.open(p).convert('L'); w,h=im.size
        if M.seg_type=='bbox': ln=BBoxLine(id='l',bbox=(0,0,w,h),text_direction='horizontal-rl')
        else:
            y=int(h*.58); ln=BaselineLine(id='l',baseline=[(1,y),(w-2,y)],boundary=[(0,0),(w-1,0),(w-1,h-1),(0,h-1)])
        s=Segmentation(type=M.seg_type,imagename=p,text_direction='horizontal-rl',script_detection=False,lines=[ln],regions={},line_orders=[])
        return ''.join(r.prediction for r in M.predict(im,s,cfg))
S={}
for f in files:
    g=open(f).read(); h=read(f[:-7]+'.png'); tag=f.split('/')[-1].split('_')[0]
    if '-v' in sys.argv: print(tag,f[-9:-7],'\n  page',g,'\n  read',canon(h))
    for k in (tag,'ALL'):
        s=S.setdefault(k,[0]*9)
        for i,fn in enumerate((consonants,letters_marks)):
            x,y=fn(g),fn(h); s[2*i]+=lev(x,y); s[2*i+1]+=len(x)
        G,H=letters_marks(g).split(),letters_marks(h).split(); s[4]+=lev(G,H); s[5]+=len(G)
        for i,v in enumerate(dashes(g,h)): s[6+i]+=v
for k,s in S.items(): print(f'{k:8} consonant errors {s[0]/s[1]:6.1%}   with marks {s[2]/s[3]:6.1%}   word errors {s[4]/s[5]:6.1%}   ({s[1]} / {s[3]} chars, {s[5]} words)'+(f'   dashes: {s[6]} on page, {s[7]} read, {s[8]} right' if s[6] else ''))
