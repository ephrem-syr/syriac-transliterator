"""Export the two OCR models for the website: python export_web.py -> ../models/{serto_ocr,serto_ocr_signs}.onnx and labels.json
The page feeds a line 120 px high (white padded 16 px each side, ink = 1) and reads the classes left to right."""
import warnings,logging,json,os
warnings.filterwarnings('ignore'); logging.disable(logging.WARNING)
import torch
from kraken.models import load_models
os.makedirs('../models',exist_ok=True); L={}
class W(torch.nn.Module):
    def __init__(s,n): super().__init__(); s.n=n
    def forward(s,x): return s.n(x,None)[0][:,:,0,:]          # (1, classes, steps)
for name in ('serto_ocr','serto_ocr_signs'):
    M=load_models(name+'.mlmodel')[0]; w=W(M.nn.eval()).eval()
    lab=['']*(M.codec.max_label+1)
    for k,v in M.codec.c2l.items(): lab[int(v[0])]=k
    L[name]=lab
    torch.onnx.export(w,(torch.zeros(1,1,120,400),),f'../models/{name}.onnx',input_names=['x'],output_names=['y'],dynamic_axes={'x':{3:'w'},'y':{2:'t'}},opset_version=17,dynamo=False)
    print(name,os.path.getsize(f'../models/{name}.onnx')//1000,'KB',len(lab),'classes')
json.dump(L,open('../models/labels.json','w'),ensure_ascii=False)
