import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

ROOT = Path(__file__).resolve().parents[2]
data = json.loads((ROOT / "tmp/pdfs/product-ranking.json").read_text(encoding="utf-8"))
out = ROOT / "output/pdf/KABOT_Classement_Produits_2026_au_11_aout.pdf"

green = colors.HexColor("#176B3A")
light_green = colors.HexColor("#E7F4EB")
ink = colors.HexColor("#1F2937")
grid = colors.HexColor("#D8DEE6")
styles = getSampleStyleSheet()
title = ParagraphStyle("title", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=20, leading=23, textColor=green, spaceAfter=4)
sub = ParagraphStyle("sub", parent=styles["Normal"], fontSize=9, leading=12, textColor=colors.HexColor("#475569"))
section = ParagraphStyle("section", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=12, textColor=ink, spaceBefore=8, spaceAfter=7)
cell = ParagraphStyle("cell", parent=styles["Normal"], fontSize=7.4, leading=9, textColor=ink)
cell_r = ParagraphStyle("cell_r", parent=cell, alignment=TA_RIGHT)
cell_c = ParagraphStyle("cell_c", parent=cell, alignment=TA_CENTER)
head = ParagraphStyle("head", parent=cell, fontName="Helvetica-Bold", alignment=TA_CENTER)

def money(value):
    return f"{float(value):,.2f}".replace(",", " ") + " USD"

def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(grid)
    canvas.line(15 * mm, 11 * mm, 282 * mm, 11 * mm)
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(15 * mm, 7 * mm, "KIVU AGRO BIO — KABOT | Classement produits 2026")
    canvas.drawRightString(282 * mm, 7 * mm, f"Page {doc.page}")
    canvas.restoreState()

doc = SimpleDocTemplate(str(out), pagesize=landscape(A4), leftMargin=15*mm, rightMargin=15*mm, topMargin=13*mm, bottomMargin=15*mm,
                        title="KABOT — Classement des produits factures 2026", author="KIVU AGRO BIO")
story = [Paragraph("KIVU AGRO BIO", title), Paragraph("CLASSEMENT DES PRODUITS FACTURÉS — DU PLUS VENDU AU MOINS VENDU", section),
         Paragraph("Période : 1 janvier au 11 août 2026 | Classement principal : quantité totale facturée décroissante | Départage : chiffre d’affaires décroissant", sub), Spacer(1, 5*mm)]
s = data["summary"]
summary = Table([
    [Paragraph("Produits facturés", head), Paragraph("Quantité totale", head), Paragraph("Chiffre d’affaires", head), Paragraph("Produit No 1", head)],
    [Paragraph(str(s["total_products"]), cell_c), Paragraph(f'{s["total_quantity"]:,.0f}'.replace(",", " "), cell_c), Paragraph(money(s["total_sales_amount"]), cell_c), Paragraph(s["leader_product"], cell_c)]
], colWidths=[66*mm]*4, rowHeights=[8*mm, 10*mm])
summary.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),light_green),("TEXTCOLOR",(0,0),(-1,0),green),("BOX",(0,0),(-1,-1),0.5,grid),("INNERGRID",(0,0),(-1,-1),0.35,grid),("VALIGN",(0,0),(-1,-1),"MIDDLE")]))
story += [summary, Spacer(1, 6*mm), Paragraph("Classement complet", section)]
headers = ["Rang", "Produit", "SKU", "Catégorie", "Qté totale", "Part du volume", "Factures", "Clients", "CA (USD)"]
def build_rows(items):
    rows = [[Paragraph(h, head) for h in headers]]
    for r in items:
        rows.append([
        Paragraph(f'#{r["rank"]}', cell_c), Paragraph(str(r["product_name"]), cell), Paragraph(str(r.get("sku") or "—"), cell_c),
        Paragraph(str(r.get("category") or "Non classé").replace("NULL", "Non classé"), cell), Paragraph(f'{r["total_quantity"]:,.0f}'.replace(",", " "), cell_r),
        Paragraph(f'{r["quantity_share_percent"]:.2f} %', cell_r), Paragraph(str(r["invoices_count"]), cell_r), Paragraph(str(r["customers_count"]), cell_r), Paragraph(money(r["total_sales_amount"]), cell_r)
        ])
    return rows

chunks = [data["rows"][start:start + 17] for start in range(0, len(data["rows"]), 17)]
for index, chunk in enumerate(chunks):
    if index:
        story.append(PageBreak())
        story.append(Paragraph("Classement complet — suite", section))
    table = Table(build_rows(chunk), repeatRows=1, colWidths=[14*mm, 64*mm, 18*mm, 34*mm, 23*mm, 28*mm, 20*mm, 18*mm, 32*mm])
    table.setStyle(TableStyle([
        ("BACKGROUND",(0,0),(-1,0),green),("TEXTCOLOR",(0,0),(-1,0),colors.white),("VALIGN",(0,0),(-1,-1),"MIDDLE"),
        ("GRID",(0,0),(-1,-1),0.3,grid),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F8FAFC")]),
        ("TOPPADDING",(0,0),(-1,-1),4),("BOTTOMPADDING",(0,0),(-1,-1),4)
    ]))
    story.append(table)
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(out)
