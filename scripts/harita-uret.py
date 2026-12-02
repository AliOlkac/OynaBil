import re, sys, json
src=open(sys.argv[1], encoding='utf-8').read()
cities=re.findall(r'"plateNumber":\s*(\d+),\s*"name":\s*"([^"]+)",\s*"path":\s*"([^"]+)"', src)
print(len(cities), 'il', file=sys.stderr)
REG={
 'marmara':[34,22,39,59,17,10,16,77,41,54,11],
 'ege':[35,45,9,20,48,64,43,3],
 'akdeniz':[7,15,32,33,1,80,31,46],
 'ic-anadolu':[6,42,26,18,71,40,50,68,51,70,38,66,58],
 'karadeniz':[14,81,67,74,78,37,57,19,55,5,60,52,28,61,29,69,53,8],
 'dogu-anadolu':[25,24,36,75,76,4,65,30,13,49,12,62,23,44],
 'guneydogu':[27,79,2,63,21,47,72,56,73],
}
assert sorted(sum(REG.values(),[]))==list(range(1,82))
by={int(p):d for p,_,d in cities}
assert len(by)==81
cmds=set(re.findall(r'[A-Za-z]', ''.join(by.values())))
print('komutlar', cmds, file=sys.stderr)
def rnd(d): return re.sub(r'-?\d+\.\d+', lambda m: ('%.1f'%float(m.group())).rstrip('0').rstrip('.'), d).replace(' ,',',').replace(', ',',')
allpts=[]; out={}; centers={}
for r,plates in REG.items():
    ds=[rnd(by[p]) for p in plates]
    pts=[]
    for d in ds:
        nums=[float(x) for x in re.findall(r'-?\d+(?:\.\d+)?', d)]
        pts+=list(zip(nums[0::2],nums[1::2]))
    allpts+=pts
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
    centers[r]=[round((min(xs)+max(xs))/2,1), round((min(ys)+max(ys))/2,1)]
    out[r]=' '.join(ds)
xs=[p[0] for p in allpts]; ys=[p[1] for p in allpts]
view=[round(min(xs)-12), round(min(ys)-12), round(max(xs)-min(xs)+24), round(max(ys)-min(ys)+24)]
print('view', view, 'centers', centers, 'bytes', sum(len(v) for v in out.values()), file=sys.stderr)
ts='''/**
 * Türkiye haritası: yedi coğrafi bölgenin çizim yolları. scripts ile üretilmiştir; elle düzenlenmez.
 * İl sınırları turkey-map-react paketinden (MIT, © 2020 Erdi Gökçe) alınmış, bölgelere göre gruplanmıştır.
 */
export const MAP_VIEW = { x: %d, y: %d, w: %d, h: %d } as const;

/** Bölge kimliği -> o bölgenin illerinin birleşik yolu. */
export const REGION_PATHS: Record<string, string> = %s;

/** Bölge kimliği -> bölgenin kabaca ortası (etiket ve kale için başlangıç noktası). */
export const REGION_BOX_CENTER: Record<string, [number, number]> = %s;
''' % (view[0],view[1],view[2],view[3], json.dumps(out, indent=2), json.dumps(centers))
open(sys.argv[2],'w',encoding='utf-8').write(ts)
