"""Fine-tune PaddleOCR's Arabic reader on synthetic lines: python ft.py STEPS LR OUT"""
import sys,os,glob,math,random,time,re,json
import numpy as np, torch, torch.nn as nn, yaml
from PIL import Image
S='/private/tmp/claude-501/s/315233497950/scratchpad'; sys.path.insert(0,S+'/tools')
from cer import lev, norm
STEPS,LR,OUT=int(sys.argv[1]),float(sys.argv[2]),sys.argv[3]
BS=int(os.environ.get('BS',16)); dev='mps'
d=yaml.safe_load(open(S+'/pp/rec5.yml')); chars=['']+d['PostProcess']['character_dict']+[' ']; C2I={c:i for i,c in enumerate(chars) if i}
MARKS=[i for i,c in enumerate(chars) if re.match('[\u064B-\u0652\u0670\u0640]',c)]
def model():
    net=torch.load(S+'/pp/rec5_torch.pt',weights_only=False)
    net._modules['Softmax/2']=nn.Identity()            # logits out
    for k,v in list(net.named_buffers()):
        if k.startswith('initializers.') and v.numel()>16:
            m=net.get_submodule(k.rsplit('.',1)[0]); n=k.rsplit('.',1)[1]; del m._buffers[n]; m.register_parameter(n,nn.Parameter(v.clone()))
    return net
def prep(g):            # grey uint8 (48,W) -> normalised 3 channels
    a=g.astype(np.float32)/255.; a=(a-.5)/.5; return np.repeat(a[None],3,0)
def padded(g):          # one real line, padded with white to a bucket width (few shapes for the GPU)
    W=next((b for b in (512,768,1024,1536,2048) if b>=g.shape[1]),g.shape[1]); x=np.full((1,3,48,W),1.0,np.float32); x[0,:,:,:g.shape[1]]=prep(g); return torch.from_numpy(x)
# ---- real lines for checking
TT=dict(l.rstrip('\n').split('|') for l in open(S+'/text_truth.txt'))
DT={k:''.join(v['nums']) for k,v in json.load(open(S+'/truth.json'))['digits'].items()}
def real(k,xs=1.0):
    im=Image.open(f'{S}/ln/{k}.png').convert('L'); return np.asarray(im.resize((max(16,round(im.width*xs)),48),Image.BILINEAR))
REALT={k:real(k) for k in TT}; REALD={k:real(k) for k in DT if k not in TT}
NUM=re.compile(r'[0-9\u0660-\u0669\u06f0-\u06f9]+(?:[/:.,\-\u2013\u060c][0-9\u0660-\u0669\u06f0-\u06f9]+)*')
def logical(t): return NUM.sub(lambda m:m.group(0)[::-1], t[::-1])
def decode(lp):
    p=lp.exp(); p[:,0]+=p[:,MARKS].sum(1); p[:,MARKS]=0; ids=p.argmax(1).tolist(); o=[]; prev=0
    for i in ids:
        if i!=prev and i: o.append(chars[i])
        prev=i
    return ''.join(o)
@torch.no_grad()
def check(net):
    net.eval(); r={}
    for name,keys in [('dev',[k for k in TT if k<'p16']),('held',[k for k in TT if k>='p16'])]:
        e=n=we=wn=0
        for k in keys:
            x=padded(REALT[k]).to(dev); o=norm(logical(decode(net(x)[0].log_softmax(-1).cpu())))
            t=norm(TT[k]); e+=lev(o,t); n+=len(t); we+=lev(o.split(),t.split()); wn+=len(t.split())
        r[name]=(round(100*e/n,2),round(100*we/wn,1))
    e=n=0
    for k,g in REALD.items():
        x=padded(g).to(dev); o=re.sub('[^٠-٩]','',decode(net(x)[0].log_softmax(-1).cpu())); t=re.sub('[^0-9]','',DT[k])
        tt=''.join('٠١٢٣٤٥٦٧٨٩'[int(c)] for c in t); e+=lev(sorted(o),sorted(tt)); n+=len(tt)
    r['digits']=round(100*e/max(1,n),1); net.train(); torch.mps.empty_cache(); return r
