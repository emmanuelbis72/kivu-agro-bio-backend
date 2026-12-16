from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output'/'kab-facebook-wellness-campaign'
OUT.mkdir(parents=True,exist_ok=True)
SHEET=Path(r'C:\Users\bcomm\.codex\generated_images\01a03858-8557-7531-9f71-2c31baf24375\exec-90270f46-04ec-4774-b6f6-0ae96148bda2.png')
W,H=1080,1350
GREEN='#143E2A'; MID='#2F6B45'; LIME='#91B44C'; GOLD='#C79A34'; CREAM='#F8F3E7'; INK='#17231C'; MUTED='#667168'; BURG='#8D2E3B'
FONT_REG=r'C:\Windows\Fonts\arial.ttf'; FONT_BOLD=r'C:\Windows\Fonts\arialbd.ttf'; FONT_SERIF=r'C:\Windows\Fonts\georgia.ttf'

products=[
('01-full-detox','FULL DETOX','8 $ / 150 g',['Mélange cannelle, gingembre,','curcuma et clous de girofle','Bien-être digestif & vitalité']),
('02-baobab','PULPE DE BAOBAB','6 $ / 200 g',['Naturellement riche en fibres','Source de vitamine C','Confort digestif au quotidien']),
('03-hibiscus','FLEURS D’HIBISCUS','7 $ / 100 g',['Infusion naturellement sans caféine','Hydratation & fraîcheur','Source d’antioxydants']),
('04-maca','MACA','10 $ / 100 g',['Vitalité au quotidien','Endurance & tonus','À intégrer à une alimentation variée']),
('05-cacao','CACAO BIO','10 $ / 250 g',['Source naturelle de magnésium','Saveur intense & réconfort','Contient des composés antioxydants']),
('06-stevia','STÉVIA','7 $ / 100 g',['Pouvoir sucrant d’origine végétale','Alternative au sucre','Idéale pour réduire le sucre ajouté']),
('07-ortie','ORTIE BIO','10 $ / 100 g',['Usage traditionnel bien-être','Confort urinaire','Infusion végétale']),
('08-fenugrec','FENUGREC','10 $ / 150 g',['Épice nutritive traditionnelle','Digestion & appétit','Saveur chaude et aromatique']),
('09-moringa-poudre','MORINGA EN POUDRE','7 $ / 150 g',['Feuilles naturellement nutritives','Vitalité & alimentation variée','Facile à ajouter aux repas']),
('10-graines-moringa','GRAINES DE MORINGA','10 $ / 200 g',['Produit botanique traditionnel','À consommer avec modération','Demandez conseil avant utilisation']),
('11-farine-igname','FARINE D’IGNAME','7 $ / 250 g',['Alternative aux farines habituelles','Cuisine nutritive & polyvalente','À intégrer à des repas équilibrés']),
('12-cannelle','CANNELLE EN POUDRE','7 $ / 100 g',['Épice aromatique naturelle','Saveur sans sucre ajouté','À utiliser en petite quantité']),
('13-curcuma','CURCUMA BIO','6 $ / 100 g',['Curcuminoïdes naturellement présents','Bien-être digestif traditionnel','Saveur et couleur intenses']),
('14-nigelle','GRAINES DE NIGELLE','10 $ / 150 g',['Tradition culinaire ancienne','Arôme intense','À intégrer à une alimentation variée']),
('15-melange-tonus','MÉLANGE TONUS','10 $ / 150 g',['Ail, oignon, gingembre & petit cola','Saveur puissante','Vitalité traditionnelle']),
]

