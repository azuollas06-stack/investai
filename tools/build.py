"""Sugeneruoja HTML puslapius iš tools/head.html + tools/pages/*.body.html.
Paleisti iš repozitorijos šaknies: python3 tools/build.py"""
from pathlib import Path
import hashlib, re

ROOT = Path(__file__).resolve().parent.parent
HEAD = (ROOT / "tools/head.html").read_text(encoding="utf-8")
DESC = "Kasdienė rinkų apžvalga lietuvių kalba su pirminiais šaltiniais, S&P 500 ir Baltijos akcijos, aktyvų grafikai ir naujienos."
PAGES = {
    "index": "InvestAI – suprask, kas vyksta rinkose",
    "apzvalga": "Dienos apžvalga – InvestAI",
    "naujienos": "Naujienos ir įvykiai – InvestAI",
    "rinkos": "Rinkos – InvestAI",
    "aktyvas": "Aktyvai – InvestAI",
    "portfelis": "Mano portfelis – InvestAI",
    "signalai": "Signalai – InvestAI",
    "radaras": "Multibagger radaras – InvestAI",
    "fomo": "Fomo – memecoin rizikos skeneris – InvestAI",
    "premium": "Premium – InvestAI",
    "archyvas": "Archyvas – InvestAI",
    "apie": "Apie – InvestAI",
    "atsiliepimai": "Pranešimai – InvestAI",
}
def ver(rel):
    return hashlib.sha1((ROOT / rel).read_bytes()).hexdigest()[:8]

def bust(html):
    return re.sub(r'(src|href)="(assets/[^"?]+\.(?:js|css))"', lambda m: f'{m.group(1)}="{m.group(2)}?v={ver(m.group(2))}"', html)

# Pašalinti puslapiai: lieka trumpas peradresavimas, kad senos nuorodos veiktų
REDIRECTS = {"atranka": "signalai.html", "irankiai": "./", "strategija": "portfelis.html", "zodynas": "./", "rytas": "./"}
for name, target in REDIRECTS.items():
    (ROOT / f"{name}.html").write_text(f'''<!doctype html><html lang="lt"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url={target}"><link rel="canonical" href="{target}"><title>InvestAI</title>
<script>location.replace({target!r} + location.search + location.hash)</script></head><body><a href="{target}">InvestAI</a></body></html>
''', encoding="utf-8")
    print("redirect", name, "->", target)

for name, title in PAGES.items():
    body = (ROOT / f"tools/pages/{name}.body.html").read_text(encoding="utf-8")
    head = HEAD.replace("<head>", '<head>\n<meta name="robots" content="noindex">', 1) if name == "atsiliepimai" else HEAD
    html = head.replace("{{TITLE}}", title).replace("{{DESC}}", DESC) + body.rstrip() + "\n</body>\n</html>\n"
    (ROOT / f"{name}.html").write_text(bust(html), encoding="utf-8")
    print("built", name)
