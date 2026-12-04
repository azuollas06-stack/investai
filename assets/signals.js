// InvestAI Signalai: tavo signal-bot duomenys. Failas viešas, bet užšifruotas (AES-GCM, PBKDF2-SHA256);
// iššifruojama tik naršyklėje, įvedus slaptažodį. Slaptažodis (jei pažymėta) saugomas tik šiame įrenginyje.
"use strict";

const SIG = (() => {
  const URL_ENC = "https://raw.githubusercontent.com/azuollas06-stack/signal-bot/main/public/signals.enc.json";
  const PW_KEY = "investai.signals.pw";
  let _data = null;

  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const getPw = () => { try { return localStorage.getItem(PW_KEY) || sessionStorage.getItem(PW_KEY); } catch { return null; } };
  const setPw = (pw, remember) => {
    try { (remember ? localStorage : sessionStorage).setItem(PW_KEY, pw); } catch {}
  };
  const forget = () => { try { localStorage.removeItem(PW_KEY); sessionStorage.removeItem(PW_KEY); } catch {} _data = null; };

  async function fetchEnc() {
    const r = await fetch(`${URL_ENC}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
    if (r.status === 404) throw new Error("nodata");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  async function decrypt(enc, pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw.replace(/\s+/g, "")), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(enc.salt), iterations: enc.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(enc.iv) }, key, b64(enc.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function load(pw) {
    if (_data && !pw) return _data;
    pw = pw || getPw();
    if (!pw) throw new Error("locked");
    const enc = await fetchEnc();
    try { _data = await decrypt(enc, pw); } catch { throw new Error("badpw"); }
    return _data;
  }

  /* ---------- Formatavimas ---------- */
  const pct = (v, d = 1) => (v === null || v === undefined || isNaN(v) ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d).replace(".", ",")} %`);
  const money = (v) => (v >= 1 ? `$${v.toLocaleString("lt-LT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${Number(v.toPrecision(4))}`);
  const usd0 = (v) => `$${Math.round(v).toLocaleString("lt-LT")}`;
  const name = (s) => s.replace(/USDT$/, "");
  const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const ago = (iso) => {
    if (!iso) return "";
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 60) return `prieš ${Math.max(m, 1)} min.`;
    const h = Math.round(m / 60);
    if (h < 24) return `prieš ${h} val.`;
    return `prieš ${Math.round(h / 24)} d.`;
  };
  const extLink = (a) => (a.kind === "crypto" ? `https://www.tradingview.com/symbols/BINANCE-${a.symbol}/` : `https://finance.yahoo.com/quote/${a.symbol}`);
  // Signalo stiprumas: 0–15 → spalva ir žodis
  const strength = (s, max = 15) => {
    const t = s / max;
    return t >= 0.6 ? ["Stiprus", "s-hi"] : t >= 0.4 ? ["Vidutinis", "s-mid"] : ["Silpnas", "s-lo"];
  };
  const STATUS = { target: ["🎯", "Pasiektas tikslas", "up"], stop: ["🛑", "Suveikė stop", "down"], timeout: ["⌛", "Baigėsi laikas", ""], open: ["⏳", "Atviras", ""] };
  const reasonText = (r) => r.replace(/^\S+\s/, "");          // be emoji pradžioje
  const reasonIco = (r) => r.split(" ")[0];

  /* ---------- Komponentai ---------- */
  function lockHTML(msg = "") {
    return `<form class="sig-lock card" id="sig-lock">
      <span class="sig-lock-ico">${icon("lock", 26)}</span>
      <h2>${esc(window.SIG_LOCK_TITLE || "Asmeniniai signalai")}</h2>
      <p>Šie duomenys užšifruoti. Įvesk slaptažodį, kurį nustatei boto <b>SITE_PASSWORD</b> nustatyme.</p>
      <label class="sr-only" for="sig-pw">Slaptažodis</label>
      <input id="sig-pw" type="password" autocomplete="current-password" placeholder="Slaptažodis" required>
      <label class="sig-remember"><input type="checkbox" id="sig-rem" checked> Atsiminti šiame įrenginyje</label>
      ${msg ? `<p class="sig-err" role="alert">${esc(msg)}</p>` : ""}
      <button class="btn primary" type="submit">Atrakinti</button>
    </form>`;
  }
  function errorText(e) {
    if (e.message === "badpw") return "Neteisingas slaptažodis.";
    if (e.message === "nodata") return "Botas dar neparuošė duomenų svetainei. Patikrink, ar nustatytas SITE_PASSWORD, ir palauk iki valandos.";
    return "Nepavyko įkelti duomenų. Patikrink ryšį ir bandyk dar kartą.";
  }

  function regimeChips(d) {
    const r = d.regime || {};
    const chip = (label, x) => (x ? `<span class="sig-chip ${x.up ? "up" : "down"}">${label}: ${x.up ? "kyla ▲" : "krenta ▼"}<small>${pct(x.ret20)} per 20 d.</small></span>` : "");
    return `<div class="sig-chips">${chip("JAV rinka", r.stocks)}${chip("Kripta", r.crypto)}<span class="sig-chip muted">Atnaujinta ${ago(d.generated_at)}</span></div>`;
  }

  function histLine(a) {
    const cal = _data && _data.calibration && _data.calibration[a.kind === "crypto" ? "crypto" : "stocks"];
    const k = a.score >= 7 ? "7+" : a.score >= 6 ? "6" : a.score >= 5 ? "5" : a.score >= 3 ? "3-4" : null;
    const b = cal && cal.buckets && cal.buckets[k];
    if (!b || !b.n) return "";
    return `<p class="sig-hist">Panašūs signalai istoriškai: <b class="nw ${cls(b.q50)}">${pct(b.q50).replace(" ", "\u00a0")}</b> mediana · <span class="nw">🎯 ${Math.round(b.target * 100)}\u00a0%</span> · <span class="nw">🛑 ${Math.round(b.stop * 100)}\u00a0%</span></p>`;
  }

  function cardHTML(a, max, i) {
    const [word, sc] = strength(a.score, max);
    const up = (a.target / a.price - 1), dn = (a.stop / a.price - 1);
    const reasons = a.reasons || [];
    const co = a.fund && a.fund.name ? a.fund.name : a.kind === "crypto" ? "Kripta" : "Akcija";
    return `<article class="sig-card card" style="--i:${i}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(name(a.symbol))}: pilna analizė">
      <div class="sig-card-top">
        <div class="sig-sym"><b>${esc(name(a.symbol))}</b><small>${esc(co)}</small></div>
        ${spark(a.hist)}
        <div class="sig-px"><b>${money(a.price)}</b><small class="${cls(a.ret_1d)}">${pct(a.ret_1d)} per parą</small></div>
      </div>
      <div class="sig-score ${sc}" title="Balas ${a.score} iš ${max}">
        <span class="sig-bar"><i style="width:${Math.min(100, Math.max(4, a.score / max * 100))}%"></i></span>
        <span class="sig-score-t"><b>${a.score}</b>/${max} · ${word}${a.alert ? ' · <span class="sig-sent">išsiųsta į Telegram</span>' : ""}</span>
      </div>
      <ul class="sig-reasons">${reasons.slice(0, 4).map((r) => `<li><span aria-hidden="true">${reasonIco(r)}</span>${esc(reasonText(r))}</li>`).join("")}
        ${reasons.length > 4 ? `<li class="sig-more"><details><summary>Dar ${reasons.length - 4}</summary><ul>${reasons.slice(4).map((r) => `<li><span aria-hidden="true">${reasonIco(r)}</span>${esc(reasonText(r))}</li>`).join("")}</ul></details></li>` : ""}</ul>
      ${(a.warns || []).length ? `<ul class="sig-warns">${a.warns.map((w) => `<li>${esc(reasonText(w))}</li>`).join("")}</ul>` : ""}
      <div class="sig-levels">
        <span><small>Tikslas</small><b class="up">${money(a.target)}</b><em>${pct(up, 0)}</em></span>
        <span><small>Stop</small><b class="down">${money(a.stop)}</b><em>${pct(dn, 0)}</em></span>
        <span><small>Rizika : grąža</small><b>1 : ${(up / -dn).toFixed(1).replace(".", ",")}</b></span>
      </div>
      ${histLine(a)}
      <span class="sig-open">Pilna analizė ${icon("chevron", 16)}</span>
    </article>`;
  }

  function spark(h) {
    if (!h || h.length < 5) return "";
    const d = h.slice(-60), lo = Math.min(...d), hi = Math.max(...d), W = 90, H = 34;
    const pts = d.map((v, i) => `${(i / (d.length - 1) * W).toFixed(1)},${(H - 2 - (v - lo) / ((hi - lo) || 1) * (H - 4)).toFixed(1)}`).join(" ");
    return `<svg class="sig-spark ${d[d.length - 1] >= d[0] ? "up" : "down"}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }

  // Treniruočių sąskaitos kreivė prieš S&P 500 (abu nuo 100)
  function curveSVG(hist) {
    const h = (hist || []).filter((x) => x[1] && x[2]);
    if (h.length < 2) return "";
    const a = h.map((x) => x[1] / h[0][1] * 100), b = h.map((x) => x[2] / h[0][2] * 100);
    const lo = Math.min(...a, ...b), hi = Math.max(...a, ...b), W = 320, H = 90, pad = 4;
    const xy = (arr) => arr.map((v, i) => `${(i / (arr.length - 1) * W).toFixed(1)},${(H - pad - (v - lo) / ((hi - lo) || 1) * (H - 2 * pad)).toFixed(1)}`).join(" ");
    return `<svg class="sig-curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Treniruočių sąskaita ir S&P 500 nuo pradžios">
      <polyline points="${xy(b)}" class="c-spy"/><polyline points="${xy(a)}" class="c-bot"/></svg>
      <div class="sig-legend"><span><i class="c-bot"></i>Botas</span><span><i class="c-spy"></i>S&amp;P 500</span></div>`;
  }

  function paperHTML(p) {
    if (!p) return "";
    const beat = p.spy_ret === null || p.spy_ret === undefined ? null : p.ret - p.spy_ret;
    const closed = p.closed || [];
    const wins = closed.filter((c) => c.pnl > 0).length;
    return `<section class="card sig-paper">
      <div class="sig-paper-top">
        <div><small>Treniruočių sąskaita · nuo ${esc(p.start)}</small><b class="sig-eq">${usd0(p.equity)}</b>
          <span class="${cls(p.ret)}">${pct(p.ret)}</span>${p.spy_ret !== null && p.spy_ret !== undefined ? ` <span class="muted">· S&amp;P 500 ${pct(p.spy_ret)}</span>` : ""}</div>
        ${beat === null ? "" : `<span class="sig-verdict ${beat >= 0 ? "up" : "down"}">${beat >= 0 ? "Lenkia rinką" : "Atsilieka nuo rinkos"}<small>${pct(beat)}</small></span>`}
      </div>
      ${curveSVG(p.history)}
      <div class="sig-stats">
        <span><small>Uždaryta</small><b>${closed.length}</b></span>
        <span><small>Laimėta</small><b>${closed.length ? Math.round(wins / closed.length * 100) + " %" : "–"}</b></span>
        <span><small>Atviros</small><b>${(p.positions || []).length}</b></span>
        <span><small>Grynieji</small><b>${usd0(p.cash)}</b></span>
      </div>
      ${(p.positions || []).length ? `<ul class="sig-pos">${p.positions.map((x) => {
        const r = x.last / x.entry - 1;
        const span = x.target - x.stop, at = span > 0 ? Math.min(100, Math.max(0, (x.last - x.stop) / span * 100)) : 50;
        return `<li><b>${esc(name(x.symbol))}</b><span class="sig-track" title="Kaina tarp stop ir tikslo"><i style="left:${at}%"></i></span><span class="${cls(r)}">${pct(r)}</span></li>`;
      }).join("")}</ul>` : `<p class="muted sig-empty">Atvirų pozicijų nėra. Botas perka signalus nuo ${esc(String(_data?.settings?.paper_min_score ?? 7))} balo.</p>`}
    </section>`;
  }

  function journalHTML(rows) {
    if (!rows || !rows.length) return `<p class="muted sig-empty">Kai botas išsiųs pirmuosius signalus, čia matysi, kaip jiems sekėsi.</p>`;
    const closed = rows.filter((r) => r.status !== "open");
    const avg = closed.length ? closed.reduce((t, r) => t + r.ret, 0) / closed.length : null;
    const win = closed.length ? closed.filter((r) => r.ret > 0).length / closed.length : null;
    const list = [...rows].sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, 40);
    return `<div class="sig-stats sig-stats-j">
        <span><small>Signalų</small><b>${rows.length}</b></span>
        <span><small>Uždaryta</small><b>${closed.length}</b></span>
        <span><small>Laimėta</small><b>${win === null ? "–" : Math.round(win * 100) + " %"}</b></span>
        <span><small>Vid. sandoris</small><b class="${cls(avg)}">${pct(avg)}</b></span>
      </div>
      <ul class="grp sig-journal">${list.map((r) => {
        const [ico, label, c] = STATUS[r.status] || STATUS.open;
        return `<li class="row"><div class="row-main"><span class="row-ico sig-ico" title="${label}">${ico}</span>
          <span class="row-txt"><b>${esc(name(r.symbol))}</b><small>${esc(r.date)} · ${r.setup === "earnings" ? "po ataskaitos" : `balas ${r.score}`}</small></span>
          <span class="row-val"><span class="${r.status === "open" ? "muted" : cls(r.ret)}">${r.status === "open" ? "atviras" : pct(r.ret)}</span><small class="muted">${r.status === "open" ? "" : `${r.days} d. · ${label.toLowerCase()}`}</small></span></div></li>`;
      }).join("")}</ul>`;
  }

  function catalystsHTML(list) {
    if (!list || !list.length) return `<p class="muted sig-empty">Per 30 dienų įvykių dar nėra.</p>`;
    const val = (x) => (x.value ? ` · $${x.value >= 1e6 ? (x.value / 1e6).toFixed(1).replace(".", ",") + " mln." : Math.round(x.value / 1e3) + " tūkst."}` : "");
    return `<ul class="grp sig-cats">${list.slice(0, 30).map((x) => `<li class="row"><div class="row-main">
        <span class="row-ico sig-ico">${x.kind === "insider" ? "👤" : x.dir > 0 ? "🔔" : "⚠️"}</span>
        <span class="row-txt"><b>${esc(x.ticker)}</b><small>${esc(x.label)}${x.owner ? ` · ${esc(x.owner.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()))}` : ""}${val(x)}</small></span>
        <span class="row-val"><small class="muted">${ago(x.at)}</small></span></div></li>`).join("")}</ul>`;
  }


  /* ---------- „Wow“ komponentai ---------- */
  const bucketOf = (a) => { const cal = _data && _data.calibration && _data.calibration[a.kind === "crypto" ? "crypto" : "stocks"]; const k = a.score >= 7 ? "7+" : a.score >= 6 ? "6" : a.score >= 5 ? "5" : a.score >= 3 ? "3-4" : null; return cal && cal.buckets && k ? cal.buckets[k] : null; };
  function ring(score, max, size = 84) {
    const r = size / 2 - 7, c = 2 * Math.PI * r, t = Math.max(0, Math.min(1, score / max));
    const col = t >= 0.6 ? "var(--up)" : t >= 0.4 ? "var(--amber)" : "var(--muted)";
    return `<svg class="sig-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Balas ${score} iš ${max}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="rg-bg"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="rg-fg" style="stroke:${col};stroke-dasharray:${(c * t).toFixed(1)} ${c.toFixed(1)};--c:${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <text x="50%" y="50%" dy=".35em" text-anchor="middle">${score}</text></svg>`;
  }
  function chipLabel(r) {
    const t = r.replace(/^\S+\s/, "");
    let m;
    if ((m = t.match(/Apimtis ×([\d.]+)/))) return ["Prekyba ×" + m[1].replace(".", ","), "g"];
    if ((m = t.match(/\+([\d.]+) % per 3 d/))) return [`+${m[1].replace(".", ",")} % per 3 d.`, "g"];
    if (/Pramušė/.test(t)) return ["Naujas mėn. aukštumas", "g"];
    if (/Kylanti tendencija/.test(t)) return ["Kylanti tendencija", "g"];
    if ((m = t.match(/Stipresnė už rinką: ([+−-]?\d+)/))) return [`Lenkia rinką ${m[1]} %`, "g"];
    if (/prie dienos maksimumo/.test(t)) return ["Pirkėjai kontroliuoja", "g"];
    if ((m = t.match(/Reddit paminėjimai ×([\d.]+)/))) return ["Reddit ×" + m[1].replace(".", ","), "w"];
    if ((m = t.match(/Insideriai pirko.*?(\d+) asm/))) return [`${m[1]} insideriai pirko`, "g"];
    if (/Rutininiai insiderių/.test(t)) return ["Rutininiai insideriai", "n"];
    if ((m = t.match(/Neseniai: (.*)/))) return [m[1].length > 28 ? m[1].slice(0, 26) + "…" : m[1], "g"];
    if ((m = t.match(/EPS.*?([+−-]\d+) %/))) return [`Viršijo prognozę ${m[1]} %`, "g"];
    if ((m = t.match(/RSI (\d+)/))) return ["Perkaitusi (RSI " + m[1] + ")", "w"];
    if (/Bendra rinka krenta/.test(t)) return ["Rinka krenta", "w"];
    if ((m = t.match(/Ataskaita po (\d+) d/))) return [`Ataskaita po ${m[1]} d.`, "w"];
    return [t.length > 28 ? t.slice(0, 26) + "…" : t, "n"];
  }
  function outcomeBar(b, a) {
    if (!b || !b.n) return "";
    const up = a.target / a.price - 1, dn = a.stop / a.price - 1;
    return `<div class="sig-out"><small>Kaip baigdavosi panašūs signalai (${b.n} atv.)</small>
      <div class="sig-out-bar"><span class="o-t" style="flex:${b.target}"></span><span class="o-w" style="flex:${b.timeout}"></span><span class="o-s" style="flex:${b.stop}"></span></div>
      <div class="sig-out-l"><span><b class="up">${Math.round(b.target * 100)} %</b> tikslas ${pct(up, 0)}</span><span>${Math.round(b.timeout * 100)} % laukė</span><span><b class="down">${Math.round(b.stop * 100)} %</b> stop ${pct(dn, 0)}</span></div></div>`;
  }
  function aiQuestion(a) {
    const rs = (a.reasons || []).map((r) => r.replace(/^\S+\s/, "")).join("; "), ws = (a.warns || []).map((r) => r.replace(/^\S+\s/, "")).join("; ");
    return `Išanalizuok ${name(a.symbol)}${a.fund && a.fund.name ? ` (${a.fund.name})` : ""}. Mano signalų botas davė balą ${a.score}/15. Priežastys: ${rs}.${ws ? ` Rizikos: ${ws}.` : ""} Kaina ${money(a.price)}, tikslas ${money(a.target)}, stop ${money(a.stop)}. Kodėl ji gali kilti, kas gali nepavykti ir ką verta patikrinti prieš perkant?`;
  }
  function heroHTML(a, max, compact = false) {
    if (!a) return "";
    const b = bucketOf(a), chips = [...(a.reasons || []), ...(a.warns || [])].map(chipLabel).slice(0, compact ? 4 : 6);
    const line = a.ai && a.ai.kodel ? a.ai.kodel : (a.reasons || []).slice(0, 2).map((r) => r.replace(/^\S+\s/, "")).join(" · ");
    const co = a.fund && a.fund.name ? a.fund.name : a.name || (a.kind === "crypto" ? "Kriptovaliuta" : "Akcija");
    return `<div class="sig-hero card${compact ? " compact" : ""}" data-sym="${esc(a.symbol)}">
      <div class="sig-hero-tag">${icon("signals", 15)} Dienos pasirinkimas</div>
      <div class="sig-hero-top">${ring(a.score, max, compact ? 72 : 88)}
        <div class="sig-hero-id"><b>${esc(name(a.symbol))}</b><small>${esc(co)} · ${money(a.price)} <span class="nw ${cls(a.ret_1d)}">${pct(a.ret_1d)}</span></small>
        ${line ? `<p>${esc(line.length > 190 ? line.slice(0, 188) + "…" : line)}</p>` : ""}</div></div>
      <div class="sig-hero-chips">${chips.map(([t, c]) => `<span class="sc-${c}">${esc(t)}</span>`).join("")}</div>
      ${outcomeBar(b, a)}
      ${compact ? "" : `<div class="sig-hero-btns"><button type="button" class="btn primary sig-open-hero">Pilna analizė</button><button type="button" class="btn sig-ask" hidden>${icon("spark", 18)} Klausk AI</button></div>`}
    </div>`;
  }
  function scanLine(d) {
    const st = d.stats || {}, total = (st.stocks || 0) + (st.crypto || 0);
    const strong = (d.ranked || []).filter((a) => a.score >= (d.settings?.paper_min_score ?? 7)).length;
    if (!total) return "";
    return `<p class="sig-scan"><span class="pulse-dot"></span><span>Šiandien peržiūrėta <b>${total.toLocaleString("lt-LT")}</b> akcijų ir kriptovaliutų → <b>${strong}</b> ${strong === 1 ? "stiprus kandidatas" : "stiprūs kandidatai"}</span></p>`;
  }
  function radarHTML(d, k = "all") {
    const pts = (d.radar || []).filter((p) => p[2] !== null && p[3] !== null && (k === "all" || (k === "crypto") === (p[1] === 1)));
    if (pts.length < 5) return `<p class="muted sig-empty">Radaras atsiras po kito skenavimo.</p>`;
    const W = 340, H = 230, L = 34, B = 26, T = 8, R = 8;
    const xv = (v) => Math.log10(Math.max(0.3, Math.min(10, v)));            // apimtis ×0,3…×10 (log)
    const X = (v) => L + (xv(v) - Math.log10(0.3)) / (1 - Math.log10(0.3)) * (W - L - R);
    const Y = (v) => T + (1 - (Math.max(-0.15, Math.min(0.25, v)) + 0.15) / 0.4) * (H - T - B);
    const ranked = new Set((d.ranked || []).map((a) => a.symbol));
    const top = [...pts].sort((p, q) => q[5] - p[5]).slice(0, 8).map((p) => p[0]);
    const dot = (p) => { const sc = p[5], r = sc >= 7 ? 7 : sc >= 5 ? 5.5 : sc >= 3 ? 4 : 2.6; const c = sc >= 7 ? "r-hi" : sc >= 5 ? "r-mid" : sc >= 3 ? "r-lo" : "r-0";
      return `<circle cx="${X(p[2]).toFixed(1)}" cy="${Y(p[3]).toFixed(1)}" r="${r}" class="${c}${ranked.has(p[0]) ? " r-click" : ""}" data-s="${esc(p[0])}"><title>${esc(name(p[0]))}: balas ${sc}, prekyba ×${p[2]}, ${pct(p[3])} per 3 d.</title></circle>`; };
    const sorted = [...pts].sort((p, q) => p[5] - q[5]);
    // Pavadinimai stipriausiems, be persidengimų (praleidžiam, jei per arti jau padėto)
    const placed = [];
    const labels = [...pts].sort((p, q) => q[5] - p[5]).filter((p) => top.includes(p[0])).map((p) => {
      let x = X(p[2]) + 8, y = Y(p[3]) + 4;
      const nm = name(p[0]), w = nm.length * 6.6;
      if (x + w > W - R) x = X(p[2]) - 8 - w;
      if (placed.some(([px, py, pw]) => Math.abs(py - y) < 12 && x < px + pw && px < x + w)) return "";
      placed.push([x, y, w]);
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="r-lab">${esc(nm)}</text>`;
    }).join("");
    const gx = [0.5, 1, 2, 5, 10].map((v) => `<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}" class="r-grid"/><text x="${X(v)}" y="${H - 8}" text-anchor="${v === 10 ? "end" : "middle"}" class="r-ax">×${String(v).replace(".", ",")}</text>`).join("");
    const gy = [-0.1, 0, 0.1, 0.2].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="r-grid${v === 0 ? " r-zero" : ""}"/><text x="${L - 4}" y="${Y(v) + 4}" text-anchor="end" class="r-ax">${v > 0 ? "+" : ""}${Math.round(v * 100)}%</text>`).join("");
    return `<svg class="sig-radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rinkos radaras: ${pts.length} simbolių pagal prekybos apimtį ir 3 d. pokytį">
      <rect x="${X(2.5)}" y="${T}" width="${W - R - X(2.5)}" height="${Y(0.05) - T}" class="r-hot"/><text x="${W - R - 4}" y="${T + 14}" text-anchor="end" class="r-hot-t">karšta zona</text>
      ${gx}${gy}${sorted.map(dot).join("")}${labels}</svg>
      <div class="sig-radar-l"><span><i class="r-hi"></i>balas 7+</span><span><i class="r-mid"></i>5–6</span><span><i class="r-lo"></i>3–4</span><span><i class="r-0"></i>kiti</span><span class="muted">→ prekyba, ↑ kilimas per 3 d.</span></div>`;
  }
  function streakHTML(rows) {
    const closed = (rows || []).filter((r) => r.status !== "open").sort((x, y) => (x.date > y.date ? 1 : -1)).slice(-10);
    if (!closed.length) return "";
    const w = closed.filter((r) => r.ret > 0).length;
    return `<div class="sig-streak card"><small>Paskutiniai ${closed.length} uždaryti signalai</small>
      <div class="sig-streak-b">${closed.map((r) => `<span class="${r.ret > 0 ? "s-w" : r.ret < 0 ? "s-l" : ""}" title="${esc(name(r.symbol))} ${pct(r.ret)}"></span>`).join("")}</div>
      <small>${w} laimėti · ${closed.length - w} pralaimėti</small></div>`;
  }
  function holdings() {
    try { return (JSON.parse(localStorage.getItem("investai.portfolio.v1") || "{}").holdings || []).map((h) => String(h.s || "").split(":").pop()).filter((s) => s && s !== "CASH")
      .map((s) => (/USD$/.test(s) && !/USDT$/.test(s) ? s + "T" : s.replace(/\.\w+$/, ""))); } catch { return []; }
  }
  function portfolioHTML(d) {
    const hs = holdings();
    if (!hs.length) return "";
    const rows = hs.map((s) => {
      const r = (d.ranked || []).find((a) => a.symbol === s || name(a.symbol) === name(s));
      const c = (d.catalysts || []).filter((x) => x.ticker === s || x.ticker === name(s));
      const p = (d.paper?.positions || []).find((x) => x.symbol === s);
      if (!r && !c.length && !p) return null;
      const bits = [r ? `balas ${r.score}` : "", ...c.slice(0, 2).map((x) => `${x.kind === "insider" ? "👤" : x.dir > 0 ? "🔔" : "⚠️"} ${x.label}`), p ? "🧪 botas turi" : ""].filter(Boolean);
      return `<li class="row"><div class="row-main${r ? " sig-pf-open" : ""}" data-s="${esc(r ? r.symbol : s)}"><span class="row-ico sig-ico">${r && r.score >= 7 ? "🔥" : c.some((x) => x.dir < 0) ? "⚠️" : "📌"}</span>
        <span class="row-txt"><b>${esc(name(s))}</b><small>${esc(bits.join(" · "))}</small></span>${r ? `<span class="row-val"><span class="${cls(r.ret_1d)}">${pct(r.ret_1d)}</span></span>` : ""}</div></li>`;
    }).filter(Boolean);
    return `<section class="grp-wrap"><div class="grp-head"><h2>Tavo portfelis</h2><span class="grp-note">${hs.length} pozicijos</span></div>
      ${rows.length ? `<ul class="grp">${rows.join("")}</ul>` : `<p class="muted sig-empty">Tavo akcijoms šiuo metu ypatingų signalų ar įvykių nėra – gera žinia.</p>`}</section>`;
  }

  /* ---------- Puslapis ---------- */
  async function page() {
    const root = $("#sig-root");
    const showLock = (msg) => {
      root.innerHTML = lockHTML(msg);
      $("#sig-lock").addEventListener("submit", async (e) => {
        e.preventDefault();
        const pw = $("#sig-pw").value;
        const btn = $("#sig-lock button[type=submit]");
        btn.disabled = true; btn.textContent = "Tikrinama…";
        try { await load(pw); setPw(pw, $("#sig-rem").checked); render(); }
        catch (err) { showLock(errorText(err)); }
      });
      setTimeout(() => $("#sig-pw") && $("#sig-pw").focus(), 50);
    };
    const render = () => {
      const d = _data, max = d.settings?.max_score || 15;
      const ranked = d.ranked || [];
      const pick = ranked[0];
      root.innerHTML = `${scanLine(d)}${regimeChips(d)}
        ${heroHTML(pick, max)}
        ${portfolioHTML(d)}
        <section class="grp-wrap">
          <div class="grp-head"><h2>Rinkos radaras</h2>
            <div class="seg seg-sm" id="rad-seg" role="group" aria-label="Radaras"><button type="button" data-k="all" aria-pressed="true">Visi</button><button type="button" data-k="stock" aria-pressed="false">Akcijos</button><button type="button" data-k="crypto" aria-pressed="false">Kripta</button></div></div>
          <div class="card sig-radar-wrap" id="radar"></div>
        </section>
        <section class="grp-wrap">
          <div class="grp-head"><h2>Visi kandidatai</h2>
            <div class="seg seg-sm" id="sig-seg" role="group" aria-label="Rodyti"><button type="button" data-k="all" aria-pressed="true">Visi</button><button type="button" data-k="stock" aria-pressed="false">Akcijos</button><button type="button" data-k="crypto" aria-pressed="false">Kripta</button></div>
          </div>
          <p class="sig-note">Surikiuota pagal balą. Signalas į Telegram siunčiamas nuo ${d.settings?.min_score ?? 5} balo, treniruočių sąskaita perka nuo ${d.settings?.paper_min_score ?? 7}.${d.scan_at ? ` Skenuota ${ago(d.scan_at)}` : ""}</p>
          <div class="sig-grid" id="sig-list"></div>
        </section>
        <section class="grp-wrap"><div class="grp-head"><h2>Boto rezultatai</h2></div>
          ${paperHTML(d.paper)}${streakHTML(d.signals)}</section>
        <div class="app-grid">
          <div class="app-col"><section class="grp-wrap"><div class="grp-head"><h2>Rezultatų žurnalas</h2></div>${journalHTML(d.signals)}</section></div>
          <div class="app-col"><section class="grp-wrap"><div class="grp-head"><h2>Insideriai ir įvykiai</h2><span class="grp-note">30 d.</span></div>${catalystsHTML(d.catalysts)}</section></div>
        </div>
        <p class="sig-foot">Tai tavo asmeninio boto signalai: neįprasto aktyvumo požymiai, o ne investavimo rekomendacijos. Istoriniai ir treniruočių rezultatai negarantuoja ateities grąžos.
          <button type="button" class="linkish" id="sig-out">Užrakinti šiame įrenginyje</button></p>`;
      const bySym = (s) => ranked.find((a) => a.symbol === s);
      const openSym = (s) => { const a = bySym(s); if (a && typeof SIGD !== "undefined") SIGD.open(a, d); };
      // Dienos pasirinkimas
      const hero = $(".sig-hero", root);
      if (hero) {
        $(".sig-open-hero", hero).addEventListener("click", () => openSym(pick.symbol));
        const ask = $(".sig-ask", hero);
        const wire = () => { if (typeof window.openAI === "function") { ask.hidden = false; ask.onclick = () => window.openAI(aiQuestion(pick)); return true; } return false; };
        if (!wire()) { let n = 0; const t = setInterval(() => { if (wire() || ++n > 20) clearInterval(t); }, 300); }
      }
      // Radaras
      const drawRadar = (k) => { $("#radar").innerHTML = radarHTML(d, k); document.querySelectorAll("#rad-seg [data-k]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === k))); };
      $("#rad-seg").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) drawRadar(b.dataset.k); });
      $("#radar").addEventListener("click", (e) => { const c = e.target.closest("[data-s]"); if (c) openSym(c.dataset.s); });
      drawRadar("all");
      root.addEventListener("click", (e) => { const r = e.target.closest(".sig-pf-open"); if (r) openSym(r.dataset.s); });
      // Kandidatai
      let shown = [];
      const openAt = (el) => { const c = el.closest(".sig-card"); if (c && typeof SIGD !== "undefined") SIGD.open(shown[+c.dataset.i], d); };
      $("#sig-list").addEventListener("click", (e) => { if (!e.target.closest("summary, a")) openAt(e.target); });
      $("#sig-list").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("sig-card")) { e.preventDefault(); openAt(e.target); } });
      const draw = (k) => {
        const list = shown = ranked.filter((a) => k === "all" || a.kind === k);
        $("#sig-list").innerHTML = list.length ? list.map((a, i) => cardHTML(a, max, i)).join("") : `<p class="muted sig-empty">Šiuo metu kandidatų nėra.</p>`;
        document.querySelectorAll("#sig-seg [data-k]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === k)));
      };
      $("#sig-seg").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) draw(b.dataset.k); });
      draw("all");
      $("#sig-out").addEventListener("click", () => { forget(); showLock(); });
    };
    try { await load(); render(); }
    catch (e) { showLock(e.message === "locked" ? "" : errorText(e)); }
  }

  /* ---------- Pagrindinio puslapio kortelė ---------- */
  async function teaser(el) {
    if (!el) return;
    const locked = () => {
      el.innerHTML = `<a class="grp grp-pad sig-tz-lock" href="signalai.html"><span class="pf-cta-ico">${icon("lock", 20)}</span>
        <span><b>Atrakink savo signalus</b><small>Kandidatai, insideriai ir treniruočių sąskaitos rezultatai.</small></span>${icon("chevron", 18)}</a>`;
    };
    if (!getPw()) return locked();
    try {
      const d = await load(), max = d.settings?.max_score || 15;
      const p = d.paper, pick = (d.ranked || [])[0], br = d.briefing;
      const brHTML = br && br.antraste ? `<div class="card sig-brief"><div class="sig-hero-tag">${icon("spark", 15)} Rytinis briefing'as · ${esc(br.date || "")}</div>
        <b>${esc(br.antraste)}</b><p>${esc(br.tekstas || "")}</p>
        ${br.stebeti ? `<ul>${br.stebeti.split(";").map((x) => x.trim()).filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>` : "";
      el.innerHTML = `${brHTML}<a class="sig-tz-link" href="signalai.html">${scanLine(d)}${heroHTML(pick, max, true) || `<p class="muted sig-empty">Šiandien kandidatų nėra.</p>`}</a>
        ${p ? `<a class="grp sig-tz" href="signalai.html"><span class="sig-tz-paper"><small>Treniruočių sąskaita</small><b>${usd0(p.equity)}</b><span class="${cls(p.ret)}">${pct(p.ret)}</span>${p.spy_ret !== null && p.spy_ret !== undefined ? `<span class="muted">S&amp;P ${pct(p.spy_ret)}</span>` : ""}</span>
        <span class="sig-tz-foot">Atnaujinta ${ago(d.generated_at)} · visi signalai ${icon("chevron", 16)}</span></a>` : ""}`;
    } catch (e) { e.message === "badpw" ? (forget(), locked()) : (el.innerHTML = `<p class="muted sig-empty">${esc(errorText(e))}</p>`); }
  }

  // Kitiems užšifruotiems failams (pvz. multibagger radarui) – tas pats slaptažodis
  async function loadUrl(url, pw) {
    pw = pw || getPw();
    if (!pw) throw new Error("locked");
    const r = await fetch(`${url}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
    if (r.status === 404) throw new Error("nodata");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const enc = await r.json();
    try { return await decrypt(enc, pw); } catch { throw new Error("badpw"); }
  }
  return { page, teaser, loadUrl, lockHTML, setPw, forget, errorText, ring, pct, cls, ago, _decrypt: decrypt };
})();
async function pageSignals() { await SIG.page(); }
