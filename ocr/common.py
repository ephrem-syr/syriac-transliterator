"""Shared text rules: one spelling for marks that look the same on the page."""
import re,difflib
import unicodedata as u
BGD=set('ܒܓܕܟܦܬ')
ORDER='݂̣̱̈̇݁̄'   # marks sorted in this order, vowels after
def canon(t):
    t=u.normalize('NFD',t)
    for a,b in {'‌':'','‍':'','\xa0':' ','ܖ':'ܪ','܂':'.','݈':'̱','̰':'̱','܆':'.','܁':'.', '\u073f':'\u0307','\u0740':'\u0307','\u073c':'\u0323','ܤ':'ܣ'}.items(): t=t.replace(a,b)
    t=re.sub('(ـ+)([\u0300-\u036f\u0730-\u074a]+)',r'\2\1',t); t=re.sub('ـ+','ـ',t)      # dash: one sign whatever its length, after the letter's marks
    t=re.sub('(?<![\u0710-\u072f\u0300-\u036f\u0730-\u074a])ـ|ـ(?![\u0710-\u072f])','',t)  # only between two letters
    out=[];i=0
    while i<len(t):
        b=t[i];i+=1;m=[]
        while i<len(t) and u.combining(t[i]): m.append(t[i]);i+=1
        # a single dot above/below: hard/soft dot on BGDKPT letters, plain dot elsewhere
        m=[{'̇':'݁','̣':'݂'}.get(c,c) if b in BGD else {'݁':'̇','݂':'̣'}.get(c,c) for c in m]
        m=sorted(set(m),key=lambda c:(ORDER.find(c) if c in ORDER else 99,c))
        out.append(b+''.join(m))
    return ' '.join(''.join(out).split())
def exact(t):
    """Like canon, but every sign that is drawn differently keeps its own code."""
    t=u.normalize('NFD',t)
    for a,b in {'\u200c':'','\u200d':'','\xa0':' ','\u0716':'\u072a','\u0330':'\u0331','\u0724':'\u0723'}.items(): t=t.replace(a,b)
    t=re.sub('(ـ+)([\u0300-\u036f\u0730-\u074a]+)',r'\2\1',t); t=re.sub('ـ+','ـ',t)
    t=re.sub('(?<![\u0710-\u072f\u0300-\u036f\u0730-\u074a])ـ|ـ(?![\u0710-\u072f])','',t)
    t=re.sub('[\u0300-\u036f\u0730-\u074a]+',lambda m:''.join(sorted(set(m[0]),key=lambda c:(ORDER.find(c) if c in ORDER else 99,c))),t)
    return ' '.join(t.split())
def consonants(t): return ' '.join(''.join(c if 'ܐ'<=c<='ܯ' else ' ' if c.isspace() else '' for c in u.normalize('NFD',t)).split())
def letters_marks(t): return ' '.join(''.join(c if 'ܐ'<=c<='ܯ' or u.combining(c) else ' ' if c.isspace() else '' for c in canon(t)).split())
def dashes(page,read):
    """connecting dashes: (on the page, read, read at the right place)"""
    def pos(t):
        L=[];D=set()
        for c in canon(t):
            if 'ܐ'<=c<='ܯ': L.append(c)
            elif c=='ـ': D.add(len(L)-1)
        return L,D
    (a,A),(b,B)=pos(page),pos(read); m={}
    for x,y,n in difflib.SequenceMatcher(None,a,b,False).get_matching_blocks(): m|={y+i:x+i for i in range(n)}
    return len(A),len(B),sum(m.get(y) in A for y in B if y in m)
def lev(a,b):
    p=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        q=[i]
        for j,y in enumerate(b,1): q.append(min(p[j]+1,q[-1]+1,p[j-1]+(x!=y)))
        p=q
    return p[-1]
