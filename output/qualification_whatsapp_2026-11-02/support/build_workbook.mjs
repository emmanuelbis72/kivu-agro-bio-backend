import fs from 'node:fs/promises';
import path from 'node:path';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const support = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const out = 'C:/Users/bcomm/kabapp/outputs/qualification_whatsapp_2026-11-02';
const source = 'C:/Users/bcomm/Downloads/liens_whatsapp_uniques_format_conforme_non_verifies.txt';
const inventory = JSON.parse(await fs.readFile(path.join(support, 'inventaire.json'), 'utf8'));
const summary = JSON.parse(await fs.readFile(path.join(support, 'synthese.json'), 'utf8'));
const wb = Workbook.create();
const synthesis = wb.worksheets.add('Synthèse');
const groups = wb.worksheets.add('Groupes');
const first = 9;
const last = first + inventory.length - 1;
const navy = '#24374B';
const amber = '#FFF2CC';
const fmt = '#,##0';
const serial = iso => iso ? (new Date(iso).getTime() + 2 * 3600000) / 86400000 + 25569 : null;
const safe = value => typeof value === 'string' && /^[=+@-]/.test(value) ? "'" + value : value;
console.log('Construction du tableau des groupes.');

function base(sheet, range) {
  sheet.showGridLines = false;
  sheet.getRange(range).format.font = { name: 'Arial', size: 10, color: '#243040' };
  sheet.getRange(range).format.verticalAlignment = 'center';
  sheet.getRange(range).format.rowHeight = 22;
}
function header(sheet, range) {
  sheet.getRange(range).format = { fill: navy, font: { name: 'Arial', size: 10, bold: true, color: '#FFFFFF' },
    horizontalAlignment: 'center', verticalAlignment: 'center', wrapText: true, rowHeight: 36 };
}
function title(sheet, text, range) {
  sheet.getRange('A2').values = [[text]];
  sheet.getRange('A2').format.font = { name: 'Arial', size: 15, bold: true, color: navy };
  sheet.getRange('A2').format.rowHeight = 26;
  sheet.getRange(range).format.borders = { bottom: { style: 'thin', color: '#9FAAB6' } };
}

base(groups, `A1:R${last}`);
groups.tabColor = '#708397';
title(groups, 'Qualification des groupes WhatsApp', 'A3:R3');
groups.getRange('A4').values = [['Retenu = lien valide, au moins 100 membres et publication ouverte aux membres.']];
groups.getRange('A5').values = [['Champs jaunes : contrôles à renseigner dans WhatsApp. Un aperçu public ne confirme pas ces critères.']];
groups.getRange('A6').values = [[`Source : ${path.basename(source)}. Les codes de liens sont conservés avec leur casse.`]];
groups.getRange('A7').values = [['Dates publiques en heure de Lubumbashi (UTC+2). Les lots de contrôle contiennent des groupes non qualifiés.']];
groups.getRange('A4:A7').format.font = { name: 'Arial', size: 10, italic: true, color: '#536273' };
const headers = ['ID', 'Lien WhatsApp', 'Nom dans l’aperçu public', 'Résultat public', 'Aperçu consulté le',
  'Lien valide', 'Membres', 'Publication pour les membres', 'Contrôlé le', 'Vérificateur', 'Preuve du contrôle',
  'Décision', 'Cumul retenus', 'Lot commercial', 'Lot de contrôle', 'Responsable', 'Observations', 'Ligne source'];
groups.getRange('A8:R8').values = [headers];
const data = inventory.map(row => [row.id, row.lien, safe(row.nom_apercu || ''), row.statut_public || 'Non consulté',
  serial(row.verifie_le_utc), 'À vérifier', null, 'À vérifier', null, '', '', null, null, null,
  Math.floor((row.id - 1) / 100) + 1, '', '', row.ligne_source]);
