"""Read public invitation previews; never authenticate, join, or send messages."""
import argparse
import concurrent.futures
import hashlib
import json
import re
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(r"C:\Users\bcomm\Downloads\liens_whatsapp_uniques_format_conforme_non_verifies.txt")
RESULTS = ROOT / "support" / "apercus_publics.jsonl"
STOP = threading.Event()


class PreviewParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.ignore = 0
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            key = attrs.get("property", attrs.get("name", ""))
            self.meta[key] = attrs.get("content", "")
        if tag in ("script", "style"):
            self.ignore += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.ignore = max(0, self.ignore - 1)

    def handle_data(self, text):
        if not self.ignore and text.strip():
            self.text.append(text.strip())


def read_inventory():
    rows, seen, duplicate_lines, rejected = [], set(), [], []
    for line_number, raw in enumerate(SOURCE.read_text(encoding="utf-8-sig").splitlines(), 1):
        link = raw.strip()
        if not link:
            continue
        if not re.fullmatch(r"https://chat\.whatsapp\.com/[A-Za-z0-9]{22}", link):
            rejected.append({"line": line_number, "text": raw})
            continue
        if link in seen:
            duplicate_lines.append(line_number)
            continue
        seen.add(link)
        rows.append({"id": len(rows) + 1, "ligne_source": line_number, "lien": link})
    return rows, duplicate_lines, rejected


def inspect(row):
    if STOP.is_set():
        return None
    result = {**row, "verifie_le_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "nom_apercu": "", "statut_public": "Indéterminé", "http": None,
              "type_invitation": "", "preuve": "", "octets": 0}
    request = urllib.request.Request(row["lien"], headers={
        "User-Agent": "Mozilla/5.0", "Accept-Language": "fr,en;q=0.8"})
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            result["http"] = response.status
            raw = response.read(1_500_000)
            result["octets"] = len(raw)
            parser = PreviewParser()
            parser.feed(raw.decode(response.headers.get_content_charset() or "utf-8", errors="replace"))
            title = parser.meta.get("og:title", "").strip()
            visible = " ".join(parser.text)
            result["type_invitation"] = parser.meta.get("invite_link_type_v2", "")
            if title and title.casefold() not in {"whatsapp", "whatsapp group invite", "invitation à un groupe whatsapp"}:
                result["nom_apercu"] = title
                result["statut_public"] = "Aperçu disponible"
                result["preuve"] = "Nom de groupe exposé par la page publique (og:title). Admission, effectif et publication non confirmés."
            elif any(x in visible.casefold() for x in (
                "invite link has been reset", "invite link was reset", "invitation link is not valid",
                "this invite link is invalid", "lien d’invitation n’est pas valide",
                "lien d'invitation n'est pas valide", "lien d’invitation a été réinitialisé")):
                result["statut_public"] = "Lien invalide signalé"
                result["preuve"] = visible[:700]
            else:
                result["statut_public"] = "Aperçu non concluant"
                result["preuve"] = "La page publique ne permet pas de confirmer le groupe. " + visible[:400]
            if any(x in visible.casefold() for x in ("too many requests", "temporarily blocked", "unusual traffic", "captcha")):
                result["statut_public"] = "Accès limité"
                STOP.set()
    except urllib.error.HTTPError as error:
        result["http"] = error.code
        result["statut_public"] = "Accès limité" if error.code in (403, 429) else "Erreur HTTP"
        result["preuve"] = f"HTTP {error.code}. Ce résultat ne prouve pas que l'invitation est invalide."
        if error.code in (403, 429):
            STOP.set()
    except Exception as error:
        result["statut_public"] = "Erreur réseau"
        result["preuve"] = str(error)[:300]
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    rows, duplicates, rejected = read_inventory()
    ROOT.mkdir(parents=True, exist_ok=True)
    completed = {}
    if RESULTS.exists():
        for line in RESULTS.read_text(encoding="utf-8").splitlines():
            item = json.loads(line)
            completed[item["lien"]] = item
    pending = [row for row in rows if row["lien"] not in completed]
    if args.limit:
        pending = pending[:args.limit]
    start = time.monotonic()
    counts = Counter()
    with RESULTS.open("a", encoding="utf-8") as output:
        # Bounded scheduling ensures a stop on throttling does not enqueue the entire list.
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as executor:
            iterator = iter(pending)
            active = {executor.submit(inspect, row) for row in [next(iterator, None) for _ in range(args.workers)] if row}
            processed = 0
            while active:
                done, active = concurrent.futures.wait(active, return_when=concurrent.futures.FIRST_COMPLETED)
                for future in done:
                    item = future.result()
                    if item:
                        output.write(json.dumps(item, ensure_ascii=False) + "\n")
                        output.flush()
                        completed[item["lien"]] = item
                        counts[item["statut_public"]] += 1
                        processed += 1
                        if processed % 20 == 0:
                            print(json.dumps({"processed": processed, "seconds": round(time.monotonic()-start, 1), "counts": dict(counts)}, ensure_ascii=False), flush=True)
                    if counts["Erreur réseau"] >= 3 and processed <= 10:
                        STOP.set()
                    if not STOP.is_set():
                        row = next(iterator, None)
                        if row:
                            active.add(executor.submit(inspect, row))
    inventory = [{**row, **completed.get(row["lien"], {})} for row in rows]
    (ROOT / "support" / "inventaire.json").write_text(json.dumps(inventory, ensure_ascii=False, indent=2), encoding="utf-8")
    summary = {"lignes_source": len(SOURCE.read_text(encoding="utf-8-sig").splitlines()),
               "liens_uniques": len(rows), "doublons": len(duplicates), "formats_rejetes": len(rejected),
               "consultations_publiques": len(completed),
               "statuts_publics": dict(Counter(x.get("statut_public", "Non consulté") for x in inventory)),
               "groupes_qualifies": 0, "raison": "Effectifs et droits de publication non disponibles dans les aperçus publics.",
               "source_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
               "arret_limitation": STOP.is_set(), "duree_secondes": round(time.monotonic()-start, 1)}
    (ROOT / "support" / "synthese.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
