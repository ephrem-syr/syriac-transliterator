"""Fine-tune a Kraken model on generated lines (Apple GPU): python train.py START OUT EPOCHS [LR] [MAXLINES]
Own loop because Kraken's trainer hangs on the Apple GPU with lines of mixed length."""
import sys,os,glob,time,math,random,warnings,logging
warnings.filterwarnings('ignore'); logging.disable(logging.WARNING)
import numpy as np, torch
from multiprocessing import get_context
from kraken.models import load_models
from kraken.lib.dataset import ImageInputTransforms
from kraken.lib.functional_im_transforms import text_reorder
from PIL import Image
from common import *
start,out,E=sys.argv[1],sys.argv[2],int(sys.argv[3]); LR=float(sys.argv[4]) if len(sys.argv)>4 else 5e-4; MAX=int(sys.argv[5]) if len(sys.argv)>5 else None
BS=16; tf=ImageInputTransforms(1,120,0,1,(16,0),valid_norm=False)
def one(f):
    torch.set_num_threads(1)
    return (tf(Image.open(f[:-7]+'.png'))[0].numpy()*255).round().astype('uint8'), open(f).read()
def data(d,n=None):
    with get_context('fork').Pool(8) as p: return p.map(one,sorted(glob.glob(d+'/*.gt.txt'))[:n],50)
def batches(D,shuffle):
    ix=sorted(range(len(D)),key=lambda i:D[i][0].shape[1]+(random.random()*60 if shuffle else 0)); B=[ix[i:i+BS] for i in range(0,len(ix),BS)]
    if shuffle: random.shuffle(B)
    for b in B:
        W=math.ceil(max(D[i][0].shape[1] for i in b)/64)*64; x=np.zeros((len(b),1,120,W),'uint8')
        for j,i in enumerate(b): a=D[i][0]; x[j,0,:,:a.shape[1]]=a
        yield b,torch.from_numpy(x).to('mps').float()/255
def run(net,x): y=net(x,None)[0]; return y.squeeze(2).permute(2,0,1)   # W N C
if __name__=='__main__':
    random.seed(1); torch.manual_seed(1); t=time.time(); tr=data(os.environ.get('TRAIN','work/train'),MAX); va=data(os.environ.get('VAL','work/val')); print(len(tr),'train',len(va),'validation lines loaded',round(time.time()-t),'s',flush=True)
    M=load_models(start)[0]; alphabet=set(''.join(x[1] for x in tr)); new=sorted(alphabet-set(''.join(M.codec.c2l)))
    if new:
        codec=M.codec.add_labels(new); M.add_codec(codec); M.resize_output(codec.max_label+1); print(len(new),'new signs added')
    enc=[M.codec.encode(text_reorder(x[1])).long() for x in tr]; dec={int(v[0]):k for k,v in M.codec.c2l.items()}
    net=M.nn.to('mps'); P=[p for p in net.parameters()]; opt=torch.optim.AdamW(P,LR,weight_decay=1e-4); steps=E*math.ceil(len(tr)/BS); k=0; best=9
    def val():
        net.eval(); e=n=ec=nc=0
        with torch.no_grad():
            for b,x in batches(va,False):
                g=run(net,x).argmax(2).cpu().numpy().T
                for i,q in zip(b,g):
                    h=''.join(dec[c] for p,c in zip([0,*q],q) if c and c!=p); r=text_reorder(va[i][1]); e+=lev(r,h); n+=len(r); h,r=consonants(h),consonants(r); ec+=lev(r,h); nc+=len(r)
        net.train(); return e/n,ec/nc
    net.train(); t=time.time(); tot=[]
    for ep in range(E):
        for b,x in batches(tr,True):
            k+=1; f=min(1,k/300)*(.02+.98*(1+math.cos(math.pi*k/steps))/2)
            for g in opt.param_groups: g['lr']=LR*f
            lp=run(net,x).log_softmax(2).cpu(); T=[enc[i] for i in b]
            l=torch.nn.functional.ctc_loss(lp,torch.cat(T),torch.full((len(b),),lp.shape[0]),torch.tensor([len(q) for q in T]),zero_infinity=True)
            opt.zero_grad(); l.backward(); torch.nn.utils.clip_grad_norm_(P,1.); opt.step(); tot.append(l.item())
            if k%100==0: print(f'epoch {ep+1} step {k}/{steps} loss {np.mean(tot[-100:]):.3f}  {(time.time()-t)/60:.1f} min',flush=True)
        c,cc=val(); print(f'== epoch {ep+1}: validation errors, all signs {c:.2%}, consonants {cc:.2%}',flush=True)
        if c<best:
            best=c; net.cpu(); M.eval(); M.save_model(out); net.to('mps'); net.train(); print('saved',out,flush=True)