groups.getRange(`A${first}:R${last}`).values = data;
groups.tables.add(`A8:R${last}`, true, 'QualificationGroupes');
header(groups, 'A8:R8');
const widths = {A:7, B:62, C:36, D:24, E:22, F:18, G:12, H:22, I:17, J:22, K:44, L:17, M:14, N:17, O:17, P:22, Q:48, R:14};
for (const [column, width] of Object.entries(widths)) groups.getRange(`${column}8:${column}${last}`).format.columnWidth = width;
groups.getRange(`A${first}:A${last}`).setNumberFormat(fmt);
groups.getRange(`E${first}:E${last}`).setNumberFormat('dd/mm/yyyy hh:mm');
groups.getRange(`G${first}:G${last}`).setNumberFormat(fmt);
groups.getRange(`I${first}:I${last}`).setNumberFormat('dd/mm/yyyy');
groups.getRange(`M${first}:O${last}`).setNumberFormat(fmt);
groups.getRange(`R${first}:R${last}`).setNumberFormat(fmt);
groups.getRange(`F${first}:K${last}`).format.fill = amber;
groups.getRange(`P${first}:Q${last}`).format.fill = amber;
groups.getRange(`F${first}:F${last}`).dataValidation = { rule: { type: 'list', values: ['À vérifier', 'Valide', 'Invalide'] } };
groups.getRange(`H${first}:H${last}`).dataValidation = { rule: { type: 'list', values: ['À vérifier', 'Oui', 'Non'] } };
groups.dataValidations.add({range: `G${first}:G${last}`, rule: {type: 'whole', operator: 'greaterThanOrEqual', formula1: 0}});
groups.freezePanes.freezeRows(8);
groups.freezePanes.freezeColumns(2);
groups.getRange('L9').formulas = [['=IF(OR(F9="Invalide",AND(ISNUMBER(G9),G9<100),H9="Non"),"Écarté",IF(AND(F9="Valide",ISNUMBER(G9),G9>=100,H9="Oui"),"Retenu","À vérifier"))']];
groups.getRange(`L9:L${last}`).fillDown();
groups.getRange('M9').formulas = [['=IF(L9="Retenu",1,0)']];
groups.getRange('M10').formulas = [['=SUM(M9,IF(L10="Retenu",1,0))']];
groups.getRange(`M10:M${last}`).fillDown();
groups.getRange('N9').formulas = [['=IF(L9="Retenu",INT((M9-1)/100)+1,"")']];
groups.getRange(`N9:N${last}`).fillDown();
groups.getRange(`L9:L${last}`).conditionalFormats.add('containsText', {text: 'À vérifier', format: {fill: '#FFF2CC'}});
groups.getRange(`L9:L${last}`).conditionalFormats.add('containsText', {text: 'Écarté', format: {fill: '#FBE5E5', font: {color: '#9C2424'}}});
groups.getRange(`L9:L${last}`).conditionalFormats.add('containsText', {text: 'Retenu', format: {fill: '#E3F0E7', font: {color: '#245A38'}}});
console.log('Formules de qualification créées.');

