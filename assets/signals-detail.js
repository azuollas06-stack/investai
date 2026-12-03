// InvestAI Signalai: pilna kandidato analizė (atsidaro paspaudus kortelę).
// Visi skaičiai – iš boto duomenų: kainos, istorinė statistika pagal balą, įmonės duomenys (Yahoo Finance).
"use strict";

const SIGD = (() => {
  const pct = (v, d = 1) => (v === null || v === undefined || isNaN(v) ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d).replace(".", ",")} %`);
  const pct0 = (v) => (v === null || v === undefined || isNaN(v) ? "–" : `${Math.round(v * 100)} %`);
  const money = (v) => (v === null || v === undefined ? "–" : v >= 1 ? `$${v.toLocaleString("lt-LT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${Number(v.toPrecision(4))}`);
  const big = (v) => (v >= 1e12 ? `$${(v / 1e12).toFixed(1).replace(".", ",")} trln.` : v >= 1e9 ? `$${(v / 1e9).toFixed(1).replace(".", ",")} mlrd.` : `$${Math.round(v / 1e6)} mln.`);
  const name = (s) => s.replace(/USDT$/, "");
  const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const num = (s) => parseFloat(String(s).replace(",", ".").replace("−", "-"));

  /* ---------- Paaiškinimai paprastais žodžiais ---------- */
  const NEWS_WHY = [
    [/supirk/i, "Įmonė supirks savas akcijas: rinkoje jų lieka mažiau, o vadovybė taip parodo manantį, kad akcija pigi."],
    [/prognoz.*pakėl|Pakėlė prognozę/i, "Įmonė pakėlė savo pajamų ar pelno prognozę: verslas sekasi geriau, nei tikėtasi. Rinka tokias žinias dažnai „suvirškina“ lėtai."],
    [/S&P/i, "Įtraukimas į S&P indeksą verčia indeksų fondus nupirkti akcijų už milijardus – paklausa auga mechaniškai."],
    [/Aktyvist/i, "Didelis fondas įsigijo > 5 % ir nori pokyčių (vadovybės, strategijos ar net įmonės pardavimo). Tai dažnai atrakina vertę."],
    [/įsigyta/i, "Įmonę planuojama nupirkti – dažniausiai su priemoka prie dabartinės kainos."],
    [/FDA|klinikin/i, "Teigiamas FDA ar klinikinių tyrimų rezultatas gali atverti naują pajamų šaltinį."],
    [/kontrakt|užsakym/i, "Naujas didelis kontraktas ar užsakymas – būsimos pajamos."],
    [/dividend/i, "Didesni dividendai rodo, kad vadovybė pasitiki pinigų srautais."],
    [/skaidym/i, "Akcijų skaidymas pats vertės nekeičia, bet dažnai pritraukia smulkiųjų investuotojų."],
    [/Ataskaita.*kaina \+/i, "Ką tik paskelbti ketvirčio rezultatai, ir rinka juos įvertino teigiamai."],
  ];
  const WHY = [
    [/Apimtis ×([\d.,]+)/, (m, a) => ["Neįprastai didelė prekyba", `Šiandien prekiaujama ${m[1].replace(".", ",")} karto daugiau nei įprastai per 20 dienų. Kai kartu kyla ir kaina, tai dažnai reiškia, kad perka dideli investuotojai arba pasirodė svarbi naujiena.`]],
    [/\+([\d.,]+) % per 3 d/, (m) => ["Stiprus trumpalaikis kilimas", `Per 3 dienas kaina pakilo ${m[1].replace(".", ",")} %. Tai pagreitis – bet kartu ženklas, kad dalis kilimo jau įvyko.`]],
    [/Pramušė 20 d/, () => ["Naujas mėnesio aukštumas", "Kaina pakilo aukščiau nei bet kada per 20 prekybos dienų. Tokie „pramušimai“ dažnai tęsiasi, nes ties šia kaina nebelieka norinčių parduoti."]],
    [/Kylanti tendencija/, () => ["Ilgalaikė kylanti tendencija", "Kaina virš 50 ir 200 dienų vidurkių, o 50 d. vidurkis virš 200 d. Pirkti kartu su tendencija istoriškai saugiau nei prieš ją."]],
    [/Stipresnė už rinką: ([+−-]?\d+)/, (m, a) => ["Lenkia rinką", `Per 20 dienų pakilo ${m[1].replace("+", "")} % daugiau nei ${a.kind === "crypto" ? "Bitcoin" : "S&P 500"}. Stiprios akcijos dažnai lieka stiprios dar kurį laiką – tai „momentum“ efektas, vienas geriausiai ištirtų rinkos dėsningumų.`]],
    [/prie dienos maksimumo/, () => ["Pirkėjai kontroliuoja", "Kaina laikosi prie dienos aukščiausio taško: pirkėjai nepaleidžia net dienos pabaigoje."]],
    [/Reddit paminėjimai ×([\d.,]+)/, (m) => ["Socialinis dėmesys", `Reddit forumuose apie ją kalbama ${m[1].replace(".", ",")} karto daugiau nei vakar. Dėmesys gali trumpam kelti kainą, bet tyrimai rodo, kad po tokių šuolių kaina dažnai atsitraukia – vertink atsargiai.`]],
    [/Neseniai: (.*)/, (m) => ["Svarbus įmonės pranešimas: " + m[1].toLowerCase(), (NEWS_WHY.find(([rx]) => rx.test(m[1])) || [0, "Per pastarąsias dienas įmonė paskelbė svarbią naujieną."])[1]]],
    [/Insideriai pirko.*?(\d+) asm\., \$([\d.,]+) mln/, (m) => ["Vadovai perka savo pinigais", `${m[1]} įmonės vadovai ar direktoriai per 30 d. nupirko akcijų už $${m[2].replace(".", ",")} mln. savo pinigais. Tai vienas stipriausių viešai prieinamų signalų: jie geriausiai žino, kaip sekasi įmonei.`]],
    [/EPS \$([\d.,-]+)(?: vs prognozė \$([\d.,-]+))?.*?([+−-]\d+) %/, (m) => ["Viršijo pelno prognozę", `Pelnas vienai akcijai $${m[1]}${m[2] ? `, kai analitikai tikėjosi $${m[2]}` : ""} (${m[3]} %). Kai įmonė smarkiai viršija lūkesčius, kaina dažnai kyla dar kelias savaites.`]],
    [/Kaina ([+−-][\d.,]+) % nuo ataskaitos/, (m) => ["Rinka pritarė rezultatams", `Po ataskaitos kaina pakilo ${m[1].replace("+", "")} % su didele apimtimi – fondai perka.`]],
  ];
  const RISK = [
    [/RSI (\d+)/, (m) => ["Gali būti perkaitusi", `RSI rodiklis ${m[1]} (virš 70 laikoma „perpirkta“). Po tokio kilimo dažnai būna atsitraukimas – verta pirkti dalimis arba palaukti kritimo.`]],
    [/Bendra rinka krenta/, () => ["Visa rinka krenta", "Rinkos indeksas žemiau 50 d. vidurkio. Kritimo metu net stiprios akcijos dažnai krenta kartu su rinka."]],
    [/Ataskaita po (\d+) d/, (m) => ["Netrukus ataskaita", `Po ${m[1]} d. įmonė skelbs rezultatus – kaina gali šoktelėti 10–20 % į bet kurią pusę.`]],
    [/\+30 %/, () => ["Jau labai daug pakilo", "Per 3 dienas daugiau nei +30 %. Įlipant po tokio šuolio rizika didelė – dažnai būna staigus atsitraukimas."]],
    [/Neseniai: (.*)/, (m) => ["Neigiama naujiena: " + m[1].toLowerCase(), /akcij.*išleid|skiedim/i.test(m[1]) ? "Įmonė išleidžia naujų akcijų – esamų akcininkų dalis mažėja, o tai dažnai spaudžia kainą žemyn." : "Neseniai paskelbta neigiama įmonės naujiena."]],
    [/Stop = kaina prieš ataskaitą/, () => ["Stop ties kaina prieš ataskaitą", "Jei kaina grįžta į lygį prieš ataskaitą, rinka „atsiima“ gerą naujieną – idėja nebegalioja."]],
  ];
  const explain = (list, text, a) => {
    const t = text.replace(/^\S+\s/, "").replace(/<[^>]+>/g, "");
    for (const [rx, fn] of list) { const m = t.match(rx); if (m) return fn(m, a); }
    return [t, ""];
  };

  /* ---------- Papildomos rizikos iš duomenų ---------- */
  function autoRisks(a) {
    const f = a.fund || {}, out = [];
    if (a.kind === "crypto") out.push(["Kriptovaliutos svyruoja stipriai", `Vidutinis dienos svyravimas ~${pct0(a.atr_pct)}. Kriptos signalai istoriškai dažniau užkliūva už stop.`]);
    if (a.ma50 && a.price / a.ma50 - 1 > 0.25) out.push(["Toli nuo vidurkio", `Kaina ${pct0(a.price / a.ma50 - 1)} virš 50 d. vidurkio – tokie „ištempti“ judesiai dažnai atsitraukia.`]);
    if (f.mcap && f.mcap < 2e9) out.push(["Maža įmonė", `Kapitalizacija ${big(f.mcap)}: mažų įmonių akcijos svyruoja stipriau ir būna mažiau likvidžios.`]);
    if (f.short_float > 0.15) out.push(["Daug „šortų“", `${pct0(f.short_float)} akcijų skolintos ir parduotos (statoma prieš įmonę). Tai gali sukelti staigų kilimą („short squeeze“), bet rodo ir didelį skepticizmą.`]);
    if (f.profit_margin !== undefined && f.profit_margin < 0) out.push(["Įmonė nuostolinga", `Pelno marža ${pct(f.profit_margin)}: įmonė kol kas uždirba mažiau nei išleidžia.`]);
    if (f.fpe > 60) out.push(["Brangi pagal pelną", `Ateities P/E ${f.fpe.toFixed(0)} – kaina jau įskaičiuoja didelį augimą; nusivylus kaina gali kristi stipriai.`]);
    if (f.target_mean && f.target_mean < a.price) out.push(["Kaina virš analitikų tikslo", `Vidutinė analitikų tikslinė kaina ${money(f.target_mean)} jau žemesnė už dabartinę.`]);
    return out;
  }

  /* ---------- Grafikas: 90 d. kaina + tikslas ir stop ---------- */
  function chartSVG(a) {
    const h = a.hist || [];
    if (h.length < 5) return "";
    const W = 340, H = 170, padR = 58, padY = 10;
    const lo = Math.min(...h, a.stop) * 0.985, hi = Math.max(...h, a.target) * 1.015;
    const y = (v) => (H - padY - (v - lo) / (hi - lo) * (H - 2 * padY)).toFixed(1);
    const x = (i) => (i / (h.length - 1) * (W - padR)).toFixed(1);
    const pts = h.map((v, i) => `${x(i)},${y(v)}`).join(" ");
    const area = `0,${H} ${pts} ${x(h.length - 1)},${H}`;
    const line = (v, c, label) => `<line x1="0" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="${c}"/><text x="${W - padR + 6}" y="${+y(v) + 4}" class="${c}">${label}</text>`;
    const upTrend = h[h.length - 1] >= h[0];
    return `<svg class="sd-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kaina per 90 dienų su tikslu ir stop lygiais">
      <defs><linearGradient id="sdg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <g class="${upTrend ? "up" : "down"}"><polygon points="${area}" fill="url(#sdg)"/><polyline points="${pts}" class="sd-line"/></g>
      ${line(a.target, "sd-t", "Tikslas")}${line(a.stop, "sd-s", "Stop")}
      <circle cx="${x(h.length - 1)}" cy="${y(a.price)}" r="4.5" class="sd-dot"/>
    </svg><p class="sd-cap">Paskutinės ${h.length} d.${a.hi52 ? ` · 52 sav. intervalas ${money(a.lo52)} – ${money(a.hi52)}` : ""}</p>`;
  }

  /* ---------- Scenarijai iš istorinės statistikos ---------- */
  function bucketKey(s) { return s >= 7 ? "7+" : s >= 6 ? "6" : s >= 5 ? "5" : s >= 3 ? "3-4" : null; }
  function scenarioHTML(a, d) {
    const up = a.target / a.price - 1, dn = a.stop / a.price - 1;
    const cal = d.calibration && d.calibration[a.kind === "crypto" ? "crypto" : "stocks"];
    const b = cal && cal.buckets && cal.buckets[bucketKey(a.score)];
    const days = (d.risk && d.risk.max_days) || 20;
    const levels = `<div class="sd-levels">
      <div class="sd-lv up"><small>🎯 Tikslas</small><b>${money(a.target)}</b><span>${pct(up, 0)}</span></div>
      <div class="sd-lv"><small>Dabar</small><b>${money(a.price)}</b><span>&nbsp;</span></div>
      <div class="sd-lv down"><small>🛑 Stop</small><b>${money(a.stop)}</b><span>${pct(dn, 0)}</span></div></div>`;
    if (!b || !b.n) return `${levels}<p class="sd-note">Istorinė statistika dar skaičiuojama (botas ją atnaujina kartą per savaitę).</p>`;
    const base = cal.baseline;
    const bar = (p, c) => `<span class="sd-pbar ${c}"><i style="width:${Math.round(p * 100)}%"></i></span>`;
    return `${levels}
      <p class="sd-lead">Kai praeityje botas rado signalą su <b>${bucketKey(a.score)}</b> balu (${b.n} atvejai per ${cal.years} m.), per ~${days} d. buvo taip:</p>
      <ul class="sd-probs">
        <li><span>🎯 Pasiekė tikslą</span>${bar(b.target, "up")}<b>${pct0(b.target)}</b></li>
        <li><span>🛑 Suveikė stop</span>${bar(b.stop, "down")}<b>${pct0(b.stop)}</b></li>
        <li><span>⌛ Nei vienas per ${days} d.</span>${bar(b.timeout, "")}<b>${pct0(b.timeout)}</b></li>
      </ul>
      <div class="sd-range">
        <div class="sd-range-h"><small>Tipinis rezultatas (8 iš 10 atvejų)</small><b>nuo ${pct(b.q10, 0)} iki ${pct(b.q90, 0)}</b></div>
        <div class="sd-range-bar"><span style="left:${Math.max(0, Math.min(100, (b.q10 + 0.3) / 0.6 * 100))}%;right:${Math.max(0, Math.min(100, 100 - (b.q90 + 0.3) / 0.6 * 100))}%"></span><i style="left:${Math.max(0, Math.min(100, (b.q50 + 0.3) / 0.6 * 100))}%"></i><em style="left:50%"></em></div>
        <div class="sd-stats3"><span><small>Mediana</small><b class="${cls(b.q50)}">${pct(b.q50)}</b></span><span><small>Vidurkis</small><b class="${cls(b.avg)}">${pct(b.avg)}</b></span><span><small>Laimėjo</small><b>${pct0(b.win)}</b></span></div>
      </div>
      ${base ? `<p class="sd-note">Palyginimui: nupirkus <i>bet kurią</i> dieną su tomis pačiomis taisyklėmis – vidutiniškai ${pct(base.avg)}, laimėta ${pct0(base.win)}. Statistika iš ${cal.symbols} ${a.kind === "crypto" ? "kriptovaliutų" : "akcijų"} (tik kainos ir apimties signalai; Reddit, naujienos ir insideriai istorijoje neįvertinti). Praeitis negarantuoja ateities.</p>` : ""}`;
  }

  /* ---------- Įmonė ir analitikai ---------- */
  const REC = { strong_buy: ["Stipriai pirkti", "up"], buy: ["Pirkti", "up"], hold: ["Laikyti", ""], underperform: ["Prasčiau už rinką", "down"], sell: ["Parduoti", "down"], none: ["–", ""] };
  function grade(v, good, ok, invert = false) {
    if (v === undefined || v === null) return "";
    const g = invert ? (v <= good ? "g" : v <= ok ? "o" : "b") : (v >= good ? "g" : v >= ok ? "o" : "b");
    return { g: '<em class="sd-g">gerai</em>', o: '<em class="sd-o">vidutiniškai</em>', b: '<em class="sd-b">silpnai</em>' }[g];
  }
  function companyHTML(a) {
    const f = a.fund;
    if (!f) return a.kind === "crypto" ? "" : `<p class="sd-note">Įmonės duomenys pateikiami stipriausiems akcijų kandidatams.</p>`;
    const rows = [
      ["Kapitalizacija", f.mcap ? big(f.mcap) : null, f.mcap ? (f.mcap >= 1e11 ? '<em class="sd-n">milžinė</em>' : f.mcap >= 1e10 ? '<em class="sd-n">didelė</em>' : f.mcap >= 2e9 ? '<em class="sd-n">vidutinė</em>' : '<em class="sd-o">maža</em>') : ""],
      ["Pajamų augimas", f.rev_growth !== undefined ? pct(f.rev_growth, 0) : null, grade(f.rev_growth, 0.15, 0.03)],
      ["Pelno augimas", f.eps_growth !== undefined ? pct(f.eps_growth, 0) : null, grade(f.eps_growth, 0.15, 0)],
      ["Bendroji marža", f.gross_margin !== undefined ? pct0(f.gross_margin) : null, grade(f.gross_margin, 0.5, 0.25)],
      ["Pelno marža", f.profit_margin !== undefined ? pct(f.profit_margin, 0) : null, grade(f.profit_margin, 0.12, 0.02)],
      ["P/E (ateities)", f.fpe ? f.fpe.toFixed(1).replace(".", ",") : null, f.fpe ? grade(f.fpe, 20, 40, true) : ""],
      ["Skola / nuosavybė", f.de !== undefined ? (f.de / 100).toFixed(2).replace(".", ",") : null, f.de !== undefined ? grade(f.de / 100, 0.5, 1.5, true) : ""],
      ["„Šortų“ dalis", f.short_float !== undefined ? pct0(f.short_float) : null, f.short_float !== undefined ? grade(f.short_float, 0.05, 0.15, true) : ""],
      ["Institucijos turi", f.inst !== undefined ? pct0(f.inst) : null, ""],
    ].filter((r) => r[1] !== null);
    return `<p class="sd-co">${esc(f.name || a.symbol)}${f.sector ? ` · ${esc(f.sector)}` : ""}${f.industry ? ` · ${esc(f.industry)}` : ""}${f.country ? ` · ${esc(f.country)}` : ""}</p>
      ${f.about ? `<details class="sd-about"><summary>Ką daro įmonė</summary><p lang="en">${esc(f.about)}</p></details>` : ""}
      <div class="sd-metrics">${rows.map(([k, v, g]) => `<div><small>${k}</small><b>${v}</b>${g}</div>`).join("")}</div>`;
  }
  function analystsHTML(a) {
    const f = a.fund;
    if (!f || !f.target_mean) return "";
    const [rec, rc] = REC[f.rec] || [f.rec || "–", ""];
    const up = f.target_mean / a.price - 1;
    const lo = Math.min(f.target_low || f.target_mean, a.price), hi = Math.max(f.target_high || f.target_mean, a.price);
    const at = (v) => ((v - lo) / ((hi - lo) || 1) * 100).toFixed(1);
    return `<div class="sd-an">
      <div><small>Rekomendacija</small><b class="${rc}">${rec}</b><span>${f.analysts || "?"} analitikų</span></div>
      <div><small>Vidutinė tikslinė kaina</small><b>${money(f.target_mean)}</b><span class="${cls(up)}">${pct(up, 0)} nuo dabar</span></div>
    </div>
    ${f.target_low && f.target_high ? `<div class="sd-tbar"><span class="sd-tbar-r" style="left:${at(f.target_low)}%;right:${100 - at(f.target_high)}%"></span><i class="sd-tbar-now" style="left:${at(a.price)}%" title="Dabar"></i><i class="sd-tbar-mean" style="left:${at(f.target_mean)}%" title="Vidurkis"></i></div>
    <div class="sd-tbar-l"><span>${money(f.target_low)}<small>žemiausias</small></span><span>${money(f.target_high)}<small>aukščiausias</small></span></div>` : ""}
    <p class="sd-note">Analitikų tikslai dažnai būna per optimistiški ir keičiasi pavėluotai – vertink kaip foną, ne kaip prognozę.</p>`;
  }

  /* ---------- Pozicijos skaičiuoklė ---------- */
  function sizerHTML(a) {
    return `<div class="sd-sizer">
      <label for="sd-risk">Kiek sutinki prarasti, jei suveiks stop?</label>
      <div class="sd-sizer-in"><input id="sd-risk" type="number" inputmode="decimal" min="1" step="10" value="50"><span>$</span></div>
      <div class="sd-sizer-out" id="sd-out"></div>
    </div>`;
  }
  function sizerCalc(a) {
    const v = num($("#sd-risk").value) || 0, per = a.price - a.stop;
    const qty = per > 0 ? v / per : 0, cost = qty * a.price, gain = qty * (a.target - a.price);
    const q = a.kind === "stock" ? Math.floor(qty) : qty;
    $("#sd-out").innerHTML = per > 0 ? `<span><small>Pirkti</small><b>${a.kind === "stock" ? q.toLocaleString("lt-LT") : Number(qty.toPrecision(4)).toLocaleString("lt-LT")} vnt.</b></span>
      <span><small>Kainuos</small><b>${money(a.kind === "stock" ? q * a.price : cost)}</b></span>
      <span><small>Jei pasieks tikslą</small><b class="up">+${money(a.kind === "stock" ? q * (a.target - a.price) : gain)}</b></span>` : "";
  }

  /* ---------- Langas ---------- */
  let dlg;
  function open(a, d) {
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.className = "sheet sd-sheet";
      document.body.append(dlg);
      dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    }
    const max = d.settings?.max_score || 15;
    const t = a.score / max, word = t >= 0.6 ? "Stiprus" : t >= 0.4 ? "Vidutinis" : "Silpnas";
    const why = (a.reasons || []).map((r) => explain(WHY, r, a));
    const risks = [...(a.warns || []).map((w) => explain(RISK, w, a)), ...autoRisks(a)];
    const cats = (d.catalysts || []).filter((x) => x.ticker === a.symbol);
    const f = a.fund || {};
    const yahoo = a.kind === "crypto" ? `https://www.tradingview.com/symbols/BINANCE-${a.symbol}/` : `https://finance.yahoo.com/quote/${a.symbol}`;
    dlg.innerHTML = `<div class="sd">
      <div class="sd-top">
        <div><h2>${esc(name(a.symbol))}</h2><p>${esc(f.name || (a.kind === "crypto" ? "Kriptovaliuta" : "Akcija"))}</p></div>
        <button type="button" class="icon-btn sd-x" aria-label="Uždaryti">${icon("close", 22)}</button>
      </div>
      <div class="sd-px"><b>${money(a.price)}</b><span class="${cls(a.ret_1d)}">${pct(a.ret_1d)} per parą</span><span class="sd-badge">${a.score}/${max} · ${word}</span></div>
      ${chartSVG(a)}
      ${a.ai ? `<section class="sd-sec sd-ai"><h3>✦ AI analizė</h3><p><b>Kodėl gali kilti.</b> ${esc(a.ai.kodel || "")}</p><p><b>Rizika.</b> ${esc(a.ai.rizika || "")}</p>${a.ai.kam ? `<p class="sd-note">${esc(a.ai.kam)}</p>` : ""}</section>` : ""}
      <section class="sd-sec"><h3>Kiek gali kilti</h3>${scenarioHTML(a, d)}</section>
      <section class="sd-sec"><h3>Kodėl botas jį atrinko</h3><ul class="sd-why">${why.map(([h, p]) => `<li><b>${esc(h)}</b>${p ? `<p>${esc(p)}</p>` : ""}</li>`).join("")}</ul></section>
      <section class="sd-sec"><h3>Kas gali nepavykti</h3>${risks.length ? `<ul class="sd-why sd-risk">${risks.map(([h, p]) => `<li><b>${esc(h)}</b>${p ? `<p>${esc(p)}</p>` : ""}</li>`).join("")}</ul>` : ""}
        <p class="sd-note">Visada lieka bendra rizika: netikėtos naujienos, rinkos kritimas ar „tarpas“ pro stop (kaina atsidaro žemiau, ir parduodama pigiau nei planuota).</p></section>
      ${a.kind === "stock" ? `<section class="sd-sec"><h3>Įmonė</h3>${companyHTML(a)}</section>` : ""}
      ${analystsHTML(a) ? `<section class="sd-sec"><h3>Analitikai</h3>${analystsHTML(a)}</section>` : ""}
      ${cats.length ? `<section class="sd-sec"><h3>Įvykiai per 30 d.</h3><ul class="sd-cats">${cats.map((x) => `<li>${x.kind === "insider" ? "👤" : x.dir > 0 ? "🔔" : "⚠️"} <b>${esc(x.label)}</b>${x.owner ? ` · ${esc(x.owner)}` : ""}${x.value ? ` · $${x.value >= 1e6 ? (x.value / 1e6).toFixed(1).replace(".", ",") + " mln." : Math.round(x.value / 1e3) + " tūkst."}` : ""}<small>${esc((x.at || "").slice(0, 10))}</small></li>`).join("")}</ul></section>` : ""}
      <section class="sd-sec"><h3>Kiek pirkti</h3>${sizerHTML(a)}</section>
      <p class="sd-links"><a href="${yahoo}" target="_blank" rel="noopener">${a.kind === "crypto" ? "TradingView" : "Yahoo Finance"} ↗</a></p>
      <p class="sd-note sd-disc">Tai neįprasto aktyvumo signalo analizė, o ne investavimo rekomendacija. Sprendimą priimi pats.</p>
    </div>`;
    $(".sd-x", dlg).addEventListener("click", () => dlg.close());
    $("#sd-risk", dlg).addEventListener("input", () => sizerCalc(a));
    sizerCalc(a);
    dlg.showModal();
    dlg.scrollTop = 0;
  }
  return { open };
})();
