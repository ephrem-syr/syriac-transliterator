import sys, json, re
S='/private/tmp/claude-501/s/315233497950/scratchpad'
TT=dict(l.rstrip('\n').split('|') for l in open(S+'/text_truth.txt'))
def norm(t):
    t=re.sub(r'[\u064B-\u0652\u0670\u0640\u200e\u200f\u202a-\u202e]','',t)
    t=t.translate(str.maketrans('یکۀ»','يكه،'))
    t=re.sub(r'[0-9\u0660-\u0669\u06f0-\u06f9/\-–]','',t)   # digits scored separately
    return re.sub(r'\s+',' ',t).strip()
def lev(a,b):
    p=list(range(len(b)+1))
    for i,ca in enumerate(a,1):
        c=[i]
        for j,cb in enumerate(b,1): c.append(min(p[j]+1,c[j-1]+1,p[j-1]+(ca!=cb)))
        p=c
    return p[-1]
def cer(get):
    e=n=0; we=wn=0
    for k,t in TT.items():
        g=norm(get(k+'.png')); t=norm(t); e+=lev(g,t); n+=len(t)
        tw=t.split(); gw=g.split(); we+=lev(gw,tw); wn+=len(tw)
    return 100*e/n, 100*we/wn
