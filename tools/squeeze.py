"""python tools/squeeze.py <game folder>: packs every model in src/assets tighter, without changing anything in it. Needs `pip install zopfli`.
Run it after shrink.py and lod.mjs. Files that are already as small as they get stay as they are. Without it the page is about 3 MB larger."""
import sys,gzip,os,zopfli.gzip as z
from concurrent.futures import ProcessPoolExecutor as P
D=sys.argv[1]+'/src/assets'
def squeeze(n):
    was=open(f'{D}/{n}','rb').read(); data=gzip.decompress(was); now=z.compress(data,numiterations=5); assert gzip.decompress(now)==data
    if len(now)<len(was): open(f'{D}/{n}','wb').write(now)
    return len(was),min(len(was),len(now))
if __name__=='__main__':
    with P() as p: r=list(p.map(squeeze,[n for n in os.listdir(D) if n.endswith('.gz')]))
    print('before',sum(a for a,_ in r),'after',sum(b for _,b in r))
