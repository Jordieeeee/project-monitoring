"""Bounded local text extraction. No macros, formulas, external URLs or generative service."""
import sys, os, json, re, zipfile, subprocess, xml.etree.ElementTree as ET
from pathlib import Path
MAX_TEXT = 24000
MAX_XML = 8 * 1024 * 1024
try:
    import resource
except ImportError:
    # Windows has no POSIX resource limits. Running PDF/OCR tools on uploaded
    # content without a CPU/file/memory bound is not an accepted posture, so
    # refuse cleanly (manual descriptions still work) instead of crashing with
    # a traceback the caller cannot tell apart from a broken install.
    print(json.dumps({'text': '', 'source': '', 'partial': False, 'error':
        'Automatic descriptions are not available on this server operating system. Add a manual description.'}))
    sys.exit(0)
# Apply CPU/file limits to this process and child tools. AS is supported on Linux;
# macOS does not consistently enforce address-space limits.
resource.setrlimit(resource.RLIMIT_CPU, (75, 75))
resource.setrlimit(resource.RLIMIT_FSIZE, (40 * 1024 * 1024, 40 * 1024 * 1024))
if sys.platform.startswith('linux'):
    resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
file, mime = Path(sys.argv[1]), sys.argv[2]
partial = False
source = ''
def tool(variable):
    value = os.environ.get(variable, '')
    if not value or not Path(value).is_absolute() or not Path(value).is_file():
        raise ValueError('Local extraction tool needs configuration.')
    return value

def run(executable, args):
    result = subprocess.run([executable, *args], check=True, timeout=25, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            env={**os.environ, 'OMP_THREAD_LIMIT':'1'}, cwd=file.parent)
    if len(result.stdout) > 256000:
        raise ValueError('Extracted text exceeded inspection limits.')
    return result.stdout.decode('utf-8', errors='replace')

def xml(z, name):
    info = z.getinfo(name)
    if info.file_size > MAX_XML or (info.compress_size and info.file_size / info.compress_size > 200):
        raise ValueError('Office content exceeded inspection limits.')
    raw = z.read(name)
    if re.search(br'<!\s*(DOCTYPE|ENTITY)', raw.replace(b'\x00', b''), re.I):
        raise ValueError('Unsafe XML declaration.')
    return ET.fromstring(raw)

