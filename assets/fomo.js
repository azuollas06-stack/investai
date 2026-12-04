// InvestAI Fomo: memecoin rizikos skeneris. Duomenis renka InvestAI serveris (Cloudflare): DexScreener + RugCheck + Solana RPC.
"use strict";

const FOMO = (() => {
  const HIST = "investai.fomo.recent";
  const B58 = /[1-9A-HJ-NP-Za-km-z]{32,44}/;
  let API = null;
  const api = async () => {
    if (API) return API;
    try { API = (await (await fetch("data/ai.json", { cache: "no-store" })).json()).url; } catch { API = "https://investai-ai.azuollas06.workers.dev"; }
    return API;
  };

  /* ---------- Formatavimas ---------- */
  const usd = (v) => {
    if (v === null || v === undefined) return "–";
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2).replace(".", ",")} mlrd.`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2).replace(".", ",")} mln.`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(1).replace(".", ",")} tūkst.`;
    return `$${Math.round(v)}`;
  };
  const price = (v) => (v === null || v === undefined ? "–" : v >= 1 ? `$${v.toLocaleString("lt-LT", { maximumFractionDigits: 4 })}` : `$${Number(v.toPrecision(4))}`);
  const pct = (v) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v) >= 1000 ? Math.round(Math.abs(v)).toLocaleString("lt-LT") : Math.abs(v).toFixed(1).replace(".", ",")} %`);
  const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const age = (ms) => {
    if (!ms) return "–";
    const m = (Date.now() - ms) / 60000;
    if (m < 60) return `${Math.max(1, Math.round(m))} min.`;
    if (m < 1440) return `${Math.round(m / 60)} val.`;
    if (m < 1440 * 60) return `${Math.round(m / 1440)} d.`;
    return `${Math.round(m / 43200)} mėn.`;
  };
  const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "");
  const extractCA = (t) => { const m = String(t || "").match(B58); return m ? m[0] : null; };

  /* ---------- Istorija (tik šiame įrenginyje) ---------- */
  const hist = () => { try { return JSON.parse(localStorage.getItem(HIST) || "[]"); } catch { return []; } };
  const saveHist = (r) => {
    try {
      const h = hist().filter((x) => x.ca !== r.ca);
      h.unshift({ ca: r.ca, sym: r.market?.symbol || short(r.ca), score: r.risk.score, cls: r.risk.cls, at: Date.now() });
      localStorage.setItem(HIST, JSON.stringify(h.slice(0, 12)));
    } catch {}
  };

  /* ---------- Komponentai ---------- */
  function gauge(score, c) {
    const r = 52, C = Math.PI * r, t = score / 100;
    return `<svg class="fomo-gauge g-${c}" viewBox="0 0 130 78" role="img" aria-label="Rizika ${score} iš 100">
      <path d="M13 70 A52 52 0 0 1 117 70" class="gg-bg"/>
      <path d="M13 70 A52 52 0 0 1 117 70" class="gg-fg" style="stroke-dasharray:${(C * t).toFixed(1)} ${C.toFixed(1)};--c:${C.toFixed(1)}"/>
      <text x="65" y="62" text-anchor="middle" class="gg-n">${score}</text><text x="65" y="76" text-anchor="middle" class="gg-l">iš 100</text></svg>`;
  }
  function holdersBar(top) {
    if (!top || !top.length) return "";
    const rows = top.slice(0, 8);
    const max = Math.max(...rows.map((h) => h.pct || 0), 1);
    return `<ul class="fomo-holders">${rows.map((h, i) => `<li><span class="fh-i">${i + 1}</span>
      <span class="fh-bar"><i class="${h.pool ? "pool" : h.insider ? "ins" : ""}" style="width:${Math.max(3, (h.pct || 0) / max * 100)}%"></i></span>
      <span class="fh-p">${(h.pct || 0).toFixed(1).replace(".", ",")} %</span>
      <small>${h.pool ? "pulas" : h.insider ? "insideris" : short(h.address)}</small></li>`).join("")}</ul>`;
  }
  function resultHTML(r) {
    const m = r.market || {}, s = r.security || {}, k = r.risk;
    const ratio = m.fdv && m.liq ? m.fdv / m.liq : null;
    const stats = [
      ["Kaina", price(m.price), `<span class="${cls(m.ch24)}">${pct(m.ch24)} per 24 h</span>`],
      ["FDV", usd(m.fdv), m.mcap && m.mcap !== m.fdv ? `kapit. ${usd(m.mcap)}` : ""],
      ["Likvidumas", usd(m.liq), ratio ? `<span class="${ratio > 10 ? "down" : ""}">FDV ×${Math.round(ratio)}</span>` : ""],
      ["Apyvarta 24 h", usd(m.vol24), m.vol1 !== null && m.vol1 !== undefined ? `1 h: ${usd(m.vol1)}` : ""],
      ["Per 1 h", `<span class="${cls(m.ch1)}">${pct(m.ch1)}</span>`, m.buys1 !== null && m.buys1 !== undefined ? `🅑 ${m.buys1} · Ⓢ ${m.sells1}` : ""],
      ["Amžius", age(m.created), m.dex ? esc(m.dex) : ""],
      ["Holderiai", s.holders ? s.holders.toLocaleString("lt-LT") : "–", s.top10 !== undefined && s.top10 !== null ? `top 10: ${Math.round(s.top10)} %` : ""],
      ["Kūrėjas", s.creatorPct !== undefined && s.creatorPct !== null ? `${s.creatorPct.toFixed(1).replace(".", ",")} %` : "–", s.lpLockedPct !== undefined && s.lpLockedPct !== null ? `LP užrakinta ${Math.round(s.lpLockedPct)} %` : ""],
    ];
    const L = r.links || {};
    const links = [["DexScreener", L.dexscreener], ["pump.fun", L.pumpfun], ["Bubblemaps", L.bubblemaps], ["RugCheck", L.rugcheck], ["Solscan", L.solscan],
      ...(m.websites || []).map((u) => ["Svetainė", u]), ...(m.socials || []).map((x) => [x.type === "twitter" ? "X" : x.type, x.url])].filter(([, u]) => u);
    return `<article class="fomo-card card">
      <div class="fomo-top">
        ${m.image ? `<img src="${esc(m.image)}" alt="" class="fomo-img" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="fomo-img ph">${esc((m.symbol || "?").slice(0, 2))}</span>`}
        <div class="fomo-id"><b>${esc(m.symbol || short(r.ca))}</b><small>${esc(m.name || "")}${m.quote ? ` · ${esc(m.symbol || "")}/${esc(m.quote)}` : ""}</small>
          <button type="button" class="fomo-ca" data-copy="${esc(r.ca)}" title="Kopijuoti adresą">${short(r.ca)} ⧉</button></div>
      </div>
      <div class="fomo-risk r-${k.cls}">${gauge(k.score, k.cls)}<div><b>${k.level}</b><small>${k.red.length} raudonos vėliavos · ${k.green.length} geri ženklai</small></div></div>
      ${k.red.length ? `<ul class="fomo-flags red">${k.red.map((f) => `<li><b>${esc(f.title)}</b><p>${esc(f.text)}</p></li>`).join("")}</ul>` : ""}
      ${k.green.length ? `<ul class="fomo-flags green">${k.green.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
      <div class="fomo-stats">${stats.map(([a, b, c]) => `<div><small>${a}</small><b>${b}</b>${c ? `<em>${c}</em>` : ""}</div>`).join("")}</div>
      ${s.top && s.top.length ? `<h3 class="fomo-h3">Didžiausi holderiai</h3>${holdersBar(s.top)}${s.top10note ? `<p class="fomo-note">Top 10 skaičiuojama ${esc(s.top10note)}.</p>` : ""}` : ""}
      ${(k.info || []).map((t) => `<p class="fomo-note">ℹ️ ${esc(t)}</p>`).join("")}
      <div class="fomo-links">${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} ↗</a>`).join("")}</div>
      <p class="fomo-note">Patikrinta ${new Date(r.scanned).toLocaleTimeString("lt-LT", { hour: "2-digit", minute: "2-digit" })}. ${s.source === "rugcheck" ? "Saugumo duomenys: RugCheck." : s.source === "rpc" ? "RugCheck nepasiekiamas – saugumas tikrintas tiesiai blockchain'e." : ""}</p>
    </article>`;
  }

  /* ---------- Veiksmai ---------- */
  async function scan(ca) {
    const out = $("#fomo-result");
    out.innerHTML = `<div class="card fomo-loading"><span class="spin"></span> Tikrinama: rinka, holderiai, kūrėjo teisės…</div>`;
    out.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      const r = await fetch(`${await api()}/token?ca=${encodeURIComponent(ca)}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Klaida ${r.status}`);
      out.innerHTML = resultHTML(j);
      saveHist(j); drawHist();
      try { history.replaceState(null, "", `?ca=${ca}`); } catch {}
    } catch (e) {
      out.innerHTML = `<div class="card fomo-err">${esc(e.message || "Nepavyko patikrinti.")}</div>`;
    }
  }
  function drawHist() {
    const h = hist();
    $("#fomo-recent-wrap").hidden = !h.length;
    $("#fomo-recent").innerHTML = h.map((x) => `<li class="row"><button type="button" class="row-main fomo-row" data-ca="${esc(x.ca)}">
      <span class="row-ico fomo-dot r-${x.cls}">${x.score}</span><span class="row-txt"><b>${esc(x.sym)}</b><small>${short(x.ca)}</small></span>
      <span class="row-val"><small class="muted">${age(x.at)} atgal</small></span></button></li>`).join("");
  }
  async function drawTrend() {
    try {
      const r = await fetch(`${await api()}/trending`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const items = j.items || [];
      $("#fomo-trend").innerHTML = items.length ? items.map((t) => `<li class="row"><button type="button" class="row-main fomo-row" data-ca="${esc(t.ca)}">
        ${t.image ? `<img src="${esc(t.image)}" alt="" class="row-ava fomo-ava" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="row-ico">🪙</span>`}
        <span class="row-txt"><b>${esc(t.symbol || short(t.ca))}</b><small>FDV ${usd(t.fdv)} · liq. ${usd(t.liq)} · ${age(t.created)}${t.flags.length ? ` · ⚠️ ${esc(t.flags[0])}` : ""}</small></span>
        <span class="row-val"><span class="${cls(t.ch24)}">${pct(t.ch24)}</span><small class="muted">24 h</small></span></button></li>`).join("")
        : '<li class="empty-note">Šiuo metu sąrašas tuščias.</li>';
    } catch { $("#fomo-trend").innerHTML = '<li class="empty-note">Nepavyko įkelti populiarių token\'ų.</li>'; }
  }

  /* ---------- Ankstyvas radaras ---------- */
  let MR = null, mrTab = "live", mrTimer = null;
  const xf = (x) => (x === null || x === undefined ? "–" : x >= 10 ? `×${Math.round(x)}` : `×${x.toFixed(x >= 2 ? 1 : 2).replace(".", ",")}`);
  const pp = (v) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.round(Math.abs(v) * 100).toLocaleString("lt-LT")} %`);
  const scCls = (s) => (s >= 65 ? "hot" : s >= 40 ? "warm" : "cold");
  function spark(a) {
    if (!a || a.length < 2) return "";
    const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || hi || 1;
    const pts = a.map((v, i) => `${((i / (a.length - 1)) * 100).toFixed(1)},${(30 - ((v - lo) / r) * 28 - 1).toFixed(1)}`).join(" ");
    return `<svg class="sig-spark mr-spark ${a[a.length - 1] >= a[0] ? "up" : "down"}" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  const ava = (t) => (t.img ? `<img src="${esc(t.img)}" alt="" class="row-ava fomo-ava" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="row-ico">🪙</span>`);
  function proofHTML(v) {
    const s = v.stats || {}, any = s.h1 || s.h6 || s.h24;
    const t = v.today || {};
    const tile = (k, lbl) => {
      const x = s[k];
      if (!x) return `<div class="mr-tile"><small>Po ${lbl}</small><b class="muted">–</b><em>kaupiama</em></div>`;
      return `<div class="mr-tile"><small>Po ${lbl} · ${x.n} įsp.</small><b class="${x.median > 0 ? "up" : "down"}">${pp(x.median)}</b>
        <em>mediana · pelningi ${Math.round(x.win * 100)} %</em><em>„rug“ ${Math.round(x.rug * 100)} % · ×2 pasiekė ${Math.round(x.x2 * 100)} %</em></div>`;
    };
    return `<div class="card mr-proof">
      <div class="mr-proof-h"><b>Kaip sekasi radarui</b><small>${any ? "tikri rezultatai, ne atgalinis testas" : "statistika kaupiama – pirmi rezultatai praėjus 1 val. po pirmo įspėjimo"}</small></div>
      <div class="mr-tiles">${tile("h1", "1 val.")}${tile("h6", "6 val.")}${tile("h24", "24 val.")}</div>
      <div class="mr-funnel"><span><b>${(v.tracking || 0).toLocaleString("lt-LT")}</b> stebima dabar</span><span><b>${(t.tracked || 0).toLocaleString("lt-LT")}</b> naujų šiandien</span><span><b>${(t.checked || 0).toLocaleString("lt-LT")}</b> patikrinta rizikai</span><span><b>${t.alerts || 0}</b> įspėjimų šiandien</span></div>
    </div>`;
  }
  function liveHTML(v) {
    const L = v.live || [];
    if (!L.length) return '<li class="empty-note">Radaras dar renka duomenis. Pirmi kandidatai atsiras per kelias minutes po paleidimo.</li>';
    return L.map((t) => `<li class="row mr-row"><button type="button" class="row-main fomo-row" data-ca="${esc(t.mint)}">
      ${ava(t)}
      <span class="row-txt"><b>${esc(t.sym || short(t.mint))}${t.alerted ? ' <i class="mr-tag">įspėta</i>' : ""}</b>
        <small>${t.age} min. · FDV ${usd(t.fdv)} · liq. ${usd(t.liq)}${t.buys1 ? ` · ${t.buys1}/${t.sells1} pirk./pard.` : ""}</small>
        ${t.why && t.why[0] ? `<small class="mr-why">✓ ${esc(t.why[0])}</small>` : ""}
        ${t.flags && t.flags[0] ? `<small class="mr-flag">⚠️ ${esc(t.flags[0])}</small>` : ""}</span>
      ${spark(t.spark)}
      <span class="row-val"><span class="mr-score ${scCls(t.score)}">${t.score}</span><small class="${t.chg > 0 ? "up" : t.chg < 0 ? "down" : "muted"}">${pp(t.chg)}</small></span>
    </button></li>`).join("");
  }
  function alertsHTML(v) {
    const A = v.alerts || [];
    if (!A.length) return `<li class="empty-note">Įspėjimų dar nebuvo. Robotas įspėja tik kai balas ≥ ${v.threshold || 65} ir rizikos patikra be didelių raudonų vėliavų – tai nutinka retai, ir taip turi būti.</li>`;
    return A.map((a) => {
      const res = (k, l) => (a.out && a.out[k] !== undefined ? `<span class="${a.out[k] * (1 - (v.cost || 0.03)) > 1 ? "up" : "down"}">${l}: ${xf(a.out[k])}</span>` : `<span class="muted">${l}: laukiam</span>`);
      return `<li class="row mr-row"><button type="button" class="row-main fomo-row" data-ca="${esc(a.mint)}">
        ${ava(a)}
        <span class="row-txt"><b>${esc(a.sym || short(a.mint))} <i class="mr-tag">balas ${a.score}</i></b>
          <small>įspėta ${age(a.t)} atgal · FDV ${usd(a.fdv)} · ${a.age} min. nuo starto</small>
          <small class="mr-out">${res("h1", "1 val.")}${res("h6", "6 val.")}${res("h24", "24 val.")}</small></span>
        <span class="row-val"><b class="${a.now >= 1 ? "up" : "down"}">${a.now === 0 ? "rug" : xf(a.now)}</b><small class="muted">maks. ${xf(a.max)}</small></span>
      </button></li>`;
    }).join("");
  }
  function drawMR() {
    if (!MR) return;
    $("#mr-proof").innerHTML = proofHTML(MR);
    $("#mr-list").innerHTML = mrTab === "live" ? liveHTML(MR) : alertsHTML(MR);
    const sec = MR.updated ? Math.max(0, Math.round((Date.now() - MR.updated) / 1000)) : null;
    $("#mr-upd").innerHTML = `<i class="mr-live${sec !== null && sec < 180 ? "" : " off"}"></i>${sec === null ? "paleidžiama" : sec < 90 ? `prieš ${sec} s` : `prieš ${Math.round(sec / 60)} min.`}`;
  }
  async function loadMR() {
    try {
      const r = await fetch(`${await api()}/memes`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      MR = j; drawMR();
    } catch {
      if (!MR) { $("#mr-proof").innerHTML = ""; $("#mr-list").innerHTML = '<li class="empty-note">Radaras dar nepasiekiamas (įsijungs po serverio atnaujinimo).</li>'; }
    }
  }
  function startMR() {
    if (!$("#mr")) return;
    const tabs = [...document.querySelectorAll("[data-mr]")];
    tabs.forEach((b) => b.addEventListener("click", () => {
      mrTab = b.dataset.mr;
      tabs.forEach((x) => { x.setAttribute("aria-selected", String(x === b)); x.setAttribute("aria-pressed", String(x === b)); });
      drawMR();
    }));
    loadMR();
    clearInterval(mrTimer);
    mrTimer = setInterval(() => { if (!document.hidden && document.body.dataset.page === "fomo") loadMR(); }, 30000);
  }

  async function page() {
    const form = $("#fomo-form"), input = $("#fomo-ca");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const ca = extractCA(input.value);
      if (!ca) { $("#fomo-result").innerHTML = `<div class="card fomo-err">Neradau Solana adreso. Įklijuok token'o adresą (32–44 simboliai) arba DexScreener / pump.fun nuorodą.</div>`; return; }
      input.value = ca; scan(ca);
    });
    if (navigator.clipboard && navigator.clipboard.readText) {
      const b = $(".fomo-paste"); b.hidden = false;
      b.addEventListener("click", async () => { try { input.value = await navigator.clipboard.readText(); form.requestSubmit(); } catch {} });
    }
    document.addEventListener("click", (e) => {
      const row = e.target.closest(".fomo-row");
      if (row) { input.value = row.dataset.ca; scan(row.dataset.ca); return; }
      const cp = e.target.closest("[data-copy]");
      if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); cp.textContent = "Nukopijuota ✓"; }
    });
    $("#fomo-clear").addEventListener("click", () => { try { localStorage.removeItem(HIST); } catch {} drawHist(); });
    drawHist(); drawTrend(); startMR();
    const q = new URLSearchParams(location.search).get("ca");
    if (q && extractCA(q)) { input.value = extractCA(q); scan(extractCA(q)); }
  }
  return { page, resultHTML, proofHTML, liveHTML, alertsHTML };
})();
async function pageFomo() { await FOMO.page(); }
