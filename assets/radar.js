// InvestAI Multibagger radaras: kas savaitę skaičiuojamas iš SEC ataskaitų (visa JAV rinka). Užšifruota tuo pačiu slaptažodžiu kaip Signalai.
"use strict";

const RADAR = (() => {
  const URL_ENC = "https://raw.githubusercontent.com/azuollas06-stack/signal-bot/main/public/radar.enc.json";
  const URL_V3 = "https://raw.githubusercontent.com/azuollas06-stack/signal-bot/main/public/radar_v3.enc.json";
  const P = (v, d = 0) => (v === null || v === undefined || isNaN(v) ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d).replace(".", ",")} %`);
  const P0 = (v, d = 1) => (v === null || v === undefined || isNaN(v) ? "–" : `${(v * 100).toFixed(d).replace(".", ",")} %`);
  const big = (v) => (v >= 1e12 ? `$${(v / 1e12).toFixed(2).replace(".", ",")} trln.` : v >= 1e9 ? `$${(v / 1e9).toFixed(2).replace(".", ",")} mlrd.` : `$${Math.round(v / 1e6)} mln.`);
  const money = (v) => (v >= 1 ? `$${v.toLocaleString("lt-LT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${Number(v.toPrecision(3))}`);
  const BR = {
    model: { ico: "🤖", title: "Modelis", sub: "Modelio reitingas: balas 0–100 rodo vietą tarp visų peržiūrėtų įmonių (100 – aukščiausiai). Tai NE tikimybė pakilti – patikrinta, kad tikimybės nekalibruotos." },
    growth: { ico: "🚀", title: "Hiperaugimas", sub: "Nvidia 2016 profilis: pajamų augimas greitėja, marža kyla, akcija stipresnė už rinką" },
    value: { ico: "💎", title: "Vertės kompaunderiai", sub: "Yartseva (2025) profilis: maža, pelninga, pigi pagal pinigų srautą, investicijos atsiperka" },
  };
  let D = null, cur = "model";

  function spark(h) {
    if (!h || h.length < 6) return "";
    const lo = Math.min(...h), hi = Math.max(...h), W = 120, H = 40;
    const pts = h.map((v, i) => `${(i / (h.length - 1) * W).toFixed(1)},${(H - 3 - (v - lo) / ((hi - lo) || 1) * (H - 6)).toFixed(1)}`).join(" ");
    return `<svg class="mb-spark ${h[h.length - 1] >= h[0] ? "up" : "down"}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  function growthBars(q) {
    const g = (q || []).slice().reverse().filter((x) => x !== null && x !== undefined);
    if (g.length < 2) return "";
    const max = Math.max(...g.map(Math.abs), 0.01);
    return `<div class="mb-gbars" title="Pajamų augimas per metus kiekvieną ketvirtį (seniausias kairėje)">${g.map((x) => `<span><i class="${x >= 0 ? "up" : "down"}" style="height:${Math.max(6, Math.abs(x) / max * 100)}%"></i><em>${Math.round(x * 100)}%</em></span>`).join("")}</div>`;
  }
  const chip = (lab, val, good) => (val === "–" ? "" : `<span class="mb-chip ${good === true ? "g" : good === false ? "b" : ""}"><small>${lab}</small>${val}</span>`);
  function metrics(a) {
    return [
      chip("Kapitalizacija", big(a.mcap)),
      chip("Pajamos", P(a.rev_g), a.rev_g === null ? null : a.rev_g > 0.15),
      chip("Bendroji marža", P0(a.gm, 0), a.gm === null ? null : a.gm > 0.4),
      chip("ROA", P0(a.roa), a.roa === null ? null : a.roa > 0.05 ? true : a.roa < 0 ? false : null),
      chip("FCF pajamingumas", P0(a.fcf_yield), a.fcf_yield === null ? null : a.fcf_yield > 0.05 ? true : a.fcf_yield < 0 ? false : null),
      chip("B/M", a.bm === null || a.bm === undefined ? "–" : a.bm.toFixed(2).replace(".", ","), a.bm === null ? null : a.bm > 0.4 ? true : null),
      chip("vs rinka 12 mėn.", P(a.rs12), a.rs12 === null ? null : a.rs12 > 0),
      chip("Nuo 12 mėn. žemumos", P(a.dist_low), null),
    ].join("");
  }
  function probBadge(a) {
    return `<div class="mb-prob"><b>${Math.round(a.score || 0)}</b><small>balas / 100</small><em>ne tikimybė</em></div>`;
  }
  function cardHTML(a, i, key) {
    const ask = `Išanalizuok ${a.ticker} (${a.name}) kaip galimą ilgalaikį multibagger kandidatą. Mano radaras: ${BR[key].title}, balas ${a.score}/100. Priežastys: ${(a.why || []).join("; ")}. Kapitalizacija ${big(a.mcap)}. Kas turi įvykti, kad ji pakiltų 5–10 kartų, kokios didžiausios rizikos ir ką stebėti kas ketvirtį?`;
    return `<article class="card mb-card" style="--i:${i}">
      <div class="mb-top">${key === "model" ? probBadge(a) : SIG.ring(a.score, 100, 64)}
        <div class="mb-id"><b>${esc(a.ticker)}</b><small>${esc(a.name)} · ${esc(a.exchange || "")}</small><small>${money(a.price)} · ${big(a.mcap)}</small></div>
        ${spark(a.hist)}</div>
      ${key === "growth" ? growthBars(a.q_growth) : ""}
      <ul class="mb-why">${(a.why || []).map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
      <div class="mb-chips">${metrics(a)}</div>
      ${a.debate ? `<details class="mb-debate"><summary>${icon("spark", 16)} AI debatas: optimistas vs skeptikas</summary>
        <div class="mb-db"><b class="up">🐂 Optimistas</b><p>${esc(a.debate.bull)}</p></div>
        <div class="mb-db"><b class="down">🐻 Skeptikas</b><p>${esc(a.debate.bear)}</p></div>
        <div class="mb-db"><b>⚖️ Teisėjas</b><p>${esc(a.debate.verdict)}</p></div>
        <div class="mb-db"><b>📋 Tezė galioja, kol:</b><ul>${[a.debate.kpi1, a.debate.kpi2, a.debate.kpi3].filter(Boolean).map((k) => `<li>${esc(k)}</li>`).join("")}</ul></div>
      </details>` : ""}
      <div class="mb-btns"><a class="btn" href="https://finance.yahoo.com/quote/${encodeURIComponent(a.ticker)}" target="_blank" rel="noopener">Yahoo ↗</a>
        <a class="btn" href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(a.ticker)}&type=10-&dateb=&owner=include&count=40" target="_blank" rel="noopener">SEC ataskaitos ↗</a>
        <button type="button" class="btn mb-ask" data-q="${esc(ask)}" hidden>${icon("spark", 16)} Klausk AI</button></div>
      <p class="mb-data">Duomenys iki ${esc(a.data_end || "")} ketvirčio ataskaitos.</p>
    </article>`;
  }
  const FEAT_LT = { log_mcap: "Įmonės dydis (mažesnė – geriau)", ps: "Kaina / pajamos", roa: "Pelningumas (ROA)", ret12: "Kilimas per 12 mėn.",
    g0: "Pajamų augimas (paskutinis ketvirtis)", bm: "Kaina / nuosavas kapitalas", asset_g: "Turto augimas", rnd_int_na: "R&D duomenų buvimas",
    rs12: "Stiprumas vs rinka", fcf_yield: "Pinigų srauto pajamingumas", dist_low: "Atstumas nuo 12 mėn. žemumos", gm: "Bendroji marža",
    rev_g: "Pajamų augimas (12 mėn.)", accel: "Augimo akceleracija", dilution: "Naujų akcijų leidimas", ebitda_g: "EBITDA augimas", g1: "Pajamų augimas (prieš ketvirtį)" };
  function modelStats(st) {
    const v = D && D.validation;
    const m = st && st.model;
    const imp = ((m && m.importance) || []).filter(([, x]) => x > 0).slice(0, 6);
    const mx = Math.max(...imp.map(([, x]) => x), 0.001);
    const impHTML = imp.length ? `<h3 class="mb-h4">Ką modelis išmoko svarbiausia</h3><ul class="mb-imp">${imp.map(([k, x]) => `<li><span>${esc(FEAT_LT[k] || k)}</span><span class="mb-pb"><i style="width:${x / mx * 100}%"></i></span></li>`).join("")}</ul>` : "";
    if (!v || !v.gbm || v.gbm.auc == null) {
      return `<section class="card mb-proof"><h3>Ar modelis tikrai ką nors nuspėja?</h3>
        <p>Modelio patikimumas šiuo metu tikrinamas iš naujo (griežtesnis testas be duomenų nutekėjimo). Kol jis nebaigtas, reitingą vertink tik kaip idėjų sąrašą, ne kaip prognozę.</p>${impHTML}</section>`;
    }
    const n2 = (x) => (x == null ? "–" : x.toFixed(2).replace(".", ","));
    const ciTxt = (c) => (c ? ` (95 % intervalas ${P0(c[0], 0)}–${P0(c[1], 0)})` : "");
    const base = v.gbm.base || 0, top = Math.max(base * 4, v.gbm.p_at_30 || 0, (v.size_only || {}).p_at_30 || 0, 0.01);
    const bar = (lab, x) => `<li><span>${lab}</span><span class="mb-pb"><i style="width:${Math.min(100, (x || 0) / top * 100)}%"></i><em style="left:${Math.min(100, base / top * 100)}%"></em></span><b>${P0(x)}</b></li>`;
    const h = v.holdout_2022, dec = h && h.decision;
    const verdict = dec ? (dec.model_adds_value_beyond_size
      ? "2022 m. kontroliniame teste (iš anksto užregistruotos taisyklės) modelis pranoko paprastą „mažiausių įmonių“ taisyklę."
      : "2022 m. kontroliniame teste (iš anksto užregistruotos taisyklės) modelis nepranoko paprastos „mažiausių įmonių“ taisyklės.")
      : ((v.gbm.auc || 0) - ((v.size_only || {}).auc || 0) > 0.02 ? "Modelis šiek tiek geresnis už paprastą dydžio taisyklę." : "Modelis nėra geresnis už paprastą taisyklę „rinkis mažiausias įmones“.");
    const unp = v.unpriced_share ? Object.values(v.unpriced_share).map((x) => x.unpriced_share).filter((x) => x != null) : [];
    const unpTxt = unp.length ? `${P0(Math.min(...unp), 0)}–${P0(Math.max(...unp), 0)}` : "dalies";
    return `<section class="card mb-proof">
      <h3>Ar modelis tikrai ką nors nuspėja?</h3>
      <p>Griežtas testas: kiekvieniems 2017–2021 m. modelis mokėsi tik iš tų metų, kurių 3 metų rezultatas jau buvo žinomas (3 m. „embargo“), ir buvo lyginamas su paprastomis taisyklėmis. Kokia dalis top 30 akcijų po 3 metų pakilo 3×:</p>
      <ul class="mb-bars">${bar("Modelis (GBM)", v.gbm.p_at_30)}${v.logit ? bar("Logistinė regresija", v.logit.p_at_30) : ""}${bar("Tik mažiausios įmonės", (v.size_only || {}).p_at_30)}${v.random ? bar("Atsitiktinė atranka", v.random.p_at_30_mean) : ""}${bar("Visos akcijos (bazė)", base)}</ul>
      <p class="mb-legend"><span><i></i> Top 30 kasmet</span><span><em></em> Bazė</span></p>
      <p class="mb-lift">${verdict} AUC: modelis ${n2(v.gbm.auc)}, tik dydis ${n2((v.size_only || {}).auc)}, atsitiktinai ~0,50. Modelio top 30 3× dalis – ${P0(v.gbm.p_at_30)}${ciTxt(v.gbm.p_at_30_ci95)}.</p>
      ${h && h.gbm ? `<p class="mb-lift">2022 m. kontrolinis testas (2022-12 → 2025-12): modelio AUC ${n2(h.gbm.auc)}, tik dydžio ${n2((h.size || {}).auc)}; top 30 3× – ${P0(h.gbm.p_at_30)} (bazė ${P0(h.gbm.base)}).</p>` : ""}
      ${impHTML}
      <p class="sig-note">Svarbu: balas – tik vieta reitinge, ne tikimybė (tikimybės patikrintos ir nėra patikimos). Teste yra tik įmonės, kurių kainų istoriją turime; ${unpTxt} tuo metu biržoje buvusių tinkamų įmonių kainų neturime (dažniausiai vėliau įsigytos ar bankrutavusios), todėl tikri rezultatai gali būti prastesni. Modelis kurtas matant 2017–2021 m. rezultatus. Tai ne investavimo rekomendacija.</p>
    </section>`;
  }
  function statsHTML(st, key) {
    if (key === "model") return modelStats(st);
    if (!st || !st.base) return `<p class="sig-note">Istorinis testas dar skaičiuojamas.</p>`;
    const b = st.base, p = st[key];
    if (!p) return "";
    const t = p.top30 || {};
    const lift = b.x3_3y ? (t.x3_3y || 0) / b.x3_3y : null;
    const bars = (lab, v, base) => `<li><span>${lab}</span><span class="mb-pb"><i style="width:${Math.min(100, (v || 0) / Math.max(base * 3, v || 0.01) * 100)}%"></i><em style="left:${Math.min(100, base / Math.max(base * 3, v || 0.01) * 100)}%"></em></span><b>${P0(v)}</b></li>`;
    const bk = p.buckets || {};
    return `<section class="card mb-proof">
      <h3>Ar tai veikė praeityje?</h3>
      <p>Kiekvienų metų pabaigoje 2012–2021 m. apskaičiavome šiuos balus tik iš tuo metu paskelbtų duomenų ir pažiūrėjome, kas nutiko po 3–5 metų. Top 30 kandidatų kiekvienais metais:</p>
      <ul class="mb-bars">
        ${bars("Pakilo 3× per 3 m.", t.x3_3y, b.x3_3y)}
        ${t.max5x_5y !== undefined ? bars("Pasiekė 5× per 5 m.", t.max5x_5y, b.max5x_5y || 0) : ""}
        ${t.max10x_5y !== undefined ? bars("Pasiekė 10× per 5 m.", t.max10x_5y, b.max10x_5y || 0) : ""}
        ${bars("Nukrito per pusę per 3 m.", t.lost_half_3y, b.lost_half_3y)}
      </ul>
      <p class="mb-legend"><span><i></i> Radaro top 30</span><span><em></em> Visos akcijos (bazė)</span></p>
      ${lift ? `<p class="mb-lift">${lift >= 1.15 ? `3× tikimybė <b>${lift.toFixed(1).replace(".", ",")} karto</b> didesnė nei atsitiktinės akcijos` : `3× tikimybė <b>tokia pati kaip bazės</b> – ši šaka randa ne raketas, o ${t.lost_half_3y < b.lost_half_3y ? "saugesnes akcijas (rečiau krenta per pusę)" : "kitokio profilio akcijas"}`} (${t.n || 0} atvejų).</p>` : ""}
      <details class="mb-buckets"><summary>Pagal balą</summary><table><thead><tr><th>Balas</th><th>Atvejų</th><th>3× per 3 m.</th><th>10× per 5 m.</th></tr></thead><tbody>
        ${Object.entries(bk).map(([k, v]) => `<tr><td>${k}</td><td>${v.n || 0}</td><td>${P0(v.x3_3y)}</td><td>${P0(v.max10x_5y)}</td></tr>`).join("")}</tbody></table></details>
      <p class="sig-note">Svarbu: šiame teste yra tik iki šiol išlikusios įmonės (vėliau bankrutavusių ar išbrauktų kainų neturime), todėl rezultatai gali būti gerokai per geri. Net geriausi kandidatai dažniausiai 10× netampa.</p>
    </section>`;
  }
  function render() {
    const root = $("#mb-root"), c = D.candidates || {};
    root.innerHTML = `<p class="sig-scan"><span class="pulse-dot"></span><span>Peržiūrėta <b>${(D.with_data || 0).toLocaleString("lt-LT")}</b> JAV įmonių · atnaujinta ${SIG.ago(D.generated_at)}</span></p>
      <div class="seg mb-seg" id="mb-seg" role="group">${Object.entries(BR).map(([k, v]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${v.ico} ${v.title} <small>${(c[k] || []).length}</small></button>`).join("")}</div>
      <p class="sig-note" id="mb-sub"></p>
      <div id="mb-stats"></div>
      <div class="mb-grid" id="mb-list"></div>`;
    const draw = (k) => {
      cur = k;
      $("#mb-sub").textContent = BR[k].sub;
      $("#mb-stats").innerHTML = statsHTML(D.stats, k);
      const list = c[k] || [];
      $("#mb-list").innerHTML = list.length ? list.map((a, i) => cardHTML(a, i, k)).join("") : `<p class="muted sig-empty">Šią savaitę kandidatų nėra.</p>`;
      document.querySelectorAll("#mb-seg [data-k]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === k)));
      if (typeof window.openAI === "function") document.querySelectorAll(".mb-ask").forEach((b) => { b.hidden = false; });
    };
    $("#mb-seg").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) draw(b.dataset.k); });
    $("#mb-list").addEventListener("click", (e) => { const b = e.target.closest(".mb-ask"); if (b && window.openAI) window.openAI(b.dataset.q); });
    draw(cur);
    let n = 0; const t = setInterval(() => { if (typeof window.openAI === "function" || ++n > 20) { clearInterval(t); if (window.openAI) document.querySelectorAll(".mb-ask").forEach((b) => { b.hidden = false; }); } }, 300);
  }
  /* ---------- V3: komponentų balai, rizikos, duomenų kokybė, validavimo būklė ---------- */
  const CL = { growth: "Augimas", health: "Fin. sveikata", valuation: "Vertinimas", momentum: "Momentum", quality: "Kokybė", risk: "Rizika", data_quality: "Duomenų kokybė" };
  const TL = { y3x36: "3× per 3 m.", y5x36: "5× per 3 m.", y10x60: "10× per 5 m." };
  const n2 = (x) => (x == null ? "–" : x.toFixed(2).replace(".", ","));
  function v3Status(v) {
    const ms = (v && v.model_status) || {};
    const rows = Object.entries(ms).map(([t, s]) => `<li><span>${TL[t] || t}</span><b>AUC ${n2(s.auc_model)} vs dydis ${n2(s.auc_size)}</b>
      <em class="${s.prod_proven_vs_size ? "up" : "down"}">${s.prod_proven_vs_size ? "pranašumas įrodytas" : "pranašumas neįrodytas"}</em></li>`).join("");
    const any = Object.values(ms).some((s) => s.prod_proven_vs_size);
    return `<section class="card mb-proof v3-status">
      <h3>Modelio patikimumas</h3>
      <p>Griežtas testas (2017–2021, 3–5 m. embargo, 6 modeliai ir 4 paprastos taisyklės vienodomis sąlygomis). Pranašumas laikomas įrodytu tik pagal iš anksto užrašytą statistinę taisyklę.</p>
      <ul class="v3-st">${rows}</ul>
      <p class="sig-note">${any ? "Bent viename tiksle modelis statistiškai pranoko „mažiausių įmonių“ taisyklę." : "Šiuo metu modelis <b>statistiškai nepranoksta</b> paprastos taisyklės „rinkis mažiausias įmones“. Reitingą vertink kaip idėjų sąrašą, ne prognozę."}
      Balas – vieta reitinge (procentilis), ne tikimybė. Tikimybės nerodomos, nes nėra patikimai kalibruotos.</p>
    </section>`;
  }
  function compBars(c) {
    return `<ul class="v3-comp">${Object.entries(CL).map(([k, lab]) => { const v = c && c[k]; return v == null ? "" :
      `<li><span>${lab}</span><span class="v3-cb"><i class="${k === "risk" ? (v >= 70 ? "b" : "") : v >= 70 ? "g" : ""}" style="width:${Math.max(3, v)}%"></i></span><b>${Math.round(v)}</b></li>`; }).join("")}</ul>`;
  }
  function v3Card(a, i) {
    const e = a.explain || {};
    const pc = (x) => (x == null ? "–" : `${Math.round(x)}`);
    return `<article class="card mb-card v3-card" style="--i:${i}">
      <div class="mb-top"><div class="mb-prob"><b>${pc(a.score)}</b><small>balas / 100</small><em>ne tikimybė</em></div>
        <div class="mb-id"><b>${esc(a.ticker || "")}</b><small>${esc(a.name || "")}${a.sector ? " · " + esc(a.sector) : ""}</small><small>${a.price ? money(a.price) + " · " : ""}${big(a.mcap)}</small></div>
        ${spark(a.hist)}</div>
      <p class="v3-vs">${esc(e.vs_size_baseline || "")} · tarp panašaus dydžio įmonių – ${pc(e.peer_percentile_same_size)}-asis procentilis${a.pct_5x != null && V3OK.y5x36 ? ` · 5× reitingas ${pc(a.pct_5x)}` : ""}${a.pct_10x != null && V3OK.y10x60 ? ` · 10× reitingas ${pc(a.pct_10x)}` : ""}</p>
      ${compBars(a.components)}
      <div class="mb-chips">
        ${chip("Pajamos (12 mėn.)", P(a.rev_g), a.rev_g == null ? null : a.rev_g > 0.15)}
        ${chip("Akceleracija", a.accel == null ? "–" : `${a.accel} ketv.`, a.accel >= 2 ? true : null)}
        ${chip("Bendroji marža", P0(a.gm, 0), a.gm == null ? null : a.gm > 0.4)}
        ${chip("Pinigų užtenka", a.cash_runway_y == null ? "–" : a.cash_runway_y >= 10 ? "pelninga" : `${a.cash_runway_y.toFixed(1).replace(".", ",")} m.`, a.cash_runway_y == null ? null : a.cash_runway_y >= 2)}
        ${chip("Gr. skola / EBITDA", a.netdebt_ebitda == null ? "–" : `${a.netdebt_ebitda.toFixed(1).replace(".", ",")}×`, a.netdebt_ebitda == null ? null : a.netdebt_ebitda < 3)}
        ${chip("EV / pajamos", a.ev_sales == null ? "–" : `${a.ev_sales.toFixed(1).replace(".", ",")}×`, null)}
        ${chip("Momentum 6 mėn.", P(a.mom6), a.mom6 == null ? null : a.mom6 > 0)}
      </div>
      ${(e.positives || []).length ? `<div class="v3-why"><b>Kodėl įdomi</b><ul>${e.positives.slice(0, 5).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${(e.risks || []).length ? `<div class="v3-why r"><b>Rizikos</b><ul>${e.risks.slice(0, 4).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${(e.missing || []).length ? `<p class="mb-data">Trūksta duomenų: ${e.missing.map(esc).join(", ")}</p>` : ""}
      <div class="mb-btns"><a class="btn" href="https://finance.yahoo.com/quote/${encodeURIComponent(a.ticker || "")}" target="_blank" rel="noopener">Yahoo ↗</a>
        <a class="btn" href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(a.cik || "")}&type=10-&dateb=&owner=include&count=40" target="_blank" rel="noopener">SEC ataskaitos ↗</a></div>
      <p class="mb-data">Duomenų kokybė ${pc((a.components || {}).data_quality)}/100 · finansiniai duomenys iki ${esc(a.data_end || "–")}${a.stale ? " (pasenę)" : ""}.</p>
    </article>`;
  }
  let V3OK = {};
  function renderV3(D3) {
    // 5×/10× reitingai rodomi tik jei tų modelių patikros AUC > 0,5 (kitaip jie blogesni už atsitiktinumą)
    const ms = (D3.validation && D3.validation.model_status) || {};
    V3OK = Object.fromEntries(Object.entries(ms).map(([t, v]) => [t, (v.auc_model || 0) > 0.5]));
    const root = $("#mb-root"), c = D3.candidates || [];
    root.innerHTML = `<p class="sig-scan"><span class="pulse-dot"></span><span>V3 reitingas: <b>${(D3.n_universe || 0).toLocaleString("lt-LT")}</b> JAV biržos įmonių · duomenys ${esc(D3.date || "")} · atnaujinta ${SIG.ago(D3.generated_at)}</span></p>
      ${v3Status(D3.validation)}
      <div class="mb-grid">${c.length ? c.map(v3Card).join("") : `<p class="muted sig-empty">Kandidatų nėra.</p>`}</div>
      <p class="sig-note">${esc(D3.disclaimer || "")}</p>`;
  }

  async function page() {
    const root = $("#mb-root");
    window.SIG_LOCK_TITLE = "Multibagger radaras";
    const lock = (msg) => {
      root.innerHTML = SIG.lockHTML(msg);
      $("#sig-lock").addEventListener("submit", async (e) => {
        e.preventDefault();
        const pw = $("#sig-pw").value;
        try {
          try { const D3 = await SIG.loadUrl(URL_V3, pw); if (D3 && D3.version === 3) { SIG.setPw(pw, $("#sig-rem").checked); renderV3(D3); return; } } catch (er) { if (er.message === "badpw") throw er; }
          D = await SIG.loadUrl(URL_ENC, pw); SIG.setPw(pw, $("#sig-rem").checked); render();
        }
        catch (err) { lock(err.message === "nodata" ? "Radaras dar neparuoštas – jis skaičiuojamas kartą per savaitę." : SIG.errorText(err)); }
      });
    };
    try { const D3 = await SIG.loadUrl(URL_V3); if (D3 && D3.version === 3) { renderV3(D3); return; } } catch (e) { if (e.message === "locked") { lock(""); return; } }
    try { D = await SIG.loadUrl(URL_ENC); render(); }
    catch (e) {
      if (e.message === "nodata") root.innerHTML = `<p class="muted sig-empty">Radaras dar neparuoštas – pirmas skaičiavimas vyksta dabar (užtrunka iki valandos).</p>`;
      else lock(e.message === "locked" ? "" : SIG.errorText(e));
    }
  }
  return { page };
})();
async function pageRadar() { await RADAR.page(); }
