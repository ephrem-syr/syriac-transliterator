"""Correction page for the drafted lines -> work/review/correct.html (one file, works offline)"""
import json,base64,difflib
from common import consonants
D=json.load(open('work/review/drafts.json')); b64=lambda p:base64.b64encode(open(p,'rb').read()).decode()
BOOK={'fanqitho':'Fanqitho','india':'Order of the Divine Liturgy (India)','madedono':'Madedono','mass':'Syriac Mass','missale':'Missale','west':'Western US liturgy'}
def fix(t):  # a slanted Alaph is often read as an opening bracket
    t=t.replace('\u0742','\u0323')  # softening dot: written with the plain dot below
    return (t if ')' in t else t.replace('(','ܐ')).strip()
L=[]
for k,v in D.items():
    a,b=fix(v['old']).split(),fix(v['signs']).split(); alt=[]
    ca,cb=[consonants(x) for x in a],[consonants(x) for x in b]
    for op,i,j,m,n in difflib.SequenceMatcher(None,ca,cb,autojunk=False).get_opcodes():
        if op!='equal': alt.append([' '.join(a[i:j]),' '.join(b[m:n])])
    stem=k.rsplit('_',1)[0]; key=next(x for x in BOOK if stem.startswith(x))
    L.append(dict(id=k,book=BOOK[key],draft=' '.join(a),alt=alt,img='data:image/png;base64,'+b64(f'work/review/{k}.png')))
H=open('review_page.html').read().replace('__FONT__',b64('../fonts/SertoMardin.otf')).replace('__LINES__',json.dumps(L,ensure_ascii=False))
open('work/review/correct.html','w').write(H); print(len(L),'lines,',sum(bool(l['alt']) for l in L),'with doubtful words,',len(H)//1024,'KB')
