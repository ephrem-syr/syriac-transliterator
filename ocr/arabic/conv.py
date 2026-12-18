import torch, onnx, numpy as np, onnxruntime as ort, onnxsim
from onnx import version_converter
from onnx2torch import convert
S='/private/tmp/claude-501/s/315233497950/scratchpad'
m=version_converter.convert_version(onnx.load(S+'/pp/rec5.onnx'),13); m.ir_version=8
m,ok=onnxsim.simplify(m); print('simplified',ok,len(m.graph.node))
keep=[];n=0
for nd in m.graph.node:
    a=nd.attribute[0] if nd.op_type=='Constant' and len(nd.attribute)==1 else None
    if a is not None and a.name=='value' and len(a.t.dims)>=1 and np.prod(a.t.dims)>4:
        t=onnx.TensorProto(); t.CopyFrom(a.t); t.name=nd.output[0]; m.graph.initializer.append(t); n+=1
    else: keep.append(nd)
del m.graph.node[:]; m.graph.node.extend(keep); print('constants moved',n)
m=onnx.shape_inference.infer_shapes(m); onnx.checker.check_model(m); onnx.save(m,S+'/pp/rec5_op13.onnx')
print(sorted(set(nd.op_type for nd in m.graph.node)))
net=convert(m); net.eval()
so=ort.SessionOptions(); so.log_severity_level=3; R=ort.InferenceSession(S+'/pp/rec5.onnx',so)
for W in [400,1000]:
    x=np.random.rand(1,3,48,W).astype(np.float32)*2-1
    ref=R.run(None,{'x':x})[0]; out=net(torch.from_numpy(x)).detach().numpy()
    print(W, ref.shape, out.shape, float(np.abs(ref-out).max()))
nm=net.to('mps'); x=torch.rand(4,3,48,640).to('mps'); print('mps batch',nm(x).shape)
print('params',sum(p.numel() for p in net.parameters()), 'buffers', sum(b.numel() for b in net.buffers()))
torch.save(net.cpu(),S+'/pp/rec5_torch.pt')
