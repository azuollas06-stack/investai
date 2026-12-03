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
      <h2>Asmeniniai signalai</h2>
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
      root.innerHTML = `${regimeChips(d)}
        ${paperHTML(d.paper)}
        <section class="grp-wrap">
          <div class="grp-head"><h2>Šiandienos kandidatai</h2>
            <div class="seg seg-sm" id="sig-seg" role="group" aria-label="Rodyti"><button type="button" data-k="all" aria-pressed="true">Visi</button><button type="button" data-k="stock" aria-pressed="false">Akcijos</button><button type="button" data-k="crypto" aria-pressed="false">Kripta</button></div>
          </div>
          <p class="sig-note">Surikiuota pagal balą. Signalas į Telegram siunčiamas nuo ${d.settings?.min_score ?? 5} balo, treniruočių sąskaita perka nuo ${d.settings?.paper_min_score ?? 7}.${d.scan_at ? ` Skenuota ${ago(d.scan_at)}` : ""}</p>
          <div class="sig-grid" id="sig-list"></div>
        </section>
        <div class="app-grid">
          <div class="app-col"><section class="grp-wrap"><div class="grp-head"><h2>Rezultatų žurnalas</h2></div>${journalHTML(d.signals)}</section></div>
          <div class="app-col"><section class="grp-wrap"><div class="grp-head"><h2>Insideriai ir įvykiai</h2><span class="grp-note">30 d.</span></div>${catalystsHTML(d.catalysts)}</section></div>
        </div>
        <p class="sig-foot">Tai tavo asmeninio boto signalai: neįprasto aktyvumo požymiai, o ne investavimo rekomendacijos. Istoriniai ir treniruočių rezultatai negarantuoja ateities grąžos.
          <button type="button" class="linkish" id="sig-out">Užrakinti šiame įrenginyje</button></p>`;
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
      const top = (d.ranked || []).slice(0, 3), p = d.paper;
      el.innerHTML = `<a class="grp sig-tz" href="signalai.html">
        ${p ? `<span class="sig-tz-paper"><small>Treniruočių sąskaita</small><b>${usd0(p.equity)}</b><span class="${cls(p.ret)}">${pct(p.ret)}</span>${p.spy_ret !== null && p.spy_ret !== undefined ? `<span class="muted">S&amp;P ${pct(p.spy_ret)}</span>` : ""}</span>` : ""}
        ${top.length ? top.map((a) => { const [, sc] = strength(a.score, max); return `<span class="sig-tz-row"><b>${esc(name(a.symbol))}</b><span class="sig-bar ${sc}"><i style="width:${Math.min(100, a.score / max * 100)}%"></i></span><span class="sig-tz-s">${a.score}</span><span class="${cls(a.ret_1d)}">${pct(a.ret_1d)}</span></span>`; }).join("") : `<span class="muted sig-empty">Šiandien kandidatų nėra.</span>`}
        <span class="sig-tz-foot">Atnaujinta ${ago(d.generated_at)} ${icon("chevron", 16)}</span></a>`;
    } catch (e) { e.message === "badpw" ? (forget(), locked()) : (el.innerHTML = `<p class="muted sig-empty">${esc(errorText(e))}</p>`); }
  }

  return { page, teaser, _decrypt: decrypt };
})();
async function pageSignals() { await SIG.page(); }
