from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output' / 'uzuri-labels-v2'
OUT.mkdir(parents=True, exist_ok=True)
LOGO_SRC = Path(r'C:\Users\bcomm\Downloads\uzuri bio.png')
SHEET_SRC = Path(r'C:\Users\bcomm\.codex\generated_images\01a03858-8557-7531-9f71-2c31baf24375\exec-941e8788-d1d0-4c66-803e-f52f7fd9bf40.png')

items = [
 ('menthe','MENTHE','Huile essentielle','10 ml','Fraîcheur · Digestion\nConfort respiratoire','#2F6B47'),
 ('romarin','ROMARIN','Huile essentielle','10 ml','Tonus · Concentration\nConfort musculaire','#456B3D'),
 ('citron','ZESTE DE CITRON','Huile essentielle','10 ml','Vitalité · Digestion\nFraîcheur','#A67B05'),
 ('arbre-a-the','ARBRE À THÉ','Huile essentielle','10 ml','Pureté cutanée · Hygiène\nDéfenses naturelles','#2C6A4D'),
 ('clou-de-girofle','CLOU DE GIROFLE','Huile essentielle','10 ml','Confort buccal · Digestion\nTonus','#75432C'),
 ('eucalyptus','EUCALYPTUS','Huile essentielle','10 ml','Respiration · Fraîcheur\nConfort hivernal','#3C7270'),
 ('cannelle','CANNELLE','Huile essentielle','10 ml','Chaleur · Tonus\nConfort digestif','#8B432B'),
 ('citronnelle','CITRONNELLE','Huile essentielle','10 ml','Fraîcheur · Répulsif traditionnel\nConfort','#71822D'),
 ('cypres','CYPRÈS','Huile essentielle','10 ml','Jambes légères · Circulation\nRespiration','#315D4B'),
 ('basilic-exotique','BASILIC EXOTIQUE','Huile essentielle','10 ml','Digestion · Détente\nConfort abdominal','#4D733A'),
 ('lavande','LAVANDE','Huile essentielle','10 ml','Détente · Sommeil\nConfort cutané','#68558E'),
 ('lin','HUILE DE LIN','Huile végétale','30 ml','Oméga-3 · Cœur\nÉquilibre nutritionnel','#9B6B20'),
 ('courge','HUILE DE COURGE','Huile végétale','30 ml','Confort urinaire & prostate\nSystème cardiovasculaire','#8B5821'),
 ('foie-de-morue','FOIE DE MORUE','Huile alimentaire','30 ml','Vitamines A & D · Os\nImmunité','#326477'),
]

FONT_REG = r'C:\Windows\Fonts\arial.ttf'
FONT_BOLD = r'C:\Windows\Fonts\arialbd.ttf'
FONT_SERIF = r'C:\Windows\Fonts\georgia.ttf'

def crop_white(im, threshold=246):
    rgb=im.convert('RGB'); px=rgb.load(); xs=[]; ys=[]
    for y in range(rgb.height):
        for x in range(rgb.width):
            r,g,b=px[x,y]
            if min(r,g,b)<threshold:
                xs.append(x);ys.append(y)
    if not xs:return im
    pad=12
    return im.crop((max(0,min(xs)-pad),max(0,min(ys)-pad),min(im.width,max(xs)+pad),min(im.height,max(ys)+pad)))

