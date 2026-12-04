"""Read-only evidence and constrained formatting repairs. No AI-provided text is written."""
import sys,json,re
from pathlib import Path
import fitz
from docx import Document
from docx.shared import Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH

def collect(src,dst):
    d=Document(dst); pages=[]
    if Path(src).suffix.lower()=='.pdf':
        with fitz.open(src) as pdf:
            for p in pdf:
                blocks=[]
                for b in p.get_text('dict')['blocks']:
                    if b['type']!=0: continue
                    for l in b['lines']:
                        blocks.append({'bbox':l['bbox'],'spans':[{k:s[k] for k in ('text','font','size','flags','color','bbox')} for s in l['spans']]})
                pages.append({'page':p.number+1,'width':p.rect.width,'height':p.rect.height,'lines':blocks})
    else:
        from PIL import Image
        import subprocess
        with Image.open(src) as im: w,h=im.size
        r=subprocess.run(['tesseract',src,'stdout','-l','eng','tsv'],capture_output=True,text=True,check=True,timeout=120)
        pages=[{'width_px':w,'height_px':h,'ocr_tsv':r.stdout}]
    paras=[{'id':i,'text':p.text,'alignment':str(p.alignment),'runs':[{'text':r.text,'font':r.font.name,'size':r.font.size.pt if r.font.size else None,'bold':r.bold,'italic':r.italic} for r in p.runs]} for i,p in enumerate(d.paragraphs)]
    return {'source_pages':pages,'converted_paragraphs':paras,'tables':[[[c.text for c in row.cells] for row in t.rows] for t in d.tables], 'images':len(d.inline_shapes)}

def apply(dst,plan):
    d=Document(dst); before=[p.text for p in d.paragraphs]; count=0
    align={'left':WD_ALIGN_PARAGRAPH.LEFT,'center':WD_ALIGN_PARAGRAPH.CENTER,'right':WD_ALIGN_PARAGRAPH.RIGHT,'justify':WD_ALIGN_PARAGRAPH.JUSTIFY}
    for change in plan.get('changes',[])[:300]:
        if not isinstance(change,dict): continue
        i=change.get('id'); a=change.get('alignment')
        if type(i)!=int or not 0<=i<len(d.paragraphs): continue
        p=d.paragraphs[i]
        if not p.text.strip() or p.text!=change.get('expected_text'): continue
        if isinstance(a,str) and a in align: p.alignment=align[a]; count+=1
        for key in ('space_before','space_after'):
            v=change.get(key)
            if type(v) in (int,float) and 0<=v<=36: setattr(p.paragraph_format,key,Pt(v)); count+=1
    assert before==[p.text for p in d.paragraphs]
    if count:
        tmp=Path(dst).with_suffix('.repair.docx'); d.save(tmp); tmp.replace(dst)
    return {'applied':count}
if __name__=='__main__':
    if sys.argv[1]=='inspect': print(json.dumps(collect(sys.argv[2],sys.argv[3]),ensure_ascii=False))
    else: print(json.dumps(apply(sys.argv[2],json.loads(Path(sys.argv[3]).read_text()))))
