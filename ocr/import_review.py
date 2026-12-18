"""python import_review.py serto-corrections.json -> work/reviewed/{train,test}: checked lines only.
Whole pages are held back as a test, so no page is in both."""
import sys,json,shutil,os
from common import exact
HOLD=('fanqitho3-328','fanqitho6-204','madedono-320','india-080','west-058','mass-22','missale-180')
o=json.load(open(sys.argv[1])); n={'train':0,'test':0}
# only lines marked checked (Enter); edited but unmarked lines are left out
shutil.rmtree('work/reviewed',ignore_errors=True)
for d in n: os.makedirs(f'work/reviewed/{d}')
for k,v in o.items():
    if v['state']!='ok' or not v['text'].strip() or not os.path.exists(f'work/review/{k}.png'): continue
    d='test' if k.startswith(HOLD) else 'train'; n[d]+=1
    shutil.copy(f'work/review/{k}.png',f'work/reviewed/{d}/'); open(f'work/reviewed/{d}/{k}.gt.txt','w').write(exact(v['text'].replace('\u0742','\u0323')))
print(n)