# ---- synthetic data
def files(d): return sorted(glob.glob(d+'/*.png'))
class DS(torch.utils.data.Dataset):
    def __init__(s,fs,aug): s.fs=fs; s.aug=aug
    def __len__(s): return len(s.fs)
    def __getitem__(s,i):
        f=s.fs[i]; im=Image.open(f).convert('L'); lab=[C2I[c] for c in open(f[:-4]+'.gt.txt').read() if c in C2I]
        xs=random.choice([1.0,1.0,random.uniform(.85,1.2)]) if s.aug else 1.0
        xs=min(xs,2040/im.width)
        if xs!=1.0: im=im.resize((max(16,round(im.width*xs)),48),Image.BILINEAR)
        return np.asarray(im),lab
def collate(b):
    W=max(g.shape[1] for g,_ in b); W=next(b for b in (512,768,1024,1536,2048) if b>=W); x=np.full((len(b),3,48,W),1.0,np.float32)
    for j,(g,_) in enumerate(b): x[j,:,:,:g.shape[1]]=prep(g)
    lab=[l for _,l in b]; return torch.from_numpy(x),torch.tensor(sum(lab,[])),torch.tensor([len(l) for l in lab])
class Bucket(torch.utils.data.Sampler):     # batches of similar width
    def __init__(s,ds): s.w=[Image.open(f).width for f in ds.fs]; s.ok=[i for i,w in enumerate(s.w) if w<=2040]; print(len(s.ok),'of',len(s.w),'lines fit',flush=True)
    def __iter__(s):
        ix=sorted(s.ok,key=lambda i:s.w[i]+random.random()*200); B=[ix[i:i+BS] for i in range(0,len(ix)-BS+1,BS)]; random.shuffle(B); return iter(B)
    def __len__(s): return len(s.ok)//BS
if __name__=='__main__':
    random.seed(1); torch.manual_seed(1)
    tr=DS(sum((files(S+'/'+d) for d in os.environ.get('DATA','synth/train').split('+')),[]),True)
    dl=torch.utils.data.DataLoader(tr,batch_sampler=Bucket(tr),collate_fn=collate,num_workers=6,persistent_workers=True,multiprocessing_context='fork')
    first=iter(dl)                                    # fork the workers before torch starts its threads
    net=model()
    if os.environ.get('INIT'): net.load_state_dict(torch.load(os.environ['INIT']))   # go on from an earlier fine-tuning
    net=net.to(dev); print('start',check(net),flush=True)
    opt=torch.optim.AdamW(net.parameters(),lr=LR,weight_decay=1e-4); ctc=nn.CTCLoss(blank=0,zero_infinity=True)
    sch=torch.optim.lr_scheduler.LambdaLR(opt,lambda s:min(1,(s+1)/300)*0.5*(1+math.cos(math.pi*min(s,STEPS)/STEPS)))
    step=0; t0=time.time(); L=[]; best=None; log=[]
    while step<STEPS:
        for x,y,yl in (first if step==0 else dl):
            x=x.to(dev); lp=net(x).log_softmax(-1).permute(1,0,2)        # T N C
            T=lp.shape[0]; loss=ctc(lp.cpu(),y,torch.full((x.shape[0],),T,dtype=torch.long),yl)
            opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(),5); opt.step(); sch.step(); step+=1; L.append(loss.item())
            if step%250==0: print(step,'loss %.3f'%np.mean(L[-250:]),'%.0fs'%(time.time()-t0),flush=True)
            if step%1000==0 or step==STEPS:
                r=check(net); log.append((step,r)); print(step,r,flush=True)
                torch.save(net.state_dict(),f'{OUT}_{step}.pt')
            if step>=STEPS: break
    json.dump(log,open(OUT+'_log.json','w'))