logo=crop_white(Image.open(LOGO_SRC).convert('RGBA'))
sheet=Image.open(SHEET_SRC).convert('RGBA')
cell_w,cell_h=sheet.width//4,sheet.height//4
ingredients=[]
for i in range(14):
    x=(i%4)*cell_w;y=(i//4)*cell_h
    ing=crop_white(sheet.crop((x,y,x+cell_w,y+cell_h)))
    ingredients.append(ing)

def fit(im, box):
    copy=im.copy();copy.thumbnail(box,Image.Resampling.LANCZOS);return copy

def centered(draw, xy, text, font, fill):
    box=draw.textbbox((0,0),text,font=font)
    draw.text((xy[0]-(box[2]-box[0])/2,xy[1]-(box[3]-box[1])/2),text,font=font,fill=fill)

def make_label(idx, item):
    slug,name,kind,vol,benefit,color=item
    is10=vol=='10 ml'; w,h=(827,449) if is10 else (1063,567)
    cream='#FAF7ED'; gold='#B88A1A'; green='#173E22'
    im=Image.new('RGB',(w,h),'white');d=ImageDraw.Draw(im)
    d.rounded_rectangle((5,5,w-6,h-6),radius=28,fill=cream,outline=color,width=8)
    # three-panel wrap layout
    left=int(w*.24); right=int(w*.76)
    d.rounded_rectangle((6,6,left,h-6),radius=25,fill='#F5F1E4')
    d.line((left,22,left,h-22),fill=gold,width=3)
    d.line((right,22,right,h-22),fill=gold,width=3)
    # logo
    lg=fit(logo,(left-30,int(h*.55)))
    im.paste(lg,(int((left-lg.width)/2),20),lg)
    centered(d,(left/2,h-42),'NATURE · PURETÉ',ImageFont.truetype(FONT_BOLD,17 if is10 else 21),green)
    # ingredient art
    art=fit(ingredients[idx],(int((right-left)*.62),int(h*.40)))
    im.paste(art,(int((left+right-art.width)/2),18),art)
    # center copy
    title_size=31 if is10 else 39
    if len(name)>14:title_size-=5
    centered(d,((left+right)/2,int(h*.52)),name,ImageFont.truetype(FONT_BOLD,title_size),color)
    centered(d,((left+right)/2,int(h*.60)),kind.upper(),ImageFont.truetype(FONT_REG,18 if is10 else 23),'#5B574E')
    d.line((left+32,int(h*.65),right-32,int(h*.65)),fill=gold,width=3)
    for j,line in enumerate(benefit.split('\n')):
        centered(d,((left+right)/2,int(h*.72)+j*(25 if is10 else 31)),line,ImageFont.truetype(FONT_BOLD,17 if is10 else 21),'#302F29')
    centered(d,((left+right)/2,h-25),'USAGE TRADITIONNEL',ImageFont.truetype(FONT_REG,13 if is10 else 16),'#716B60')
    # barcode reserved panel
    centered(d,((right+w)/2,43),'CODE-BARRES',ImageFont.truetype(FONT_BOLD,14 if is10 else 18),green)
    bw=int((w-right)*.80);bh=int(h*.31);bx=right+int((w-right-bw)/2);by=int(h*.19)
    d.rectangle((bx,by,bx+bw,by+bh),fill='white',outline='#9A9589',width=2)
    # faint placeholder bars to communicate reserved zone, not a scannable barcode
    xx=bx+12
    for n in [3,2,5,2,3,6,2,4,2,5,3,2,6,3,2]:
        if xx+n>=bx+bw-12:break
        d.rectangle((xx,by+12,xx+n,by+bh-25),fill='#D8D4CB');xx+=n+4
    centered(d,((right+w)/2,int(h*.60)),vol,ImageFont.truetype(FONT_BOLD,28 if is10 else 34),color)
    centered(d,((right+w)/2,int(h*.70)),'100 % PURE',ImageFont.truetype(FONT_BOLD,14 if is10 else 18),gold)
    centered(d,((right+w)/2,h-38),'LOT : ________',ImageFont.truetype(FONT_REG,14 if is10 else 17),'#5B574E')
    p=OUT/f'{slug}-etiquette.png';im.save(p,dpi=(300,300),optimize=True)
    return p,(70,38) if is10 else (90,48)

made=[make_label(i,item) for i,item in enumerate(items)]

pdf_path=ROOT/'output'/'pdf'/'UZURI-etiquettes-logo-ingredients-barcode.pdf'
pdf_path.parent.mkdir(parents=True,exist_ok=True)
c=canvas.Canvas(str(pdf_path),pagesize=A4)
pw,ph=A4; mm=lambda x:x*72/25.4
x=y=None
for page_group in [made[:11],made[11:]]:
    x=mm(8);y=ph-mm(8)
    row_h=0
    for p,(wm,hm) in page_group:
        w=mm(wm);h=mm(hm)
        if x+w>pw-mm(8):x=mm(8);y-=row_h+mm(3);row_h=0
        if y-h<mm(8):c.showPage();x=mm(8);y=ph-mm(8);row_h=0
        c.drawImage(ImageReader(str(p)),x,y-h,width=w,height=h,mask='auto')
        x+=w+mm(3);row_h=max(row_h,h)
    c.showPage()
c.save()

# Preview contact sheet
thumbs=[]
for p,_ in made:
    z=Image.open(p);z.thumbnail((520,290),Image.Resampling.LANCZOS);thumbs.append(z.copy())
preview=Image.new('RGB',(1100,7*320),(226,222,212));pd=ImageDraw.Draw(preview)
for i,z in enumerate(thumbs):
    px=20+(i%2)*540;py=15+(i//2)*320
    preview.paste(z,(px,py))
preview.save(OUT/'apercu-gamme-v2.png',optimize=True)
print(pdf_path)
