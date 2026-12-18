"""How well is each sign read, and what is it confused with?  python score_signs.py MODEL FOLDER"""
import sys,re,collections,difflib
from common import exact,lev,consonants
NAMES={'ܼ':'slanted dot below','̣':'round dot below','ܸ':'two dots below','ܹ':'two slanted dots below','̥':'ring below','̱':'line below','݈':'slanted line below','݂':'soft dot','݀':'dot upper left','̄':'line above','ܵ':'two slanted dots above','̈':'seyame','݁':'hard dot','̇':'dot above','ܲ':'dot above and below','ܿ':'slanted dot above','ـ':'dash',
 '܁':'high stop','܂':'low stop','.':'full stop','܃':'high colon',':':'colon','܀':'four dots','♱':'open cross','♰':'solid cross','ܞ':'yodh-he sign'}
def tokens(t):  # (base, set of marks); spaces dropped
    return [(m[0][0],set(m[0][1:])) for m in re.finditer('[^̀-ͯܰ-݊ـ\\s][̀-ͯܰ-݊ـ]*',t)]
def score(pairs):
    on=collections.Counter();ok=collections.Counter();extra=collections.Counter();conf=collections.defaultdict(collections.Counter)
    e=n=ec=nc=0
    for g,h in pairs:
        g,h=exact(g),exact(h); e+=lev(g,h);n+=len(g); ec+=lev(consonants(g),consonants(h)); nc+=len(consonants(g))
        A,B=tokens(g),tokens(h)
        for op,i,i2,j,j2 in difflib.SequenceMatcher(None,[a[0] for a in A],[b[0] for b in B],False).get_opcodes():
            for k in range(max(i2-i,j2-j)):
                a=A[i+k] if i+k<i2 else ('',set()); b=B[j+k] if j+k<j2 else ('',set())
                P=a[1]|({a[0]} if a[0] in NAMES else set()); Q=b[1]|({b[0]} if b[0] in NAMES else set())
                on.update(P); ok.update(P&Q); extra.update(Q-P)
                for x in P-Q: conf[x].update(Q-P or {'nothing'})
    print(f'all signs wrong {e/n:.2%}, letters wrong {ec/nc:.2%}, {len(pairs)} lines')
    for s,nm in NAMES.items():
        if on[s]: print(f'U+{ord(s):04X} {nm:24} {on[s]:6} on page  {ok[s]/on[s]:7.2%} right  {extra[s]:4} extra   ',', '.join(f'{NAMES.get(k,f"U+{ord(k[0]):04X}" if k!="nothing" else k)} {v}' for k,v in conf[s].most_common(3)))
if __name__=='__main__':
    import glob,io,contextlib
    sys.argv=['x',sys.argv[1],sys.argv[2]]; b=io.StringIO()
    with contextlib.redirect_stdout(b): import evaluate
    score([(open(f).read(),evaluate.read(f[:-7]+'.png')) for f in evaluate.files])
