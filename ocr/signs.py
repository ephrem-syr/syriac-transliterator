"""Draw each sign in each Serto font: which are missing, which look identical?"""
import os,subprocess,hashlib,io,collections
from PIL import Image
S=[('073C','ܼ'),('0323','̣'),('0738','ܸ'),('0739','ܹ'),('0325','̥'),('0331','̱'),('0748','݈'),('0747','݇'),('0742','݂'),('0740','݀'),('073F','ܿ'),('0304','̄'),('0735','ܵ'),('0308','̈'),('0741','݁'),('0307','̇'),('0701','܁'),('0702','܂'),('0700','܀'),('2671','♱'),('2670','♰'),('071E','ܞ')]
FD=os.path.expanduser('~/Library/Fonts/SyrCOM')
FONTS=['Jerusalem','JerusalemBold','Batnan','BatnanBold','Mardin','MardinBold','Kharput','Urhoy','UrhoyBold']
ENV={**os.environ,'LC_ALL':'en_US.UTF-8'}
if __name__=='__main__':
    for base in 'ܒܪܠ':
        rows=[]
        for n in FONTS:
            f=FD+n+'.otf'; G=collections.defaultdict(list); ims=[]; miss=[]
            for k,c in S:
                t=c if k in('0700','2671','2670','071E') else base+c
                a=['--font-file='+f,'--direction=rtl','--script=syrc']
                sh=subprocess.run(['hb-shape','--no-glyph-names',*a],input=t.encode(),capture_output=True,env=ENV).stdout.decode()
                if any(g.startswith('0=') for g in sh.strip('[]\n').split('|')): miss.append(k)
                png=subprocess.run(['hb-view',*a,'--font-size=90','--margin=20','-O','png'],input=t.encode(),capture_output=True,env=ENV).stdout
                im=Image.open(io.BytesIO(png)).convert('L'); G[hashlib.md5(im.tobytes()+str(im.size).encode()).hexdigest()].append(k); ims.append(im)
            print(base,n,'missing',miss,'identical',[v for v in G.values() if len(v)>1])
            rows.append(ims)
        c=Image.new('L',(len(S)*88,9*130),255)
        for y,r in enumerate(rows):
            for x,i in enumerate(r): i.thumbnail((86,128)); c.paste(i,(x*88,y*130))
        c.save(f'work/signs_{ord(base):x}.png')
