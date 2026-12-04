import argparse, json, os, re, shutil, subprocess, tempfile, zipfile
from pathlib import Path
import fitz
from PIL import Image, ImageOps
from docx import Document
from docx.shared import Inches, Pt
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from io import BytesIO

TOOLS={'pdf-word':('.pdf','.docx'),'word-pdf':('.doc,.docx','.pdf'),'image-word':('.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp','.docx'),'image-pdf':('.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp','.pdf'),'pdf-image':('.pdf','.zip'),'pdf-text':('.pdf','.txt'),'image-text':('.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp','.txt'),'excel-pdf':('.xls,.xlsx,.ods','.pdf'),'ppt-pdf':('.ppt,.pptx,.odp','.pdf'),'merge':('.pdf','.pdf'),'split':('.pdf','.zip'),'compress':('.pdf','.pdf'),'rotate':('.pdf','.pdf'),'extract':('.pdf','.pdf'),'reorder':('.pdf','.pdf')}
def command(args):
    p=subprocess.run(args,capture_output=True,text=True,timeout=300)
    if p.returncode: raise RuntimeError(p.stderr.strip() or p.stdout.strip() or 'External conversion failed')
    return p.stdout

def ocr(image):
    exe=shutil.which('tesseract')
    if not exe: raise RuntimeError('Install Tesseract OCR first (see README).')
    with tempfile.TemporaryDirectory() as t:
        f=Path(t)/'page.png'; image.convert('RGB').save(f)
        return command([exe,str(f),'stdout','-l','eng'])
def page_text(page, scan):
    text=page.get_text(sort=True)
    if scan and not text.strip():
        pix=page.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False)
        text=ocr(Image.frombytes('RGB',(pix.width,pix.height),pix.samples))
    return text

def add_text(doc,text):
    for line in text.splitlines():
        if line.strip(): doc.add_paragraph(line)
def visual_word(pages, out):
    d=Document()
    for i,(width,height,png) in enumerate(pages):
        sec=d.sections[0] if i==0 else d.add_section(WD_SECTION.NEW_PAGE)
        sec.page_width=Pt(width); sec.page_height=Pt(height)
        sec.left_margin=sec.right_margin=sec.top_margin=sec.bottom_margin=Pt(0)
        sec.header_distance=sec.footer_distance=Pt(0)
        para=d.add_paragraph(); para.alignment=WD_ALIGN_PARAGRAPH.CENTER
        fmt=para.paragraph_format; fmt.space_before=fmt.space_after=Pt(0); fmt.line_spacing=1
        # Leave a tiny allowance for Word's inline image baseline and section break.
        para.add_run().add_picture(BytesIO(png),width=Pt(width-1),height=Pt(height-3))
        for run in para.runs: run.font.size=Pt(1)
    d.save(out)

def editable_pdf(src, pdf, out, scan):
    try: from pdf2docx import Converter
    except ImportError as e: raise RuntimeError('Layout engine is missing. Run bash setup-converter.sh. No low-quality text fallback was used.') from e
    if any(not p.get_text().strip() for p in pdf):
        raise RuntimeError('This PDF contains pages without selectable text. Use OCR editable mode or visual replica mode instead.')
    c=Converter(str(src))
    try: c.convert(str(out), multi_processing=False, ignore_page_error=False)
    finally: c.close()
    if not out.exists(): raise RuntimeError('Layout conversion failed; no text-only fallback was created.')
    d=Document(out)
    if not any(p.text.strip() for p in d.paragraphs) and not any(cell.text.strip() for t in d.tables for row in t.rows for cell in row.cells):
        raise RuntimeError('The layout engine returned no editable text. Try OCR editable mode.')

def office(src,dst):
    exe=shutil.which('soffice') or shutil.which('libreoffice')
    if not exe and Path('/Applications/LibreOffice.app/Contents/MacOS/soffice').exists(): exe='/Applications/LibreOffice.app/Contents/MacOS/soffice'
    if not exe and os.name=='nt':
        p=Path(os.environ.get('ProgramFiles','C:/Program Files'))/'LibreOffice/program/soffice.exe'
        if p.exists(): exe=str(p)
    if not exe: raise RuntimeError('Install LibreOffice first (see README).')
    with tempfile.TemporaryDirectory() as t:
        root=Path(t); command([exe,'-env:UserInstallation='+ (root/'profile').as_uri(),'--headless','--convert-to','pdf','--outdir',t,str(src)])
        result=root/(src.stem+'.pdf')
        if not result.is_file(): raise RuntimeError('LibreOffice did not produce a PDF.')
        shutil.copyfile(result,dst)
