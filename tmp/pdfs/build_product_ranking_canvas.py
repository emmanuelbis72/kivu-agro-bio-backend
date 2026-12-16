import json
import unicodedata
from pathlib import Path
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors

root=Path(__file__).resolve().parents[2]; d=json.loads((root/'tmp/pdfs/product-ranking.json').read_text(encoding='utf-8'))
out=root/'output/pdf/KABOT_Classement_Produits_2026_au_11_aout.pdf'; W,H=landscape(A4); c=None
green=colors.HexColor('#176B3A'); ink=colors.HexColor('#1F2937'); grid=colors.HexColor('#D8DEE6'); pale=colors.HexColor('#F8FAFC')
cols=[40,175,55,100,60,70,52,48,90]; heads=['Rang','Produit','SKU','Categorie','Qte totale','Part volume','Factures','Clients','CA (USD)']; x0=42
def footer(page):
 c.setStrokeColor(grid); c.line(42,26,W-42,26); c.setFont('Helvetica',7); c.setFillColor(colors.HexColor('#64748B')); c.drawString(42,16,'KIVU AGRO BIO — KABOT | Classement produits 2026'); c.drawRightString(W-42,16,f'Page {page}')
def table(rows,y):
 h=18; x=x0; c.setFillColor(green); c.rect(x,y-h,sum(cols),h,fill=1,stroke=0); c.setFillColor(colors.white); c.setFont('Helvetica-Bold',7)
 for w,t in zip(cols,heads): c.drawCentredString(x+w/2,y-12,t); x+=w
 y-=h
 for idx,r in enumerate(rows):
  c.setFillColor(colors.white if idx%2==0 else pale); c.rect(x0,y-h,sum(cols),h,fill=1,stroke=0); vals=[f'#{r["rank"]}',r['product_name'],r.get('sku') or '-',str(r.get('category') or 'Non classe').replace('NULL','Non classe'),f'{r["total_quantity"]:,.0f}'.replace(',',' '),f'{r["quantity_share_percent"]:.2f} %',str(r['invoices_count']),str(r['customers_count']),f'{r["total_sales_amount"]:,.2f} USD'.replace(',',' ')]
  x=x0; c.setFillColor(ink); c.setFont('Helvetica',7)
  for j,(w,t) in enumerate(zip(cols,vals)):
   text=unicodedata.normalize('NFKD',str(t)).encode('ascii','ignore').decode()[:38]; c.drawRightString(x+w-4,y-12,text) if j>=4 else c.drawString(x+4,y-12,text); x+=w
  c.setStrokeColor(grid); c.rect(x0,y-h,sum(cols),h,fill=0,stroke=1); y-=h
def new_page(page,title=True):
 c.setFillColor(ink); c.setFont('Helvetica-Bold',12); c.drawString(48,H-48,'Classement complet — suite' if page>1 else ''); footer(page)
rows=d['rows']; chunks=[rows[:17], rows[17:38], rows[38:59], rows[59:]]
for page,chunk in enumerate(chunks,1):
 page_path=root/f'tmp/pdfs/ranking-page-{page}.pdf'; c=canvas.Canvas(str(page_path),pagesize=(W,H))
 if page==1:
  c.setFillColor(green); c.setFont('Helvetica-Bold',20); c.drawCentredString(W/2,H-45,'KIVU AGRO BIO'); c.setFillColor(ink); c.setFont('Helvetica-Bold',13); c.drawString(48,H-72,'CLASSEMENT DES PRODUITS FACTURES — DU PLUS VENDU AU MOINS VENDU'); c.setFont('Helvetica',8); c.drawString(48,H-92,'Periode : 1 janvier au 11 aout 2026 | Classement : quantite totale facturee decroissante | Departage : chiffre d’affaires'); s=d['summary']; c.setFillColor(colors.HexColor('#E7F4EB')); c.rect(48,H-145,W-96,38,fill=1,stroke=0); c.setFillColor(ink); c.setFont('Helvetica-Bold',8); labels=[f'Produits : {s["total_products"]}',f'Quantite totale : {s["total_quantity"]:,.0f}'.replace(',',' '),f'CA : {s["total_sales_amount"]:,.2f} USD'.replace(',',' '),f'No 1 : {s["leader_product"]}'];
  for i,t in enumerate(labels): c.drawString(62+i*185,H-130,t)
  c.setFont('Helvetica-Bold',12); c.drawString(48,H-172,'Classement complet'); table(chunk,H-185); footer(page)
 else: new_page(page); table(chunk,H-62)
 c.save()
writer=PdfWriter()
for page in range(1,len(chunks)+1): writer.append(PdfReader(str(root/f'tmp/pdfs/ranking-page-{page}.pdf')))
with out.open('wb') as f: writer.write(f)
print(out)