base(synthesis, 'A1:H85');
synthesis.tabColor = navy;
title(synthesis, 'Groupes WhatsApp à qualifier', 'A3:H3');
synthesis.getRange('A4').values = [['Situation au 2 novembre 2026. Les trois critères restent à vérifier dans WhatsApp.']];
synthesis.getRange('A5').formulas = [['=IF(B13=0,"Aucun groupe retenu à ce stade. Les lots ci-dessous servent à répartir les contrôles.","Des groupes sont retenus. Filtrer la colonne Lot commercial dans Groupes.")']];
synthesis.getRange('A4:A5').format.font = {name: 'Arial', size: 10, color: '#9C5B13'};
synthesis.getRange('A7:B7').values = [['Indicateur', 'Nombre']];
header(synthesis, 'A7:B7');
const metrics = [
  ['Liens uniques au bon format', `=COUNTA('Groupes'!B9:B${last})`],
  ['Aperçus publics consultés', `=COUNT('Groupes'!E9:E${last})`],
  ['Noms de groupes visibles publiquement', `=COUNTIFS('Groupes'!D9:D${last},"Aperçu disponible")`],
  ['Groupes à vérifier', `=COUNTIFS('Groupes'!L9:L${last},"À vérifier")`],
  ['Groupes écartés après contrôle', `=COUNTIFS('Groupes'!L9:L${last},"Écarté")`],
  ['Groupes retenus selon les 3 critères', `=COUNTIFS('Groupes'!L9:L${last},"Retenu")`],
  ['Lots commerciaux complets de 100', '=INT(B13/100)'],
  ['Groupes retenus dans le lot incomplet', '=MOD(B13,100)'],
];
synthesis.getRange('A8:A15').values = metrics.map(x => [x[0]]);
synthesis.getRange('B8:B15').formulas = metrics.map(x => [x[1]]);
synthesis.getRange('B8:B15').setNumberFormat(fmt);
synthesis.getRange('D7').values = [['Utilisation']];
synthesis.getRange('D7').format.font = {name: 'Arial', size: 10, bold: true, color: navy};
synthesis.getRange('D8').values = [['1. Ouvrir le lien dans WhatsApp et vérifier sa validité.']];
synthesis.getRange('D9').values = [['2. Relever le nombre de membres et les droits de publication.']];
synthesis.getRange('D10').values = [['3. Renseigner les champs jaunes dans l’onglet Groupes.']];
synthesis.getRange('D11').values = [['4. Filtrer Décision = Retenu, puis Lot commercial.']];
synthesis.getRange('D13').values = [['Oui = un membre ordinaire peut envoyer un message.']];
synthesis.getRange('D14').values = [['Les règles du groupe peuvent encadrer les annonces commerciales.']];
synthesis.getRange('D15').values = [['Conserver l’ordre des lignes pour la numérotation des lots.']];
synthesis.getRange('A17').values = [['Lots de contrôle : 57 lots de 100 liens et un dernier lot de 81 liens.']];
synthesis.getRange('A18').values = [['La numérotation commerciale est recalculée uniquement pour les groupes retenus.']];
synthesis.getRange('A20:H20').values = [['Lot de contrôle', 'Liens', 'Retenus', 'À vérifier', 'Écartés', 'Responsable', 'Date de fin', 'Observations']];
for (let index = 0; index < 58; index++) {
  const r = 21 + index;
  synthesis.getRange(`A${r}`).values = [[index + 1]];
  synthesis.getRange(`B${r}:E${r}`).formulas = [[
    `=COUNTIFS('Groupes'!$O$9:$O$${last},A${r})`,
    `=COUNTIFS('Groupes'!$O$9:$O$${last},A${r},'Groupes'!$L$9:$L$${last},"Retenu")`,
    `=COUNTIFS('Groupes'!$O$9:$O$${last},A${r},'Groupes'!$L$9:$L$${last},"À vérifier")`,
    `=COUNTIFS('Groupes'!$O$9:$O$${last},A${r},'Groupes'!$L$9:$L$${last},"Écarté")`
  ]];
}
synthesis.tables.add('A20:H78', true, 'LotsControle');
header(synthesis, 'A20:H20');
synthesis.getRange('F21:H78').format.fill = amber;
synthesis.getRange('G21:G78').setNumberFormat('dd/mm/yyyy');
synthesis.getRange('A21:E78').setNumberFormat(fmt);
synthesis.getRange('A8:A15').format.columnWidth = 49;
synthesis.getRange('A20:A78').format.columnWidth = 49;
synthesis.getRange('B7:B78').format.columnWidth = 12;
synthesis.getRange('C20:E78').format.columnWidth = 13;
synthesis.getRange('F20:F78').format.columnWidth = 22;
synthesis.getRange('G20:G78').format.columnWidth = 17;
synthesis.getRange('H20:H78').format.columnWidth = 35;

// Verify criteria and lot boundaries with temporary controls, then restore all inputs.
console.log('Vérification des critères et des lots.');
const originalControls = groups.getRange('F9:H109').values;
const positiveControls = Array.from({length: 101}, () => ['Valide', 100, 'Oui']);
groups.getRange('F9:H109').values = positiveControls;
wb.recalculate();
if (groups.getRange('L9').values[0][0] !== 'Retenu' || groups.getRange('N108').values[0][0] !== 1 || groups.getRange('N109').values[0][0] !== 2)
  throw Error('Échec de la vérification des lots de 100.');
