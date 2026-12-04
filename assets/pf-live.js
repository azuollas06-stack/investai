// InvestAI portfelis: „+“ (pirkau / pardaviau) ir gyvas brokerių prijungimas (Trading 212, Binance, Interactive Brokers).
// Naudoja portfolio.js globalius: state, commit, picker, resolveTyped, findAsset, ticker, csvSymbol, customId, fxEur, valueOf,
// PRICES_PF, TO_EUR, CASH, isDemo, r2, money, showPTab, flag. Brokerių raktai saugomi TIK šioje naršyklėje.
"use strict";

const PFLIVE = (() => {
  const BK = "investai.brokers.v1";
  const BROKERS = {
    t212: {
      name: "Trading 212", short: "T212", color: "#00a7e1", k1: "API Key", k2: "API Secret",
      steps: [
        "Trading 212 programėlėje atidaryk <b>Settings</b> (nustatymai) → <b>API (Beta)</b>.",
        "Spausk <b>Generate API key</b>, pavadinimas – „InvestAI“.",
        "Leidimai: pažymėk <b>tik</b> „Account data“ ir „Portfolio“. <b>Nežymėk</b> „Orders execute“ – tada niekas negalės nieko pirkti ar parduoti.",
        "Nukopijuok <b>API Key</b> ir <b>API Secret</b> (secret rodomas tik vieną kartą) ir įklijuok žemiau.",
      ],
      note: "Veikia „Invest“ ir „Stocks ISA“ sąskaitoms (ne CFD).",
    },
    binance: {
      name: "Binance", short: "BN", color: "#f0b90b", k1: "API Key", k2: "Secret Key",
      steps: [
        "Binance programėlėje: profilis → <b>API Management</b> → <b>Create API</b> → „System generated“.",
        "Pavadinimas – „InvestAI“, patvirtink saugumo kodu.",
        "Palik pažymėtą <b>tik „Enable Reading“</b>. Nežymėk „Spot &amp; Margin Trading“ ir „Withdrawals“ – su tokiu raktu niekas negali prekiauti ar išsiimti pinigų.",
        "Nukopijuok <b>API Key</b> ir <b>Secret Key</b> ir įklijuok žemiau.",
      ],
      note: "Skaičiuojama spot, funding ir „Simple Earn Flexible“ piniginė. Stablecoin'ai rodomi kaip grynieji.",
    },
    ibkr: {
      name: "Interactive Brokers", short: "IB", color: "#d81222", k1: "Flex Token", k2: "Query ID", num: true,
      steps: [
        "Client Portal → <b>Performance &amp; Reports</b> → <b>Flex Queries</b> → „Activity Flex Query“ <b>+</b>.",
        "Pažymėk skiltis <b>Open Positions</b> (Summary) ir <b>Cash Report</b>, formatas <b>XML</b>, išsaugok. Nusirašyk <b>Query ID</b>.",
        "Toje pačioje vietoje: <b>Flex Web Service Configuration</b> → įjunk → <b>Generate token</b>.",
        "Įklijuok Token ir Query ID žemiau. Flex ataskaitos tik skaitomos – prekiauti per jas neįmanoma.",
      ],
      note: "IBKR ataskaitą ruošia 5–20 s, todėl atnaujinimas trunka ilgiau.",
    },
  };
  let API = null;
  const api = async () => {
    if (API) return API;
    try { API = (await (await fetch("data/ai.json", { cache: "no-store" })).json()).url; } catch { API = "https://investai-ai.azuollas06.workers.dev"; }
    return API;
  };
  const saved = () => { try { return JSON.parse(localStorage.getItem(BK) || "{}"); } catch { return {}; } };
  const store = (o) => { try { localStorage.setItem(BK, JSON.stringify(o)); } catch {} };
  const status = {};          // kind -> {busy, err}
  const ago = (iso) => {
    if (!iso) return "–";
    const m = (Date.now() - Date.parse(iso)) / 60000;
    return m < 1 ? "ką tik" : m < 60 ? `prieš ${Math.round(m)} min.` : m < 1440 ? `prieš ${Math.round(m / 60)} val.` : `prieš ${Math.round(m / 1440)} d.`;
  };
  const nf = (v, d = 2) => (+v).toLocaleString("lt-LT", { maximumFractionDigits: d });

  /* ---------- Bendras „sheet“ ---------- */
  function sheet(html, cls = "") {
    document.querySelectorAll("dialog.pl-sheet").forEach((d) => d.remove());
    const d = document.createElement("dialog");
    d.className = `sheet pl-sheet ${cls}`;
    d.innerHTML = html;
    document.body.appendChild(d);
    d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) close(d); });
    d.addEventListener("close", () => d.remove());
    d.showModal();
    return d;
  }
  function close(d) { d.classList.add("closing"); setTimeout(() => { try { d.close(); } catch {} d.remove(); }, 150); }
  const head = (t) => `<div class="sheet-head"><b>${t}</b><button type="button" class="icon-btn" data-close aria-label="Uždaryti">✕</button></div>`;

  function toast(msg, undo) {
    document.querySelectorAll(".pf-toast").forEach((t) => t.remove());
    const t = document.createElement("div");
    t.className = "pf-toast pl-toast"; t.setAttribute("role", "status");
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Atšaukti</button>' : ""}`;
    document.body.append(t);
    if (undo) t.querySelector("button").addEventListener("click", () => { undo(); t.remove(); });
    setTimeout(() => t.remove(), undo ? 7000 : 3500);
  }

  /* ---------- Meniu „+“ ---------- */
  function menu() {
    const d = sheet(`${head("Ką nori padaryti?")}
      <div class="pl-menu">
        <button type="button" data-a="buy"><span class="pl-mi up">＋</span><span><b>Pirkau</b><small>Pridėk pirkimą: kiekis, kaina, data</small></span></button>
        <button type="button" data-a="sell"><span class="pl-mi down">−</span><span><b>Pardaviau</b><small>Sumažink poziciją, pamatyk pelną</small></span></button>
        <button type="button" data-a="connect"><span class="pl-mi live">⚡</span><span><b>Prijungti brokerį gyvai</b><small>Trading 212, Binance, Interactive Brokers</small></span></button>
        <button type="button" data-a="import"><span class="pl-mi">⤒</span><span><b>Importuoti CSV ar nuotrauką</b><small>Revolut, Swedbank, SEB, Lightyear ir kt.</small></span></button>
      </div>`);
    d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      const a = b.dataset.a;
      close(d);
      setTimeout(() => (a === "buy" || a === "sell" ? txSheet(a) : a === "connect" ? connectSheet() : importAny()), 170);
    });
  }
  function importAny() {
    const inp = $("#v-result").hidden ? $("#csv") : $("#csv2");
    if (!$("#v-result").hidden) { showPTab("positions"); $("#d-positions").open = true; $("#d-positions").scrollIntoView({ block: "start", behavior: "smooth" }); }
    else window.scrollTo({ top: 0, behavior: "smooth" });
    if (inp) inp.click();
  }

  /* ---------- Pirkau / pardaviau ---------- */
  const CURS = ["EUR", "USD", "GBP", "GBp", "SEK", "NOK", "DKK", "CHF"];
  const own = (s) => state.holdings.find((h) => h.s === s && !h.b);
  function curPrice(s) { const p = PRICES_PF.items && PRICES_PF.items[s]; return p && p.price ? p : null; }
  // Jei pozicija buvo įvesta tik suma (iš nuotraukos), apskaičiuojam kiekį ir vidutinę kainą pagal dabartinę kainą
  function ensureQty(h, fallbackPx, cur) {
    if (h.qty > 0) return true;
    const p = curPrice(h.s);
    const px = p ? p.price : fallbackPx, pc = p ? p.cur : cur;
    if (!(px > 0) || !fxEur(pc)) return false;
    h.qty = h.value / (px * fxEur(pc));
    const costEur = typeof h.pnl === "number" ? h.value - h.pnl : h.value;
    h.avg = costEur / h.qty / fxEur(pc);
    h.pcur = pc;
    return true;
  }
  function revalue(h, lastPx, cur) {
    const v = valueOf(h.qty, h.avg, h.pcur, h.s);
    if (v) { h.value = r2(v.value); h.auto = true; if (v.pnlPct !== null) { h.pnlPct = r2(v.pnlPct); h.pnl = r2(v.value - v.value / (1 + v.pnlPct / 100)); } return; }
    const px = lastPx, f = fxEur(cur) || 1;
    h.value = r2(h.qty * px * f);
    if (h.avg > 0 && (!h.pcur || h.pcur === cur)) { h.pnlPct = r2((px / h.avg - 1) * 100); h.pnl = r2(h.value - h.value / (1 + h.pnlPct / 100)); }
  }
  function applyTx(t) {
    const before = JSON.stringify({ holdings: state.holdings, tx: state.tx || [] });
    const f = fxEur(t.cur) || 1;
    const gross = t.q * t.px;
    let h = own(t.s), msg = "";
    if (t.k === "buy") {
      const costCur = gross + t.fee;
      if (!h) {
        h = { s: t.s, ...(t.n && !findAsset(t.s) ? { n: t.n } : {}), qty: t.q, avg: costCur / t.q, pcur: t.cur, value: 0 };
        if (t.s.startsWith("X:")) { h.custom = true; h.unknown = true; }
        state.holdings.push(h);
      } else {
        ensureQty(h, t.px, t.cur);
        const avgInCur = h.avg > 0 ? (h.pcur && h.pcur !== t.cur && fxEur(h.pcur) ? (h.avg * fxEur(h.pcur)) / f : h.avg) : t.px;
        h.avg = (h.qty * avgInCur + costCur) / (h.qty + t.q);
        h.qty += t.q; h.pcur = t.cur;
      }
      h.src = `Įvesta ranka · ${nf(h.qty, 6)} vnt.`;
      revalue(h, t.px, t.cur);
      if (t.cash) { const c = state.holdings.find((x) => x.s === CASH); if (c) c.value = r2(Math.max(0, c.value - costCur * f)); }
      msg = `Pridėta: ${nf(t.q, 6)} vnt. · ${money(costCur * f)}`;
    } else {
      if (!h || !ensureQty(h, t.px, t.cur)) return { err: "Šio aktyvo tavo portfelyje nėra (arba jis atnaujinamas iš brokerio automatiškai)." };
      if (t.q > h.qty * 1.0001) return { err: `Turi tik ${nf(h.qty, 6)} vnt.` };
      const avgInCur = h.avg > 0 ? (h.pcur && h.pcur !== t.cur && fxEur(h.pcur) ? (h.avg * fxEur(h.pcur)) / f : h.avg) : null;
      const proceeds = gross - t.fee;
      const gain = avgInCur !== null ? proceeds - avgInCur * t.q : null;
      h.qty -= t.q;
      if (h.qty <= 1e-9) state.holdings.splice(state.holdings.indexOf(h), 1);
      else { h.src = `Įvesta ranka · ${nf(h.qty, 6)} vnt.`; revalue(h, t.px, t.cur); }
      if (t.cash) { let c = state.holdings.find((x) => x.s === CASH); if (!c) { c = { s: CASH, value: 0 }; state.holdings.push(c); } c.value = r2(c.value + proceeds * f); }
      msg = gain === null ? `Parduota: ${money(proceeds * f)}` : `Parduota: ${money(proceeds * f)} · ${gain >= 0 ? "pelnas" : "nuostolis"} ${money(Math.abs(gain * f))}`;
    }
    state.tx = state.tx || [];
    state.tx.push({ d: t.d, k: t.k, q: t.q, a: r2(t.k === "buy" ? gross + t.fee : gross - t.fee), c: t.cur, t: ticker(t.s) || t.n, n: (findAsset(t.s) || {}).n || t.n || ticker(t.s), m: 1 });
    commit();
    toast(msg, () => { const b = JSON.parse(before); state.holdings = b.holdings; state.tx = b.tx; commit(); toast("Atšaukta"); });
    return { ok: true };
  }
  function txSheet(kind = "buy", preset = null) {
    const today = new Date().toISOString().slice(0, 10);
    const mine = state.holdings.filter((h) => !h.b && h.s !== CASH && h.value > 0);
    const hasCash = state.holdings.some((h) => h.s === CASH);
    const d = sheet(`${head(kind === "buy" ? "Pirkau" : "Pardaviau")}
      <form class="pl-form" autocomplete="off" novalidate>
        <div class="seg pl-kind" role="group"><button type="button" data-k="buy" aria-pressed="${kind === "buy"}">Pirkau</button><button type="button" data-k="sell" aria-pressed="${kind === "sell"}">Pardaviau</button></div>
        ${mine.length ? `<div class="pl-chips" aria-label="Tavo pozicijos">${mine.slice(0, 12).map((h) => `<button type="button" data-s="${esc(h.s)}">${esc((findAsset(h.s) || {}).n || h.n || ticker(h.s))}</button>`).join("")}</div>` : ""}
        <div class="field grow"><label for="pl-q">Aktyvas</label><input id="pl-q" type="search" placeholder="Pvz., Nvidia, VWCE, Bitcoin, Ignitis"><ul class="suggest" hidden></ul></div>
        <div class="pl-row">
          <div class="field"><label for="pl-qty">Kiekis, vnt.</label><input id="pl-qty" type="number" min="0" step="any" inputmode="decimal" placeholder="10"></div>
          <div class="field"><label for="pl-px">Kaina už vnt.</label><div class="pl-px"><input id="pl-px" type="number" min="0" step="any" inputmode="decimal" placeholder="0"><select id="pl-cur" aria-label="Valiuta">${CURS.map((c) => `<option>${c}</option>`).join("")}</select></div></div>
        </div>
        <div class="pl-row">
          <div class="field"><label for="pl-d">Data</label><input id="pl-d" type="date" value="${today}" max="${today}"></div>
          <div class="field"><label for="pl-fee">Mokestis</label><input id="pl-fee" type="number" min="0" step="any" inputmode="decimal" placeholder="0"></div>
        </div>
        <p class="pl-hint" id="pl-hint"></p>
        <label class="pl-check"><input type="checkbox" id="pl-cash" ${hasCash ? "checked" : ""}> <span id="pl-cash-l"></span></label>
        <div class="pl-sum" id="pl-sum"></div>
        <button class="btn primary pl-go" type="submit">Išsaugoti</button>
      </form>`, "pl-tx");
    const $d = (q) => d.querySelector(q);
    let picked = null;
    const setKind = (k) => {
      kind = k;
      d.querySelectorAll("[data-k]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === k)));
      $d(".sheet-head b").textContent = k === "buy" ? "Pirkau" : "Pardaviau";
      $d("#pl-cash-l").textContent = k === "buy" ? "Sumokėjau iš grynųjų pinigų portfelyje" : "Gautus pinigus pridėti prie grynųjų";
      upd();
    };
    const pick = (s) => {
      picked = s;
      if (!s) return upd();
      const p = curPrice(s), h = own(s);
      if (p) { $d("#pl-px").value = +p.price.toPrecision(6); $d("#pl-cur").value = CURS.includes(p.cur) ? p.cur : "USD"; }
      else if (h && h.pcur) $d("#pl-cur").value = h.pcur;
      if (kind === "sell" && h && h.qty) $d("#pl-qty").placeholder = nf(h.qty, 6);
      upd();
    };
    picker($d("#pl-q"), pick);
    d.querySelectorAll(".pl-chips [data-s]").forEach((b) => b.addEventListener("click", () => { $d("#pl-q").value = b.textContent; pick(b.dataset.s); $d("#pl-qty").focus(); }));
    d.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => setKind(b.dataset.k)));
    function upd() {
      const s = picked || resolveTyped($d("#pl-q").value);
      const q = +$d("#pl-qty").value, px = +$d("#pl-px").value, fee = +$d("#pl-fee").value || 0, cur = $d("#pl-cur").value;
      const p = s && curPrice(s), h = s && own(s);
      $d("#pl-hint").innerHTML = !s ? "" : p ? `Dabartinė kaina: <b>${nf(p.price, 4)} ${esc(p.cur)}</b>${h && h.qty ? ` · turi ${nf(h.qty, 6)} vnt.` : ""}` : h && h.qty ? `Turi ${nf(h.qty, 6)} vnt.` : "Šio aktyvo kainos neturime – įvesk pirkimo kainą, ją ir naudosime.";
      const f = fxEur(cur) || 0;
      if (q > 0 && px > 0) {
        const tot = kind === "buy" ? q * px + fee : q * px - fee;
        let extra = "";
        if (kind === "sell" && h && (h.qty || h.value)) {
          const hh = { ...h }; ensureQty(hh, px, cur);
          const avg = hh.avg > 0 ? (hh.pcur && hh.pcur !== cur && fxEur(hh.pcur) ? (hh.avg * fxEur(hh.pcur)) / f : hh.avg) : null;
          if (avg) { const g = tot - avg * q; extra = `<span class="${g >= 0 ? "up" : "down"}">${g >= 0 ? "Pelnas" : "Nuostolis"} ≈ ${money(Math.abs(g * f))}</span>`; }
        } else if (kind === "buy" && h && h.qty > 0 && h.avg > 0 && (!h.pcur || h.pcur === cur)) {
          extra = `<span>Nauja vid. kaina: ${nf((h.qty * h.avg + q * px + fee) / (h.qty + q), 4)} ${esc(cur)}</span>`;
        }
        $d("#pl-sum").innerHTML = `<b>${kind === "buy" ? "Iš viso sumokėta" : "Iš viso gauta"}: ${nf(tot, 2)} ${esc(cur)}${cur !== "EUR" && f ? ` ≈ ${money(tot * f)}` : ""}</b>${extra}`;
      } else $d("#pl-sum").innerHTML = "";
    }
    d.querySelectorAll("input,select").forEach((i) => i.addEventListener("input", upd));
    $d("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const s = picked || resolveTyped($d("#pl-q").value) || ($d("#pl-q").value.trim().length >= 2 ? customId($d("#pl-q").value) : null);
      const q = +$d("#pl-qty").value, px = +$d("#pl-px").value, fee = +$d("#pl-fee").value || 0, cur = $d("#pl-cur").value, dt = $d("#pl-d").value || today;
      if (!s || s === CASH) return flag($d("#pl-q"), "Pasirink aktyvą iš sąrašo");
      if (!(q > 0)) return flag($d("#pl-qty"), "Įvesk kiekį");
      if (!(px > 0)) return flag($d("#pl-px"), "Įvesk kainą už vienetą");
      if (!fxEur(cur)) return flag($d("#pl-px"), "Nežinoma valiuta");
      const r = applyTx({ k: kind, s, n: s.startsWith("X:") ? $d("#pl-q").value.trim() : null, q, px, cur, fee, d: dt, cash: $d("#pl-cash").checked });
      if (r.err) { $d("#pl-hint").innerHTML = `<span class="down">${esc(r.err)}</span>`; return; }
      close(d);
      if (!$("#v-result").hidden) showPTab("positions");
    });
    setKind(kind);
    if (preset) { $d("#pl-q").value = (findAsset(preset) || {}).n || ticker(preset); pick(preset); }
    setTimeout(() => (preset ? $d("#pl-qty") : $d("#pl-q")).focus(), 250);
  }

  /* ---------- Brokeriai ---------- */
  function rowsFrom(kind, data) {
    const B = BROKERS[kind];
    const rows = [];
    for (const p of data.positions || []) {
      const fv = fxEur(p.vcur || data.currency);
      if (!fv || !(p.value > 0)) continue;
      const s = csvSymbol({ ticker: p.t, name: p.n, pcur: p.pcur });
      const value = r2(p.value * fv);
      let pnlPct = null, pnl = null;
      if (typeof p.pnl === "number" && p.cost > 0) { pnl = r2(p.pnl * fv); pnlPct = r2((p.pnl / p.cost) * 100); }
      else if (p.avg > 0 && p.px > 0) { pnlPct = r2((p.px / p.avg - 1) * 100); pnl = r2(value - value / (1 + pnlPct / 100)); }
      const row = { s: s || customId(p.n || p.t), n: s ? (findAsset(s) || {}).n || p.n : p.n || p.t, value, qty: p.q, avg: p.avg || undefined, pcur: p.pcur || undefined,
        b: kind, src: `${B.name} · ${nf(p.q, 6)} vnt.` };
      if (!s) { row.custom = true; if (p.type) row.type = p.type; }
      if (pnlPct !== null && pnlPct > -99.9 && pnlPct < 1e5) { row.pnlPct = pnlPct; row.pnl = pnl; }
      rows.push(row);
    }
    const fc = fxEur(data.currency);
    if (data.cash >= 1 && fc) rows.push({ s: `X:CASH-${kind.toUpperCase()}`, n: `${B.name}: grynieji`, value: r2(data.cash * fc), type: "Grynieji", sector: "Grynieji pinigai", country: "Be šalies", b: kind, src: B.name });
    return rows;
  }
  function applyBroker(kind, data, replaceAll = false) {
    state.holdings = state.holdings.filter((h) => (replaceAll ? h.b && h.b !== kind : h.b !== kind));
    state.holdings.push(...rowsFrom(kind, data));
    isDemo = false;
    commit();
  }
  async function fetchBroker(kind, key, secret) {
    const r = await fetch(`${await api()}/broker`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, key, secret }) });
    let j = {};
    try { j = await r.json(); } catch {}
    if (!r.ok) throw new Error(j.error || `Klaida (${r.status})`);
    return j;
  }
  async function refresh(kind, quiet = false) {
    const all = saved(), c = all[kind];
    if (!c || status[kind]?.busy) return;
    status[kind] = { busy: true };
    render();
    try {
      const data = await fetchBroker(kind, c.key, c.secret);
      const cur = saved();
      if (!cur[kind]) return;                                  // per tą laiką atjungtas
      cur[kind].at = data.at; cur[kind].n = (data.positions || []).length; cur[kind].total = data.total; cur[kind].currency = data.currency;
      store(cur);
      status[kind] = {};
      applyBroker(kind, data);
      if (!quiet) toast(`${BROKERS[kind].name}: atnaujinta`);
    } catch (e) {
      status[kind] = { err: e.message };
      if (!quiet) toast(`${BROKERS[kind].name}: ${e.message}`);
    } finally { if (status[kind]) status[kind].busy = false; render(); }
  }
  function disconnect(kind) {
    const all = saved(); delete all[kind]; store(all);
    state.holdings = state.holdings.filter((h) => h.b !== kind);
    commit();
    toast(`${BROKERS[kind].name} atjungtas, raktas ištrintas`);
  }
  function connectSheet(kind = null) {
    const all = saved();
    if (!kind) {
      const d = sheet(`${head("Prijungti brokerį gyvai")}
        <div class="pl-body">
          <p class="pl-lead">Portfelis atsinaujins pats kiekvieną kartą, kai atidarysi šį puslapį. Naudojamas tik <b>skaitymo</b> raktas – juo neįmanoma nei prekiauti, nei išsiimti pinigų.</p>
          <div class="pl-brokers">${Object.entries(BROKERS).map(([k, b]) => `<button type="button" data-b="${k}"><span class="pl-bl" style="background:${b.color}">${b.short}</span><span><b>${b.name}</b><small>${all[k] ? `Prijungta · ${ago(all[k].at)}` : k === "ibkr" ? "Per Flex ataskaitą" : "Per oficialų API"}</small></span><i>›</i></button>`).join("")}</div>
          <div class="pl-other"><b>Revolut, Swedbank, SEB, Lightyear</b><p>Šie bankai ir brokeriai viešo API neturi. Pirkimus pridėk mygtuku <b>＋ → Pirkau</b> arba įkelk CSV failą ar ekrano nuotrauką – pozicijų vertės vis tiek atsinaujins pagal rinkos kainas.</p></div>
        </div>`);
      d.addEventListener("click", (e) => { const b = e.target.closest("[data-b]"); if (b) { close(d); setTimeout(() => connectSheet(b.dataset.b), 170); } });
      return;
    }
    const B = BROKERS[kind];
    const d = sheet(`${head(B.name)}
      <form class="pl-body pl-form" autocomplete="off" novalidate>
        <ol class="pl-steps">${B.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
        <div class="field"><label for="pl-k1">${B.k1}</label><input id="pl-k1" ${B.num ? 'inputmode="numeric"' : ""} autocomplete="off" autocapitalize="off" spellcheck="false" value="${all[kind] ? esc(all[kind].key) : ""}"></div>
        <div class="field"><label for="pl-k2">${B.k2}</label><input id="pl-k2" ${B.num ? 'inputmode="numeric"' : 'type="password"'} autocomplete="off" autocapitalize="off" spellcheck="false" value="${all[kind] ? esc(all[kind].secret) : ""}"></div>
        <p class="pl-note">🔒 Raktas saugomas tik šiame įrenginyje (naršyklėje). InvestAI serveris jį naudoja tik užklausos metu ir niekur neįrašo. ${B.note}</p>
        <p class="pl-err" id="pl-err" hidden></p>
        <div class="pl-choice" id="pl-choice" hidden></div>
        <button class="btn primary pl-go" type="submit">${all[kind] ? "Atnaujinti raktą" : "Prijungti"}</button>
        ${all[kind] ? '<button class="btn pl-off" type="button" data-off>Atjungti ir ištrinti raktą</button>' : ""}
      </form>`, "pl-conn");
    const $d = (q) => d.querySelector(q);
    const off = $d("[data-off]");
    if (off) off.addEventListener("click", () => { close(d); disconnect(kind); });
    $d("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const key = $d("#pl-k1").value.replace(/\s+/g, ""), secret = $d("#pl-k2").value.replace(/\s+/g, "");
      if (!key) return flag($d("#pl-k1"), `Įklijuok ${B.k1}`);
      if (!secret) return flag($d("#pl-k2"), `Įklijuok ${B.k2}`);
      const go = $d(".pl-go"), err = $d("#pl-err");
      go.disabled = true; go.innerHTML = '<span class="spin"></span> Jungiamasi…'; err.hidden = true;
      try {
        const data = await fetchBroker(kind, key, secret);
        const cur = saved(); cur[kind] = { key, secret, at: data.at, n: (data.positions || []).length, total: data.total, currency: data.currency }; store(cur);
        status[kind] = {};
        const others = state.holdings.filter((h) => !h.b && h.value > 0);
        const fin = (replace) => { applyBroker(kind, data, replace); close(d); toast(`${B.name} prijungtas: ${(data.positions || []).length} pozicijos`); if (!$("#v-result").hidden) showPTab("overview"); };
        if (!others.length) return fin(false);
        go.hidden = true; if (off) off.hidden = true;
        const ch = $d("#pl-choice");
        ch.hidden = false;
        ch.innerHTML = `<p>✅ Gauta ${(data.positions || []).length} pozicijų. Portfelyje jau turi ${others.length} kitų pozicijų – ką su jomis daryti?</p>
          <button type="button" class="btn primary" data-pl-r="0">Palikti (tai kitos sąskaitos)</button>
          <button type="button" class="btn" data-pl-r="1">Pakeisti – tai tos pačios pozicijos</button>`;
        ch.addEventListener("click", (ev) => { const b = ev.target.closest("[data-pl-r]"); if (b) fin(b.dataset.plR === "1"); });
      } catch (ex) {
        err.hidden = false; err.textContent = ex.message;
        go.disabled = false; go.textContent = "Bandyti dar kartą";
      }
    });
  }

  /* ---------- Būsenos kortelė analizės viršuje ---------- */
  function render() {
    const host = $("#r-live");
    if (!host) return;
    const all = saved(), kinds = Object.keys(all).filter((k) => BROKERS[k]);
    if (isDemo) { host.hidden = true; return; }
    host.hidden = false;
    if (!kinds.length) {
      host.className = "card pl-card pl-promo";
      host.innerHTML = `<span class="pl-mi live">⚡</span><div><b>Prijunk brokerį – portfelis atsinaujins pats</b><small>Trading 212, Binance, Interactive Brokers · arba pridėk pirkimą su ＋</small></div><button type="button" class="btn small" data-pl="connect">Prijungti</button>`;
      return;
    }
    host.className = "card pl-card";
    host.innerHTML = kinds.map((k) => {
      const b = BROKERS[k], c = all[k], st = status[k] || {};
      return `<div class="pl-line"><span class="pl-bl" style="background:${b.color}">${b.short}</span>
        <div><b>${b.name} <i class="pl-dot${st.err ? " err" : ""}"></i></b><small>${st.busy ? "atnaujinama…" : st.err ? esc(st.err) : `gyvai · ${c.n ?? "–"} poz. · ${ago(c.at)}`}</small></div>
        <button type="button" class="icon-btn" data-pl-refresh="${k}" aria-label="Atnaujinti" ${st.busy ? "disabled" : ""}>${st.busy ? '<span class="spin"></span>' : "↻"}</button>
        <button type="button" class="icon-btn" data-pl-edit="${k}" aria-label="Nustatymai">⚙︎</button></div>`;
    }).join("") + `<button type="button" class="linkish pl-more" data-pl="connect">＋ Prijungti dar vieną</button>`;
  }

  function init() {
    if (document.body.dataset.page !== "portfolio") return;
    if (!$("#r-live")) {
      const s = document.createElement("section"); s.id = "r-live"; s.hidden = true;
      const anchor = $("#r-backup"); if (anchor) anchor.before(s);
    }
    if (!$("#pf-fab")) {
      const b = document.createElement("button");
      b.id = "pf-fab"; b.className = "pf-fab"; b.type = "button"; b.setAttribute("aria-label", "Pridėti pirkimą arba prijungti brokerį");
      b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
      b.addEventListener("click", menu);
      document.body.appendChild(b);
    }
    $("#pf-fab").hidden = isDemo;
    document.addEventListener("click", (e) => {
      const a = e.target.closest("[data-pl]");
      if (a) { e.preventDefault(); const v = a.dataset.pl; v === "connect" ? connectSheet() : v === "menu" ? menu() : txSheet(v); return; }
      const r = e.target.closest("[data-pl-refresh]"); if (r) return refresh(r.dataset.plRefresh);
      const ed = e.target.closest("[data-pl-edit]"); if (ed) return connectSheet(ed.dataset.plEdit);
      const tx = e.target.closest("[data-pl-tx]"); if (tx) { e.preventDefault(); txSheet(tx.dataset.plTx, tx.dataset.s); }
    });
    // Automatinis atnaujinimas: jei paskutinį kartą atnaujinta seniau nei prieš 10 min.
    if (!isDemo) for (const [k, c] of Object.entries(saved())) if (BROKERS[k] && (!c.at || Date.now() - Date.parse(c.at) > 10 * 60e3)) refresh(k, true);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden || isDemo) return;
      for (const [k, c] of Object.entries(saved())) if (BROKERS[k] && Date.now() - Date.parse(c.at || 0) > 10 * 60e3) refresh(k, true);
    });
    render();
  }
  return { init, render, menu, txSheet, connectSheet, applyTx, rowsFrom, refresh };
})();