try:
    if mime == 'application/pdf':
        # 10-page bound is reported alongside every generated description.
        text = run(tool('DOCUMENT_PDFTOTEXT'), ['-f','1','-l','10','-layout','-enc','UTF-8',str(file),'-'])
        source = 'PDF text, first 10 pages at most'
        if len(re.sub(r'\W','',text)) < 40:
            run(tool('DOCUMENT_PDFTOPPM'), ['-f','1','-l','3','-scale-to','2000','-png',str(file),str(file.parent/'page')])
            text = '\n'.join(run(tool('DOCUMENT_TESSERACT'), [str(image),'stdout','-l','eng','--psm','3']) for image in sorted(file.parent.glob('page-*.png')))
            source = 'PDF OCR, first 3 pages at most; verify recognition'
        partial = True
    elif mime.startswith('image/'):
        # Header dimension probe before the decoder prevents oversized raster allocation.
        data = file.read_bytes()
        width = height = 0
        if data.startswith(b'\x89PNG'):
            width, height = int.from_bytes(data[16:20],'big'), int.from_bytes(data[20:24],'big')
        elif data[:2] == b'\xff\xd8':
            i=2
            while i+9 < len(data):
                if data[i] != 255: i+=1; continue
                marker=data[i+1]; i+=2
                if marker in (0xD8,0xD9) or 0xD0 <= marker <= 0xD7: continue
                length=int.from_bytes(data[i:i+2],'big')
                if length < 2: break
                if marker in (0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF):
                    height=int.from_bytes(data[i+3:i+5],'big'); width=int.from_bytes(data[i+5:i+7],'big'); break
                i+=length
        elif data[:4] == b'RIFF' and data[8:12] == b'WEBP':
            kind=data[12:16]
            if kind == b'VP8X': width=1+int.from_bytes(data[24:27],'little'); height=1+int.from_bytes(data[27:30],'little')
            elif kind == b'VP8 ' and data[23:26] == b'\x9d\x01\x2a': width=int.from_bytes(data[26:28],'little') & 16383; height=int.from_bytes(data[28:30],'little') & 16383
            elif kind == b'VP8L' and data[20] == 47:
                bits=int.from_bytes(data[21:25],'little'); width=1+(bits & 16383); height=1+((bits >> 14)&16383)
        if not width or not height or width*height > 20000000 or max(width,height)>12000:
            raise ValueError('Image dimensions exceeded OCR limits.')
        text = run(tool('DOCUMENT_TESSERACT'), [str(file),'stdout','-l','eng','--psm','3'])
        source='Image OCR; verify recognition'
    elif mime in ('application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'):
        with zipfile.ZipFile(file) as z:
            infos=z.infolist()
            if len(infos)>2000 or sum(i.file_size for i in infos)>32*1024*1024 or any(i.flag_bits & 1 for i in infos):
                raise ValueError('Office package exceeded inspection limits.')
            if 'wordprocessingml' in mime:
                ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
                doc=xml(z,'word/document.xml')
                text='\n'.join(''.join(p.itertext()) if not p.findall('.//w:t',ns) else ' '.join(t.text or '' for t in p.findall('.//w:t',ns)) for p in doc.findall('.//w:p',ns))
                source='DOCX paragraph text'
            else:
                ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
                strings=[]
                if 'xl/sharedStrings.xml' in z.namelist():
                    strings=[''.join(t.text or '' for t in item.findall('.//s:t',ns)) for item in xml(z,'xl/sharedStrings.xml').findall('s:si',ns)]
                lines=[]
                wb=xml(z,'xl/workbook.xml')
                names=[s.attrib.get('name','') for s in wb.findall('s:sheets/s:sheet',ns)]
                # Workbook order is resolved through relationships, rather than assuming sheet file numbers.
                relationships=xml(z,'xl/_rels/workbook.xml.rels')
                targets={r.attrib['Id']:r.attrib.get('Target','') for r in relationships}
                sheets=wb.findall('s:sheets/s:sheet',ns)
                for sheet,name in list(zip(sheets,names))[:5]:
                    target=targets.get(sheet.attrib.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id',''),'')
                    member=target.lstrip('/') if target.startswith('/') else 'xl/'+target
                    if '..' in member.split('/') or not member.startswith('xl/worksheets/'): continue
                    lines.append('Worksheet: '+name)
                    rows=xml(z,member).findall('s:sheetData/s:row',ns)
                    for row in rows[:200]:
                        values=[]
                        for cell in row.findall('s:c',ns)[:20]:
                            value=cell.find('s:v',ns); value=value.text or '' if value is not None else ''
                            if cell.attrib.get('t')=='s': value=strings[int(value)] if value.isdigit() and int(value)<len(strings) else ''
                            if cell.attrib.get('t')=='inlineStr': value=''.join(t.text or '' for t in cell.findall('.//s:t',ns))
                            if value: values.append(value[:300])
                        if values: lines.append(' | '.join(values))
                text='\n'.join(lines); partial=True
                source='XLSX displayed/cached values, first 5 sheets and 200 rows per sheet at most; formulas not executed'
    else:
        raise ValueError('Unsupported description format.')
    if len(text)>MAX_TEXT: partial=True
    print(json.dumps({'text':text[:MAX_TEXT],'source':source,'partial':partial}))
except Exception:
    # Keep paths, content and child stderr out of the web/UI failure message.
    print(json.dumps({'text':'','source':source,'partial':partial,'error':'Local extraction was unavailable or exceeded safe limits. Add a manual description.'}))
    sys.exit(0)
