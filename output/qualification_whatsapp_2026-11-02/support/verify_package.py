import hashlib
import json
import re
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.etree import ElementTree as ET

folder = Path(r'C:\Users\bcomm\kabapp\outputs\qualification_whatsapp_2026-11-02')
source = Path(r'C:\Users\bcomm\Downloads\liens_whatsapp_uniques_format_conforme_non_verifies.txt')
assert source.read_bytes() == (folder / 'liens_source_non_qualifies.txt').read_bytes()
expected = source.read_text(encoding='utf-8-sig').splitlines()
chunks = sorted((folder / 'lots_de_controle_non_qualifies').glob('*.txt'))
assert len(chunks) == 58
lines = []
for index, filename in enumerate(chunks):
    part = filename.read_text(encoding='utf-8').splitlines()
    assert len(part) == (81 if index == 57 else 100)
    lines.extend(part)
assert lines == expected
assert len(set(lines)) == 5781
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with ZipFile(folder / 'qualification_whatsapp.xlsx') as z:
    strings = []
    if 'xl/sharedStrings.xml' in z.namelist():
        strings = [''.join(s.itertext()) for s in ET.fromstring(z.read('xl/sharedStrings.xml'))]
    def read_cell(c):
        v = c.find('m:v', ns)
        if c.get('t') == 's' and v is not None:
            return strings[int(v.text)]
        if c.get('t') == 'inlineStr':
            return ''.join(c.find('m:is', ns).itertext())
        return v.text if v is not None else None
    tree = ET.fromstring(z.read('xl/worksheets/sheet2.xml'))
    cells = {c.get('r'): c for c in tree.findall('.//m:sheetData/m:row/m:c', ns)}
    actual = [read_cell(cells[f'B{r}']) for r in range(9,5790)]
    assert actual == expected
    assert all(read_cell(cells[f'F{r}']) == 'À vérifier' for r in range(9,5790))
    assert all(read_cell(cells[f'H{r}']) == 'À vérifier' for r in range(9,5790))
    assert all(read_cell(cells[f'G{r}']) in (None, '') for r in range(9,5790) if f'G{r}' in cells)
    assert all(read_cell(cells[f'L{r}']) == 'À vérifier' for r in range(9,5790))
    assert all(read_cell(cells[f'N{r}']) in (None, '') for r in range(9,5790))
    assert len(tree.findall('.//m:dataValidation', ns)) == 3
    errors = [c.get('r') for c in cells.values() if c.get('t') == 'e']
    assert not errors, errors
    assert 'G5789' in ET.tostring(tree, encoding='unicode')
    for r in (9,2899,5789):
        f = cells[f'L{r}'].find('m:f', ns).text
        assert f'G{r}>=100' in f and f'F{r}="Valide"' in f and f'H{r}="Oui"' in f
    controls = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
    counts = {c.get('r'):read_cell(c) for c in controls.findall('.//m:sheetData/m:row/m:c', ns)}
    assert [counts[f'B{r}'] for r in range(8,16)] == ['5781','20','20','5781','0','0','0','0']
archive = folder.parent / 'dossier_qualification_whatsapp_2026-11-02.zip'
with ZipFile(archive, 'w', ZIP_DEFLATED) as z:
    for f in sorted(folder.rglob('*')):
        if f.is_file():
            z.write(f, (Path(folder.name)/f.relative_to(folder)).as_posix())
with ZipFile(archive) as z:
    assert len(z.namelist()) == 61
    assert z.testzip() is None
print(json.dumps({'source_links':5781,'control_batches':58,'qualified_groups':0,'xlsx_integrity':'ok','zip_files':61,'archive':str(archive),'sha256':hashlib.sha256(source.read_bytes()).hexdigest()},ensure_ascii=False))
