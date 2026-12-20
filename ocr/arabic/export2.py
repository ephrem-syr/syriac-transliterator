import sys,torch,numpy as np,onnxruntime as ort,onnx,os
from onnx import numpy_helper
sys.argv=['x','1','1','x']; exec(open('/private/tmp/claude-501/s/315233497950/scratchpad/tools/ft.py').read().split('if __name__')[0].replace("REALT={k:real(k) for k in TT}; REALD={k:real(k) for k in DT if k not in TT}","REALT={};REALD={}"))
# CKS: the checkpoints to average, e.g. ck/d_2000.pt+ck/d_3000.pt (default: run c, steps 5000-8000)
CKS=os.environ.get('CKS') or '+'.join(f'ck/c_{k}.pt' for k in range(5000,9000,1000))
sd=[torch.load(S+'/'+f,map_location='cpu') for f in CKS.split('+')]; avg={k:sum(s[k] for s in sd)/len(sd) for k in sd[0]}
_b=model(); base={k:v.detach() for k,v in _b.named_parameters()}
sd0=sd[0]; avg={k:(v if k in base else sd0[k]) for k,v in avg.items()}
m=onnx.load(S+'/pp/rec5_op13.onnx'); inits=list(m.graph.initializer); arrs=[numpy_helper.to_array(i) for i in inits]
used=set(); n=0; skipped=0
for k,v in base.items():
    if k not in avg or torch.equal(avg[k],v): skipped+=1; continue      # unchanged tensors need no write-back
    a=v.numpy(); hit=[j for j,b in enumerate(arrs) if j not in used and b.shape==a.shape and np.array_equal(b,a)]
    if not hit:
        hit=[j for j,b in enumerate(arrs) if j not in used and b.size==a.size and np.array_equal(b.reshape(-1),a.reshape(-1))]
    tr=False
    if not hit and a.ndim==2:
        hit=[j for j,b in enumerate(arrs) if j not in used and b.shape==a.T.shape and np.array_equal(b,a.T)]; tr=True
    assert hit, k
    j=hit[0]; used.add(j); nv=avg[k].numpy(); nv=nv.T if tr else nv; new=nv.reshape(arrs[j].shape).astype(arrs[j].dtype)
    inits[j].CopyFrom(numpy_helper.from_array(new,inits[j].name)); n+=1
print('written',n,'unchanged',skipped)
out=S+'/pp/rec_ft.onnx'; onnx.save(m,out)
# the torch model ends in logits; ONNX graph keeps its softmax
net=model(); net.load_state_dict(avg); net.eval()
so=ort.SessionOptions(); so.log_severity_level=3; R=ort.InferenceSession(out,so)
for Wd in [400,1337,2100]:
    x=np.random.rand(1,3,48,Wd).astype(np.float32)*2-1
    with torch.no_grad(): ref=net(torch.from_numpy(x)).softmax(-1).numpy()
    o=R.run(None,{'x':x})[0]; print(Wd,o.shape,float(np.abs(o-ref).max()))
print(os.path.getsize(out)/1e6,'MB')