sheet=Image.open(SHEET).convert('RGB'); cw,ch=sheet.width//4,sheet.height//4
arts=[sheet.crop(((i%4)*cw,(i//4)*ch,(i%4+1)*cw,(i//4+1)*ch)) for i in range(15)]

def font(path,size): return ImageFont.truetype(path,size)
def text_center(d,y,text,f,fill,maxw=980):
    b=d.textbbox((0,0),text,font=f); d.text(((W-(b[2]-b[0]))/2,y),text,font=f,fill=fill)
def fit_text(d,text,path,start,maxw,minsize=24):
    s=start
    while s>minsize and d.textbbox((0,0),text,font=font(path,s))[2]>maxw:s-=1
    return font(path,s)
def round_mask(size,r):
    m=Image.new('L',size,0);ImageDraw.Draw(m).rounded_rectangle((0,0,size[0]-1,size[1]-1),radius=r,fill=255);return m
def add_brand(d):
    d.ellipse((55,49,90,84),fill=GOLD);d.polygon([(71,67),(101,45),(87,80)],fill=LIME)
    d.text((112,43),'KIVU AGRO BIO',font=font(FONT_BOLD,38),fill='white')
    d.text((112,86),'NATURE · QUALITÉ · BIEN-ÊTRE',font=font(FONT_REG,18),fill='#DCE9DF')

for i,(slug,name,price,benefits) in enumerate(products):
    im=Image.new('RGB',(W,H),CREAM); d=ImageDraw.Draw(im)
    d.rectangle((0,0,W,150),fill=GREEN);add_brand(d)
    d.rounded_rectangle((865,42,1025,116),radius=28,fill=GOLD)
    pb=d.textbbox((0,0),price,font=font(FONT_BOLD,25));d.text((945-(pb[2]-pb[0])/2,67),price,font=font(FONT_BOLD,25),fill=GREEN)
    # art card
    art=ImageOps.fit(arts[i],(920,540),method=Image.Resampling.LANCZOS,centering=(.5,.5))
    art=art.filter(ImageFilter.UnsharpMask(radius=1,percent=110,threshold=3))
    im.paste(art,(80,180),round_mask((920,540),36));d.rounded_rectangle((80,180,1000,720),radius=36,outline='#E1D4B4',width=3)
    d.rounded_rectangle((94,640,986,748),radius=30,fill=GREEN)
    titlef=fit_text(d,name,FONT_BOLD,55,820)
    b=d.textbbox((0,0),name,font=titlef);d.text(((W-(b[2]-b[0]))/2,666),name,font=titlef,fill='white')
    d.text((90,790),'POUR VOTRE ROUTINE BIEN-ÊTRE',font=font(FONT_BOLD,25),fill=GOLD)
    yy=850
    for line in benefits:
        d.ellipse((92,yy+7,112,yy+27),fill=LIME)
        d.text((135,yy),line,font=font(FONT_BOLD,30),fill=INK);yy+=62
    d.rounded_rectangle((70,1065,1010,1162),radius=28,fill='#E7EEDD')
    d.text((102,1089),'Commandes / livraison : 0971 603 918',font=font(FONT_BOLD,31),fill=GREEN)
    d.text((70,1192),'Disponible à Kinshasa, Lubumbashi, Kolwezi, Matadi, Bukavu & Goma',font=font(FONT_BOLD,22),fill=MID)
    d.text((70,1235),'Produit alimentaire. Ne remplace pas un traitement médical.',font=font(FONT_REG,21),fill=MUTED)
    d.text((70,1268),'Diabète, hypertension ou médicaments : demandez conseil à un professionnel.',font=font(FONT_REG,18),fill=MUTED)
    d.text((70,1304),'#KivuAgroBio  #Nutrition  #BienÊtre',font=font(FONT_BOLD,18),fill=GOLD)
    im.save(OUT/f'{slug}.jpg',quality=94,subsampling=0,dpi=(300,300))

# Main campaign creative
im=Image.new('RGB',(W,H),CREAM);d=ImageDraw.Draw(im);d.rectangle((0,0,W,150),fill=GREEN);add_brand(d)
d.text((60,190),'VOTRE ROUTINE NATURELLE',font=font(FONT_BOLD,56),fill=GREEN)
d.text((60,260),'POUR MIEUX MANGER AU QUOTIDIEN',font=fit_text(d,'POUR MIEUX MANGER AU QUOTIDIEN',FONT_BOLD,42,960),fill=BURG)
d.text((60,323),'15 produits · saveurs naturelles · conseils responsables',font=font(FONT_REG,27),fill=INK)
for j in range(6):
    thumb=ImageOps.fit(arts[j],(290,250),method=Image.Resampling.LANCZOS)
    x=60+(j%3)*330;y=390+(j//3)*280
    im.paste(thumb,(x,y),round_mask((290,250),28))
d.rounded_rectangle((55,965,1025,1130),radius=32,fill=GREEN)
d.text((90,993),'Vitalité · équilibre alimentaire · digestion',font=font(FONT_BOLD,34),fill='white')
d.text((90,1042),'Des choix naturels pour compléter une alimentation variée',font=font(FONT_REG,26),fill='#E8F0E9')
d.rounded_rectangle((55,1160,1025,1235),radius=25,fill=GOLD)
d.text((170,1182),'COMMANDES : 0971 603 918',font=font(FONT_BOLD,36),fill=GREEN)
d.text((60,1265),'Ne remplace pas le suivi médical ni les médicaments prescrits.',font=font(FONT_BOLD,22),fill=MUTED)
d.text((60,1305),'#KivuAgroBio  #Nutrition  #BienÊtre  #ProduitsNaturels',font=font(FONT_BOLD,18),fill=MID)
im.save(OUT/'00-campagne-principale.jpg',quality=95,subsampling=0,dpi=(300,300))

copy='''PUBLICATION FACEBOOK - KIVU AGRO BIO\n\nPRENEZ SOIN DE VOTRE ALIMENTATION, NATURELLEMENT\n\nDécouvrez notre sélection de produits naturels à intégrer à une alimentation variée : épices, poudres végétales, graines et infusions pour la vitalité, le plaisir, l’équilibre nutritionnel et le confort digestif.\n\nSélection : Full Detox, baobab, hibiscus, maca, cacao bio, stévia, ortie, fenugrec, moringa en poudre, graines de moringa, farine d’igname, cannelle, curcuma, nigelle et Mélange Tonus.\n\nCommandes / livraison : 0971 603 918\nDisponible à Kinshasa, Lubumbashi, Kolwezi, Matadi, Bukavu et Goma.\n\nIMPORTANT : ces produits alimentaires ne préviennent, ne diagnostiquent et ne traitent aucune maladie. Ils ne remplacent pas un traitement médical. Si vous vivez avec le diabète, l’hypertension, une maladie cardiaque, êtes enceinte/allaitante ou prenez des médicaments, demandez conseil à un professionnel de santé avant utilisation.\n\n#KivuAgroBio #Nutrition #BienÊtre #ProduitsNaturels\n'''
(OUT/'texte-publication-facebook.txt').write_text(copy,encoding='utf-8')
print(f'Created {len(products)+1} Facebook creatives in {OUT}')