def indices(spec,n):
    if not spec.strip(): raise ValueError('Enter page numbers, e.g. 3,1-2.')
    result=[]
    for token in spec.split(','):
        m=re.fullmatch(r'\s*(\d+)\s*(?:-\s*(\d+)\s*)?',token)
        if not m: raise ValueError('Invalid page selection: '+token)
        a=int(m[1]); b=int(m[2] or a)
        if min(a,b)<1 or max(a,b)>n: raise ValueError(f'Pages must be between 1 and {n}.')
        result.extend(i-1 for i in range(a,b+(1 if b>=a else -1),1 if b>=a else -1))
    return result

def convert(tool,sources,dst,scan=False,pages='',angle=90,mode='layout'):
    if tool not in TOOLS: raise ValueError('Unknown conversion')
    allowed,ext=TOOLS[tool]
    if not sources or any(not p.is_file() or p.suffix.lower() not in allowed.split(',') for p in sources): raise ValueError('Select supported input files.')
    if dst.suffix.lower()!=ext: raise ValueError('Incorrect output extension')
    if any(p.resolve()==dst.resolve() for p in sources): raise ValueError('Choose a different output path from the input.')
    if tool!='merge' and len(sources)!=1: raise ValueError('This operation accepts one file at a time.')
    src=sources[0]
    with tempfile.TemporaryDirectory(dir=dst.parent) as tmp:
        out=Path(tmp)/('output'+ext)
        if tool in ('word-pdf','excel-pdf','ppt-pdf'): office(src,out)
        elif tool.startswith('image-'):
            with Image.open(src) as raw:
                im=ImageOps.exif_transpose(raw).convert('RGB')
                if tool=='image-pdf': im.save(out,'PDF',resolution=150)
                elif tool=='image-text': out.write_text(ocr(im),encoding='utf-8')
                else:
                    if mode=='visual':
                        buf=BytesIO(); im.save(buf,format='PNG'); scale=min(1, 720/max(im.size)); visual_word([(im.width*scale,im.height*scale,buf.getvalue())],out)
                    else:
                        d=Document(); add_text(d,ocr(im)); d.save(out)
        elif tool=='merge':
            with fitz.open() as result:
                for p in sources:
                    with fitz.open(p) as pdf: result.insert_pdf(pdf)
                result.save(out)
        else:
            with fitz.open(src) as pdf:
                if pdf.needs_pass: raise ValueError('Password-protected PDF: unlock it first.')
                if tool=='pdf-word':
                    if mode=='visual':
                        visual_word(((p.rect.width,p.rect.height,p.get_pixmap(matrix=fitz.Matrix(3,3),alpha=False).tobytes('png')) for p in pdf),out)
                    elif mode=='ocr':
                        d=Document()
                        for i,p in enumerate(pdf):
                            if i: d.add_page_break()
                            add_text(d,page_text(p,True))
                        d.save(out)
                    else: editable_pdf(src,pdf,out,scan)
                elif tool=='pdf-text': out.write_text('\n\n'.join(page_text(p,scan) for p in pdf),encoding='utf-8')
                elif tool in ('pdf-image','split'):
                    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
                        for i,p in enumerate(pdf,1):
                            if tool=='pdf-image': z.writestr(f'page-{i:04}.png',p.get_pixmap(matrix=fitz.Matrix(2,2)).tobytes('png'))
                            else:
                                with fitz.open() as single: single.insert_pdf(pdf,from_page=i-1,to_page=i-1); z.writestr(f'page-{i:04}.pdf',single.tobytes())
                elif tool=='compress': pdf.save(out,garbage=4,deflate=True)
                elif tool=='rotate':
                    for i in indices(pages,len(pdf)) if pages.strip() else range(len(pdf)): pdf[i].set_rotation((pdf[i].rotation+angle)%360)
                    pdf.save(out)
                elif tool in ('extract','reorder'):
                    order=indices(pages,len(pdf))
                    if tool=='reorder' and sorted(order)!=list(range(len(pdf))): raise ValueError('Reorder must include every page exactly once.')
                    pdf.select(order); pdf.save(out)
        if not out.is_file() or not out.stat().st_size: raise RuntimeError('No output generated.')
        os.replace(out,dst)
if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--tool',required=True); p.add_argument('--output',required=True); p.add_argument('--scan',action='store_true'); p.add_argument('--mode',choices=['layout','visual','ocr'],default='layout'); p.add_argument('--pages',default=''); p.add_argument('--angle',type=int,choices=[90,180,270],default=90); p.add_argument('inputs',nargs='+'); a=p.parse_args()
    try: convert(a.tool,[Path(x).resolve() for x in a.inputs],Path(a.output).resolve(),a.scan,a.pages,a.angle,a.mode); print(json.dumps({'ok':True}))
    except Exception as e: print(str(e),file=__import__('sys').stderr); raise SystemExit(1)