groups.getRange('F9:H12').values = [['Valide',99,'Oui'],['Invalide',100,'Oui'],['Valide',100,'Non'],['Valide',null,'Oui']];
wb.recalculate();
const results = groups.getRange('L9:L12').values.map(x => x[0]);
if (JSON.stringify(results) !== JSON.stringify(['Écarté','Écarté','Écarté','À vérifier'])) throw Error('Échec des critères.');
groups.getRange('F9:H109').values = originalControls;
wb.recalculate();
const finalCounts = synthesis.getRange('B8:B15').values.map(x => x[0]);
if (JSON.stringify(finalCounts) !== JSON.stringify([5781,20,20,5781,0,0,0,0])) throw Error(`Totaux incorrects : ${JSON.stringify(finalCounts)}`);
console.log(JSON.stringify({validation: 'ok', finalCounts}));
console.log((await wb.inspect({kind: 'match', searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!', options:{useRegex:true,maxResults:10},summary:'Vérification des erreurs',maxChars:1500})).ndjson);
console.log((await wb.inspect({kind:'table',range:'Synthèse!A7:B15',include:'values,formulas',tableMaxRows:9,tableMaxCols:2,maxChars:2000})).ndjson);
await fs.mkdir(out, {recursive:true});
console.log('Création des aperçus.');
for (const [name,sheetName,range] of [
  ['synthese.png','Synthèse','A1:H18'],
  ['lots_controle.png','Synthèse','A20:H27'],
  ['groupes_sources.png','Groupes','A8:E15'],
  ['groupes_controles.png','Groupes','F8:N15'],
]) {
  const preview = await wb.render({sheetName,range,scale:1.4,format:'png'});
  await fs.writeFile(path.join(support,name),new Uint8Array(await preview.arrayBuffer()));
}
console.log('Export du classeur.');
await (await SpreadsheetFile.exportXlsx(wb)).save(path.join(out,'qualification_whatsapp.xlsx'));
await fs.copyFile(source,path.join(out,'liens_source_non_qualifies.txt'));
const controlFolder = path.join(out,'lots_de_controle_non_qualifies');
await fs.mkdir(controlFolder,{recursive:true});
for (let offset=0; offset<inventory.length; offset+=100) {
  const id = String(Math.floor(offset/100)+1).padStart(3,'0');
  const chunk = inventory.slice(offset,offset+100);
  await fs.writeFile(path.join(controlFolder,`controle_${id}_${chunk.length}_liens_NON_QUALIFIES.txt`),chunk.map(x=>x.lien).join('\r\n')+'\r\n','utf8');
}
const readme = `QUALIFICATION DES GROUPES WHATSAPP\nSituation au 2 novembre 2026\n\nRÉSULTAT ACTUEL\n5 781 liens uniques, tous au format attendu. Aucun doublon exact.\n20 aperçus publics consultés : 20 noms de groupes affichés.\n5 761 liens n'ont pas fait l'objet d'une consultation publique.\nAucun effectif ni droit de publication n'a été vérifié. Aucun groupe n'est actuellement certifié selon les trois critères.\n\nUne page HTTP 200 ou un nom de groupe visible ne garantit pas que l'invitation permet de rejoindre le groupe.\nLes 58 fichiers de contrôle ne sont pas des lots commerciaux validés : 57 contiennent 100 liens, le dernier en contient 81.\n\nTABLEAU\nDans Groupes, renseigner les champs jaunes : Lien valide, Membres et Publication pour les membres.\nPublication Oui signifie qu'un membre ordinaire peut envoyer des messages. Les règles du groupe peuvent limiter les annonces commerciales.\nLes colonnes Contrôlé le, Vérificateur et Preuve du contrôle permettent de documenter l'observation.\nLa décision Retenu exige : lien valide + effectif numérique d'au moins 100 + publication Oui.\nUne donnée manquante laisse le groupe à vérifier. Un critère négatif donne Écarté.\nCumul retenus et Lot commercial regroupent uniquement les retenus, par séries de 100, dans l'ordre des lignes.\nConserver l'ordre des lignes pour la numérotation des lots. Utiliser les filtres pour consulter les résultats.\nFiltrer Décision = Retenu, puis Lot commercial pour préparer la répartition. Un dernier lot peut contenir moins de 100 groupes.\nLes aperçus publics sont des observations distinctes des contrôles dans WhatsApp.\n\nSOURCE\n${path.basename(source)}\nSHA-256 : ${summary.source_sha256}\nLes liens sont sensibles à la casse. La source est conservée intégralement.\nAucune adhésion ni aucun message n'a été effectué.\n\nRÉFÉRENCES\nParamètres de publication : https://faq.whatsapp.com/526742385997912/?cms_platform=web\nRéinitialisation des invitations : https://faq.whatsapp.com/3242937609289432/?cms_platform=web\n`;
await fs.writeFile(path.join(out,'LIRE_AVANT_UTILISATION.txt'),readme,'utf8');
console.log(JSON.stringify({output:path.join(out,'qualification_whatsapp.xlsx'),controlFiles:58}));
