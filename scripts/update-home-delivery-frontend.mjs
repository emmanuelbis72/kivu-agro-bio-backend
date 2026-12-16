import fs from 'node:fs';
import path from 'node:path';
const root='C:/Users/bcomm/kabappfront';
function update(file,transform){const p=path.join(root,file);const text=fs.readFileSync(p,'utf8');const next=transform(text);fs.writeFileSync(p,next);}
function replace(text,from,to){if(text.includes(to))return text;if(!text.includes(from))throw new Error(`Texte source absent: ${from.slice(0,80)}`);return text.replace(from,to);}
update('src/App.jsx',s=>replace(replace(s,'import InvoicesPage from "./pages/InvoicesPage";','import InvoicesPage from "./pages/InvoicesPage";\nimport HomeDeliveriesPage from "./pages/HomeDeliveriesPage";'),
  '<Route path="invoices" element={<InvoicesPage />} />','<Route path="invoices" element={<InvoicesPage />} />\n          <Route path="home-deliveries" element={<HomeDeliveriesPage />} />'));
update('src/components/layout/Sidebar.jsx',s=>replace(s,'{ to: "/invoices", label: "Factures", icon: FileText },','{ to: "/invoices", label: "Factures", icon: FileText },\n      { to: "/home-deliveries", label: "Livraison à domicile", icon: Truck },'));
update('src/pages/InvoicesPage.jsx',s=>{
  s=replace(s,'  customer_id: "",','  customer_id: "",\n  customer_title: "",');
  s=replace(s,'        notes: form.notes.trim(),','        notes: form.notes.trim(),\n        customer_title: form.customer_title.trim(),');
  s=replace(s,'        notes: invoice.notes || "",','        notes: invoice.notes || "",\n        customer_title: invoice.customer_title || "",');
  s=replace(s,'        invoice.customer_name,','        invoice.customer_name,\n        invoice.customer_title,');
  s=replace(s,'  const [selectedInvoice, setSelectedInvoice] = useState(null);','  const [selectedInvoice, setSelectedInvoice] = useState(null);\n  const [titleDraft, setTitleDraft] = useState("");\n  const [titleSaving, setTitleSaving] = useState(false);');
  if(!s.includes('async function saveTitle()'))s=replace(s,'  function resetForm() {',`  useEffect(() => { setTitleDraft(selectedInvoice?.customer_title || ""); }, [selectedInvoice?.id, selectedInvoice?.customer_title]);
  async function saveTitle() {
    setTitleSaving(true); setError("");
    try {
      const r = await api.patch(\`/invoices/\${selectedInvoice.id}/title\`, {customer_title:titleDraft});
      setSelectedInvoice((i) => ({...i, customer_title:r.data.data.customer_title}));
      setInvoices((rows) => rows.map(i=>i.id===selectedInvoice.id?{...i,customer_title:r.data.data.customer_title}:i));
      setSuccessMessage("Titre de facture enregistré.");
    } catch (e) { setError(e.response?.data?.message || "Impossible d'enregistrer le titre."); }
    finally { setTitleSaving(false); }
  }
  function resetForm() {`);
  s=replace(s,'                {selectedInvoice.customer_name} • {selectedInvoice.warehouse_name}',`                {selectedInvoice.customer_name} • {selectedInvoice.warehouse_name}\n                {selectedInvoice.customer_title ? <span className="mt-1 block text-sm text-slate-600">{selectedInvoice.customer_title}</span> : null}`);
  if(!s.includes('title-existing'))s=replace(s,'                {selectedInvoice.customer_title ? <span className="mt-1 block text-sm text-slate-600">{selectedInvoice.customer_title}</span> : null}',`                {selectedInvoice.customer_title ? <span className="mt-1 block text-sm text-slate-600">{selectedInvoice.customer_title}</span> : null}
                <label htmlFor="title-existing" className="mt-3 block text-sm font-medium">Titre / point de vente (facultatif)</label>
                <div className="mt-2 flex flex-wrap gap-2"><input id="title-existing" maxLength={160} value={titleDraft} onChange={e=>setTitleDraft(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" /><button disabled={titleSaving} onClick={saveTitle} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">{titleSaving?"Enregistrement…":"Enregistrer le titre"}</button></div>`);
  s=replace(s,'                { key: "customer_name", label: "Client" },',`                { key: "customer_name", label: "Client", render: (row) => <div>{row.customer_name}{row.customer_title ? <div className="mt-1 text-xs text-slate-500">{row.customer_title}</div> : null}</div> },`);
  const anchor='                Client *';
  const start=s.indexOf(anchor);const end=s.indexOf('              </select>',start)+'              </select>'.length;
  if(!s.includes('id="customer-title"'))s=s.slice(0,end)+`\n              <label htmlFor="customer-title" className="mb-2 mt-3 block text-sm font-medium text-slate-700">Titre / point de vente (facultatif)</label>\n              <input id="customer-title" name="customer_title" maxLength={160} value={form.customer_title} onChange={handleFormChange} placeholder="Ex. GGMART — Point de vente Gombe" className="w-full rounded-2xl border border-slate-300 px-4 py-3" />\n              <p className="mt-2 text-xs text-slate-500">Affiché sous le nom du client sur la facture. La maison mère conserve la facturation totale.</p>`+s.slice(end);
  s=replace(s,`              <label htmlFor="customer-title" className="mb-2 mt-3 block text-sm font-medium text-slate-700">Titre / point de vente (facultatif)</label>
              <input id="customer-title" name="customer_title" maxLength={160} value={form.customer_title} onChange={handleFormChange} placeholder="Ex. GGMART — Point de vente Gombe" className="w-full rounded-2xl border border-slate-300 px-4 py-3" />
              <p className="mt-2 text-xs text-slate-500">Affiché sous le nom du client sur la facture. La maison mère conserve la facturation totale.</p>`, `              <div className="mt-4 rounded-2xl border border-brand-200 bg-brand-50 p-4">
                <label htmlFor="customer-title" className="mb-2 block text-sm font-semibold text-slate-800">Titre facultatif</label>
                <input
                  id="customer-title"
                  name="customer_title"
                  maxLength={160}
                  value={form.customer_title}
                  onChange={handleFormChange}
                  aria-describedby="customer-title-help"
                  placeholder="Ex. Point de vente Gombe"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 outline-none focus:border-brand-500"
                />
                <p id="customer-title-help" className="mt-2 text-xs text-slate-600">Saisissez ici le point de vente à afficher sous le nom du client sur cette facture.</p>
                {form.customer_title.trim() ? (
                  <div aria-label="Aperçu du nom et du titre sur la facture" className="mt-3 rounded-xl bg-white p-3">
                    <div className="mb-2 text-xs text-slate-500">Aperçu sur la facture</div>
                    <div className="font-semibold text-slate-900">{selectedCustomer?.business_name || "Nom du client"}</div>
                    <div className="mt-1 break-words text-sm text-slate-600">{form.customer_title.trim()}</div>
                  </div>
                ) : null}
              </div>`);
  return s;
});
fs.copyFileSync(new URL('../tmp/HomeDeliveriesPage.jsx',import.meta.url),path.join(root,'src/pages/HomeDeliveriesPage.jsx'));
update('src/pages/CustomerAccountsPage.jsx',s=>{
  s=replace(s,'import { useSearchParams } from "react-router-dom";','import { Link, useSearchParams } from "react-router-dom";');
  s=replace(s,'      <SectionTitle',`      {statement?.home_deliveries ? <div className="mb-5 rounded-2xl bg-green-50 p-5">
        <div className="font-semibold">Ventes à domicile : {formatMoney(statement.home_deliveries.currencies.USD.sales)}</div>
        <div className="mt-1 text-sm">{statement.home_deliveries.deliveries} livraison(s) identifiée(s), {statement.home_deliveries.needs_review} journée(s) à vérifier. Les ventes hors factures sont suivies dans le journal des livraisons.</div>
        <Link className="mt-3 inline-block font-semibold text-green-800 underline" to={\`/home-deliveries?customerId=\${selectedCustomerId}\`}>Ouvrir le journal des livraisons</Link>
      </div> : null}
      <SectionTitle`);
  return s;
});
console.log('Interface mise à jour : factures, livraisons, navigation.');
