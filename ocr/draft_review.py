"""Draft the text of work/review lines with both models -> work/review/drafts.json"""
import glob,json,warnings,logging
warnings.filterwarnings('ignore'); logging.disable(logging.WARNING)
from PIL import Image
from kraken.tasks import RecognitionTaskModel
from kraken.containers import Segmentation,BBoxLine,BaselineLine
from kraken.configs import RecognitionInferenceConfig
from common import canon,exact,consonants,lev
cfg=RecognitionInferenceConfig(accelerator='cpu',device=1,num_line_workers=0); out={}
for tag,m,fn in (('old','serto_ocr.mlmodel',canon),('signs','serto_ocr_signs.mlmodel',exact)):
    M=RecognitionTaskModel.load_model(m)
    for p in sorted(glob.glob('work/review/*.png')):
        im=Image.open(p).convert('L'); w,h=im.size; y=int(h*.58)
        ln=BBoxLine(id='l',bbox=(0,0,w,h),text_direction='horizontal-rl') if M.seg_type=='bbox' else BaselineLine(id='l',baseline=[(1,y),(w-2,y)],boundary=[(0,0),(w-1,0),(w-1,h-1),(0,h-1)])
        s=Segmentation(type=M.seg_type,imagename=p,text_direction='horizontal-rl',script_detection=False,lines=[ln],regions={},line_orders=[])
        out.setdefault(p.split('/')[-1][:-4],{})[tag]=fn(''.join(r.prediction for r in M.predict(im,s,cfg)))
json.dump(out,open('work/review/drafts.json','w'),ensure_ascii=False,indent=1)
