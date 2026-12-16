import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const outDir = path.resolve('output/uzuri-labels');
fs.mkdirSync(outDir, { recursive: true });

const products = [
  { slug:'menthe', name:'MENTHE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Fraîcheur · Digestion · Confort respiratoire', color:'#2F7D69', accent:'#B9E2D0' },
  { slug:'romarin', name:'ROMARIN', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Tonique · Concentration · Confort musculaire', color:'#476D45', accent:'#C7D9A8' },
  { slug:'citron', name:'ZESTE DE CITRON', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Vitalité · Digestion · Air frais', color:'#A87900', accent:'#F4D84A' },
  { slug:'arbre-a-the', name:'ARBRE À THÉ', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Pureté cutanée · Hygiène · Défenses naturelles', color:'#236B59', accent:'#9ED8BE' },
  { slug:'clou-de-girofle', name:'CLOU DE GIROFLE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Confort buccal · Digestion · Tonus', color:'#784332', accent:'#D4A079' },
  { slug:'eucalyptus', name:'EUCALYPTUS', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Respiration · Fraîcheur · Confort hivernal', color:'#347A80', accent:'#AAD9D8' },
  { slug:'cannelle', name:'CANNELLE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Chaleur · Tonus · Confort digestif', color:'#8B3F27', accent:'#E4A06C' },
  { slug:'citronnelle', name:'CITRONNELLE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Fraîcheur · Répulsif traditionnel · Confort', color:'#6D812D', accent:'#D6DC72' },
  { slug:'cypres', name:'CYPRÈS', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Jambes légères · Circulation · Respiration', color:'#325C4B', accent:'#ABC5A4' },
  { slug:'basilic-exotique', name:'BASILIC EXOTIQUE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Digestion · Détente · Confort abdominal', color:'#4A7138', accent:'#B6D78F' },
  { slug:'lavande', name:'LAVANDE', subtitle:'Huile essentielle', volume:'10 ml', benefit:'Détente · Sommeil · Confort cutané', color:'#66548C', accent:'#C9B9E8' },
  { slug:'lin', name:'HUILE DE LIN', subtitle:'Huile végétale', volume:'30 ml', benefit:'Oméga-3 · Cœur · Équilibre nutritionnel', color:'#9A6C22', accent:'#E4C57B' },
  { slug:'courge', name:'HUILE DE COURGE', subtitle:'Huile végétale', volume:'30 ml', benefit:'Confort urinaire & prostate · Cœur', color:'#8A5821', accent:'#E4A94A' },
  { slug:'foie-de-morue', name:'FOIE DE MORUE', subtitle:'Huile alimentaire', volume:'30 ml', benefit:'Vitamines A & D · Os · Immunité', color:'#2E6072', accent:'#9CC9D2' },
];

const esc = s => s.replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

function svgLabel(p, x=0, y=0, w=600, h=360) {
  const small = p.volume === '10 ml';
  return `<g transform="translate(${x} ${y})">
    <rect width="${w}" height="${h}" rx="28" fill="#FBF8EF" stroke="${p.color}" stroke-width="8"/>
    <path d="M0 0H${w}V78C${w*.72} 112 ${w*.30} 48 0 96Z" fill="${p.color}"/>
    <circle cx="${w-70}" cy="74" r="50" fill="${p.accent}" opacity=".95"/>
    <path d="M${w-96} 100 Q${w-58} 28 ${w-24} 18 M${w-76} 70q-35-22-51 4 M${w-54} 48q30-22 43-4" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".85"/>
    <text x="34" y="51" fill="#fff" font-family="Georgia,serif" font-size="31" font-weight="700" letter-spacing="5">UZURI</text>
    <text x="${w/2}" y="158" text-anchor="middle" fill="${p.color}" font-family="Arial,sans-serif" font-size="${p.name.length>14?38:46}" font-weight="700" letter-spacing="1">${esc(p.name)}</text>
    <text x="${w/2}" y="198" text-anchor="middle" fill="#5B574E" font-family="Arial,sans-serif" font-size="24" letter-spacing="2">${esc(p.subtitle.toUpperCase())}</text>
    <line x1="72" y1="224" x2="${w-72}" y2="224" stroke="${p.accent}" stroke-width="4"/>
    <text x="${w/2}" y="264" text-anchor="middle" fill="#333129" font-family="Arial,sans-serif" font-size="${small?22:21}" font-weight="600">${esc(p.benefit)}</text>
    <text x="34" y="329" fill="#6A655B" font-family="Arial,sans-serif" font-size="16">USAGE TRADITIONNEL</text>
    <text x="${w-34}" y="329" text-anchor="end" fill="${p.color}" font-family="Arial,sans-serif" font-size="22" font-weight="700">${p.volume}</text>
  </g>`;
}

for (const p of products) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360">${svgLabel(p)}</svg>`;
  fs.writeFileSync(path.join(outDir, `${p.slug}.svg`), svg);
}

const cols=2, cellW=620, cellH=380;
const sheet=`<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="2660" viewBox="0 0 1240 2660"><rect width="100%" height="100%" fill="#DED9CF"/>${products.map((p,i)=>svgLabel(p,20+(i%cols)*620,20+Math.floor(i/cols)*380,600,360)).join('')}</svg>`;
fs.writeFileSync(path.join(outDir,'apercu-gamme-uzuri.svg'),sheet);

const mm = v => v * 72 / 25.4;
const pdf = new PDFDocument({ size:'A4', margin:mm(10), autoFirstPage:false });
pdf.pipe(fs.createWriteStream(path.join(outDir,'UZURI-etiquettes-impression.pdf')));
const pageW=mm(210), pageH=mm(297), margin=mm(10), gap=mm(4);
let page=-1, cx=0, cy=0;
function newPage(){pdf.addPage();page++;cx=margin;cy=margin;}
newPage();
for(const p of products){
  const w=mm(p.volume==='10 ml'?60:75), h=mm(p.volume==='10 ml'?36:45);
  if(cx+w>pageW-margin){cx=margin;cy+=h+gap;}
  if(cy+h>pageH-margin){newPage();}
  pdf.save().roundedRect(cx,cy,w,h,mm(2)).fillAndStroke('#FBF8EF',p.color);
  pdf.rect(cx,cy,w,mm(9)).fill(p.color);
  pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text('UZURI',cx+mm(3),cy+mm(2.4),{characterSpacing:1.6});
  pdf.fillColor(p.color).font('Helvetica-Bold').fontSize(p.name.length>14?10:12).text(p.name,cx+mm(2),cy+mm(13),{width:w-mm(4),align:'center'});
  pdf.fillColor('#5B574E').font('Helvetica').fontSize(6.8).text(p.subtitle.toUpperCase(),cx+mm(2),cy+mm(19),{width:w-mm(4),align:'center',characterSpacing:.5});
  pdf.moveTo(cx+mm(8),cy+mm(23)).lineTo(cx+w-mm(8),cy+mm(23)).strokeColor(p.accent).lineWidth(1).stroke();
  pdf.fillColor('#333129').font('Helvetica-Bold').fontSize(p.volume==='10 ml'?6.1:7).text(p.benefit,cx+mm(3),cy+mm(25.5),{width:w-mm(6),align:'center'});
  pdf.fillColor('#6A655B').font('Helvetica').fontSize(4.8).text('USAGE TRADITIONNEL',cx+mm(3),cy+h-mm(5.5));
  pdf.fillColor(p.color).font('Helvetica-Bold').fontSize(7).text(p.volume,cx+w-mm(16),cy+h-mm(6),{width:mm(13),align:'right'});
  pdf.restore(); cx+=w+gap;
}
pdf.end();

fs.writeFileSync(path.join(outDir,'README.txt'),`Étiquettes UZURI — maquette initiale\n\nFormats d'impression :\n- Huiles essentielles 10 ml : 60 × 36 mm\n- Huiles 30 ml : 75 × 45 mm\n\nLe PDF est à imprimer à 100 %, sans ajustement à la page.\nLes mentions de bienfaits décrivent des usages traditionnels et ne constituent pas des allégations thérapeutiques.\nAvant commercialisation, compléter le dos ou l'emballage avec la composition, le lot, la date, les précautions, le responsable et les mentions réglementaires applicables au pays de vente.\n`);

console.log(`Generated ${products.length} SVG labels and print PDF in ${outDir}`);
