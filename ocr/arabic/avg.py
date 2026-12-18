import sys,os;sys.path.insert(0,'/private/tmp/claude-501/s/315233497950/scratchpad/tools')
argv=sys.argv[1:]; sys.argv=['x','1','1','x']
exec(open('/private/tmp/claude-501/s/315233497950/scratchpad/tools/ft.py').read().split('if __name__')[0])
def load(fs):
    sd=[torch.load(f) for f in fs]; return {k:sum(s[k] for s in sd)/len(sd) for k in sd[0]}
net=model().to(dev)
for spec in argv:
    fs=spec.split('+'); net.load_state_dict(load(fs)); r=check(net); print(spec.replace('/private/tmp/claude-501/s/315233497950/scratchpad/ck/',''),r,flush=True)
    if os.environ.get('SAVE'): torch.save(net.state_dict(),os.environ['SAVE'])
