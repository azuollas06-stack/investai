// InvestAI memecoin radaras (Solana).
// Kas minutę paima ką tik į DEX patekusius token'us (dažniausiai „graduavusius“ iš pump.fun), stebi jų pirmas 6 valandas,
// vertina momentumo kokybę ir riziką, o kiekvieno įspėjimo rezultatą sąžiningai pamatuoja po 1, 6 ir 24 val. (su 3 % kaštais).
// Šaltiniai (nemokami, be raktų): GeckoTerminal (nauji ir populiarūs pulai), DexScreener (kainos, sandoriai), RugCheck + Solana RPC (rizika).
import { DurableObject } from "cloudflare:workers";
import { scanToken } from "./fomo.js";

const GT = "https://api.geckoterminal.com/api/v2/networks/solana";
const DS = "https://api.dexscreener.com/tokens/v1/solana/";
const SKIP_DEX = new Set(["pump-fun", "pumpfun", "moonshot", "boop"]);        // dar „bonding curve“ – ne tikra birža
const QUOTES = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
const H = 3600e3, MIN = 60e3;
const TRACK_H = 6;            // kiek valandų stebim kiekvieną naują token'ą
const MAX_TRACK = 120;        // daugiausiai vienu metu stebimų
const ALERT_SCORE = 65;       // nuo kokio balo fiksuojam įspėjimą
export const COST = 0.03;     // 3 % sandorio kaštai (mokesčiai + slippage) – atimami iš rezultatų

const num = (x) => (x === null || x === undefined || x === "" || isNaN(+x) ? null : +x);
async function getJSON(url, headers = {}, ms = 8000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { Accept: "application/json", "User-Agent": "InvestAI-MemeRadar/1.0", ...headers } });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}
const liqOf = (p) => num(p && p.liquidity && p.liquidity.usd) || 0;
function bestPairs(list) {
  const by = {};
  for (const p of list || []) {
    const m = p.baseToken && p.baseToken.address;
    if (m && (!by[m] || liqOf(p) > liqOf(by[m]))) by[m] = p;
  }
  return by;
}
const k = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round((v || 0) / 1000)}k`);

/* ---------- GeckoTerminal pulas → kandidatas ---------- */
export function fromPool(p, now = Date.now()) {
  const a = p.attributes || {}, rel = p.relationships || {};
  const dex = rel.dex && rel.dex.data && rel.dex.data.id;
  let base = rel.base_token && rel.base_token.data && rel.base_token.data.id;
  let quote = rel.quote_token && rel.quote_token.data && rel.quote_token.data.id;
  if (!base || !base.startsWith("solana_")) return null;
  base = base.slice(7); quote = quote && quote.startsWith("solana_") ? quote.slice(7) : null;
  let mint = base, sym = (a.name || "").split(" / ")[0];
  if (QUOTES.has(base) && quote && !QUOTES.has(quote)) { mint = quote; sym = (a.name || "").split(" / ")[1] || ""; }
  if (QUOTES.has(mint)) return null;
  if (dex && SKIP_DEX.has(dex)) return null;
  const created = Date.parse(a.pool_created_at) || now;
  if (now - created > TRACK_H * H) return null;
  const liq = num(a.reserve_in_usd) || 0;
  if (liq < 8000) return null;
  return { mint, sym: sym.trim().slice(0, 20), dex: dex || "", pool: a.address, created };
}

/* ---------- Balas: pirmų valandų momentumo kokybė (0–100) ---------- */
// last = [t, kaina, fdv, likvidumas, apyvarta 1 val., pirkimai 1 val., pardavimai 1 val., kaina % 1 val.]
export function memeScore(t, now = Date.now()) {
  const L = t.last;
  if (!L) return { score: 0, why: [], flags: ["Dar nėra duomenų"] };
  const [, price, fdv, liq, vh1, bh1, sh1] = L;
  const ageMin = (now - t.created) / MIN;
  let sc = 0;
  const why = [], flags = [];
  if (liq >= 80000) { sc += 25; why.push(`Gilus likvidumas ${k(liq)}`); }
  else if (liq >= 30000) { sc += 15; why.push(`Likvidumas ${k(liq)}`); }
  else flags.push(`Plonas likvidumas ${k(liq)}`);
  const ratio = fdv && liq ? fdv / liq : null;
  if (ratio && ratio < 8) { sc += 10; why.push(`Kapitalizacija tik ×${ratio.toFixed(1)} likvidumo`); }
  else if (ratio && ratio > 20) flags.push(`Kapitalizacija ×${Math.round(ratio)} likvidumo`);
  const vr = vh1 && liq ? vh1 / liq : null;
  if (vr && vr >= 1 && vr <= 10) { sc += 15; why.push(`Gyva prekyba: ${k(vh1)} per val.`); }
  else if (vr && vr > 20) { sc += 3; flags.push("Įtartinai didelė apyvarta (gali būti dirbtinė)"); }
  const bs = bh1 && sh1 ? bh1 / sh1 : null;
  if (bs && bs > 1.6) { sc += 20; why.push(`Pirkėjų gerokai daugiau: ${bh1} pirk. / ${sh1} pard. per val.`); }
  else if (bs && bs > 1.2) { sc += 12; why.push(`Daugiau pirkimų nei pardavimų (${bh1}/${sh1})`); }
  else if (bs && bs < 0.8) flags.push("Pardavimų daugiau nei pirkimų");
  const chg = t.p0 ? price / t.p0 - 1 : 0;
  if (chg > 1) { sc += 15; why.push(`+${Math.round(chg * 100)} % nuo pirmo stebėjimo`); }
  else if (chg > 0.3) { sc += 10; why.push(`+${Math.round(chg * 100)} % nuo pirmo stebėjimo`); }
  else if (chg < -0.4) flags.push(`${Math.round(chg * 100)} % nuo pirmo stebėjimo`);
  const dd = t.pk ? price / t.pk - 1 : 0;
  if (dd < -0.5) { sc -= 25; flags.push(`Nukrito ${Math.round(-dd * 100)} % nuo piko`); }
  // aukštesni dugnai: paskutinių 10 min. minimumas aukščiau nei ankstesnių 10 min.
  const ring = t.ring || [];
  const recent = ring.filter((x) => now - x[0] <= 10 * MIN).map((x) => x[1]);
  const prev = ring.filter((x) => now - x[0] > 10 * MIN && now - x[0] <= 20 * MIN).map((x) => x[1]);
  if (recent.length >= 3 && prev.length >= 3 && Math.min(...recent) > Math.min(...prev) * 1.02) { sc += 15; why.push("Kiekvienas dugnas aukštesnis – pirkėjai laiko kainą"); }
  const r = t.risk;
  if (r) {
    if (r.hard) return { score: 0, why, flags: [...r.titles.slice(0, 2), ...flags] };
    if (r.score >= 60) { sc -= 30; flags.unshift(...r.titles.slice(0, 2)); }
    else if (r.score >= 45) { sc -= 10; flags.unshift(...r.titles.slice(0, 1)); }
    else { sc += 5; why.push("Rizikos patikra: be didelių raudonų vėliavų"); }
  }
  if (ageMin < 10) flags.push("Per anksti vertinti (< 10 min.)");
  return { score: Math.max(0, Math.min(100, Math.round(sc))), why, flags };
}

/* ---------- Statistika: kaip sekėsi įspėjimams ---------- */
export function alertStats(alerts, key) {
  const done = alerts.filter((a) => a.out && a.out[key] !== undefined);
  if (!done.length) return null;
  const r = done.map((a) => a.out[key] * (1 - COST) - 1).sort((x, y) => x - y);
  return { n: r.length, win: r.filter((x) => x > 0).length / r.length, median: r[Math.floor(r.length / 2)],
    mean: r.reduce((s, x) => s + x, 0) / r.length, best: r[r.length - 1],
    x2: done.filter((a) => (a.max || 0) >= 2).length / done.length, rug: done.filter((a) => a.out[key] < 0.2).length / done.length };
}

export class MemeRadar extends DurableObject {
  async load() {
    const m = await this.ctx.storage.get(["tokens", "alerts", "funnel"]);
    return { tokens: m.get("tokens") || {}, alerts: m.get("alerts") || [], funnel: m.get("funnel") || {} };
  }

  async tick() {
    const now = Date.now();
    const st = await this.load();
    const day = new Date(now).toISOString().slice(0, 10);
    const fn = st.funnel[day] || (st.funnel[day] = { pools: 0, tracked: 0, checked: 0, alerts: 0 });
    const T = st.tokens;
    // 1) Nauji pulai + šiuo metu populiarūs jauni pulai
    const pages = await Promise.all([
      getJSON(`${GT}/new_pools?page=1`, { Accept: "application/json;version=20230302" }),
      getJSON(`${GT}/new_pools?page=2`, { Accept: "application/json;version=20230302" }),
      getJSON(`${GT}/trending_pools?duration=1h&page=1`, { Accept: "application/json;version=20230302" }),
    ]);
    for (const j of pages) for (const p of (j && j.data) || []) {
      fn.pools++;
      const c = fromPool(p, now);
      if (!c || T[c.mint]) continue;
      T[c.mint] = { ...c, first: now, p0: null, pk: 0, ring: [], spark: [], last: null };
      fn.tracked++;
    }
    // per daug – paliekam jauniausius ir geriausius
    let live = Object.values(T).filter((t) => now - t.created < TRACK_H * H);
    if (live.length > MAX_TRACK) {
      live.sort((a, b) => (b.alerted ? 1e9 : b.score || 0) - (a.alerted ? 1e9 : a.score || 0) || b.created - a.created);
      for (const t of live.slice(MAX_TRACK)) delete T[t.mint];
      live = live.slice(0, MAX_TRACK);
    }
    // 2) Atnaujinam kainas (DexScreener, po 30 vienu kreipiniu)
    const batches = [];
    for (let i = 0; i < live.length; i += 30) batches.push(live.slice(i, i + 30));
    const res = await Promise.all(batches.map((b) => getJSON(DS + b.map((t) => t.mint).join(","))));
    batches.forEach((b, i) => {
      const by = bestPairs(res[i]);
      for (const t of b) {
        const p = by[t.mint];
        if (!p) continue;
        const price = num(p.priceUsd);
        if (!price) continue;
        const tx = (p.txns && p.txns.h1) || {};
        t.sym = (p.baseToken && p.baseToken.symbol) || t.sym;
        t.name = ((p.baseToken && p.baseToken.name) || "").slice(0, 40);
        t.img = (p.info && p.info.imageUrl) || t.img || null;
        t.last = [now, price, num(p.fdv), liqOf(p), num(p.volume && p.volume.h1), num(tx.buys), num(tx.sells), num(p.priceChange && p.priceChange.h1)];
        if (!t.p0) t.p0 = price;
        t.pk = Math.max(t.pk || 0, price);
        t.ring.push([now, price]);
        while (t.ring.length && now - t.ring[0][0] > 25 * MIN) t.ring.shift();
        if (!t.spark.length || now - t.sparkT >= 9 * MIN) { t.spark.push(+price.toPrecision(4)); t.sparkT = now; if (t.spark.length > 40) t.spark.shift(); }
      }
    });
    // 3) Balai ir rizikos patikra perspektyviausiems (iki 2 per minutę)
    for (const t of live) Object.assign(t, memeScore(t, now));
    const toCheck = live.filter((t) => !t.risk && t.last && t.score >= 40 && now - t.created > 8 * MIN).sort((a, b) => b.score - a.score).slice(0, 2);
    const scans = await Promise.all(toCheck.map((t) => scanToken(t.mint).catch(() => null)));
    toCheck.forEach((t, i) => {
      const r = scans[i];
      if (!r) return;
      const s = r.security || {};
      t.risk = { score: r.risk.score, titles: r.risk.red.map((f) => f.title).slice(0, 4), hard: !!(s.mintAuthority || s.freezeAuthority || s.rugged),
        top10: s.top10 ?? null, holders: s.holders ?? null };
      Object.assign(t, memeScore(t, now));
      fn.checked++;
    });
    // 4) Įspėjimai: balas ≥ 65, rizika patikrinta, amžius 10–180 min.
    const fresh = [];
    for (const t of live) {
      const age = (now - t.created) / MIN;
      if (t.alerted || !t.risk || t.risk.hard || t.score < ALERT_SCORE || age < 10 || age > 180) continue;
      t.alerted = now;
      const a = { mint: t.mint, sym: t.sym, name: t.name, img: t.img, t: now, price: t.last[1], fdv: t.last[2], liq: t.last[3],
        score: t.score, risk: t.risk.score, why: t.why.slice(0, 4), flags: t.flags.slice(0, 3), age: Math.round(age), out: {}, max: 1, now: 1 };
      st.alerts.unshift(a); fresh.push(a);
      fn.alerts++;
    }
    // 5) Įspėjimų rezultatai po 1 / 6 / 24 val. (jei likvidumas dingo – laikom, kad vertė 0)
    const open = st.alerts.filter((a) => !a.out.h24 && a.out.h24 !== 0).slice(0, 90);
    const ob = [];
    for (let i = 0; i < open.length; i += 30) ob.push(open.slice(i, i + 30));
    const ores = await Promise.all(ob.map((b) => getJSON(DS + b.map((a) => a.mint).join(","))));
    ob.forEach((b, i) => {
      if (!ores[i]) return;                     // DexScreener neatsakė – nekeičiam (nebaudžiam be reikalo)
      const by = bestPairs(ores[i]);
      for (const a of b) {
        const p = by[a.mint];
        const px = p ? num(p.priceUsd) : null;
        const x = px && liqOf(p) > 1000 ? px / a.price : 0;
        a.now = +x.toFixed(4);
        a.max = +Math.max(a.max || 1, x).toFixed(4);
        for (const [key, h] of [["h1", 1], ["h6", 6], ["h24", 24]]) if (a.out[key] === undefined && now - a.t >= h * H) a.out[key] = a.now;
      }
    });
    // 6) Valymas
    for (const [m, t] of Object.entries(T)) if (now - t.created > TRACK_H * H) delete T[m];
    st.alerts = st.alerts.filter((a) => now - a.t < 30 * 24 * H).slice(0, 600);
    for (const d of Object.keys(st.funnel)) if (Date.parse(d) < now - 14 * 24 * H) delete st.funnel[d];
    const view = this.makeView(st, now);
    await this.ctx.storage.put({ tokens: T, alerts: st.alerts, funnel: st.funnel, view });
    return { tracked: live.length, alerts: fresh.length, checked: toCheck.length, pools: pages.map((j) => (j && j.data ? j.data.length : -1)) };
  }

  makeView(st, now) {
    const live = Object.values(st.tokens).filter((t) => t.last && now - t.created < TRACK_H * H)
      .sort((a, b) => b.score - a.score || b.created - a.created).slice(0, 24)
      .map((t) => ({ mint: t.mint, sym: t.sym, name: t.name, img: t.img, dex: t.dex, age: Math.round((now - t.created) / MIN),
        price: t.last[1], fdv: t.last[2], liq: t.last[3], vol1: t.last[4], buys1: t.last[5], sells1: t.last[6],
        chg: t.p0 ? t.last[1] / t.p0 - 1 : null, score: t.score, why: (t.why || []).slice(0, 3), flags: (t.flags || []).slice(0, 3),
        risk: t.risk ? t.risk.score : null, top10: t.risk ? t.risk.top10 : null, alerted: !!t.alerted, spark: t.spark }));
    const days = Object.entries(st.funnel).sort((a, b) => b[0].localeCompare(a[0]));
    return { updated: now, live, alerts: st.alerts.slice(0, 50), cost: COST, threshold: ALERT_SCORE,
      stats: { h1: alertStats(st.alerts, "h1"), h6: alertStats(st.alerts, "h6"), h24: alertStats(st.alerts, "h24") },
      today: days[0] ? days[0][1] : {}, tracking: Object.keys(st.tokens).length };
  }

  async view() {
    return (await this.ctx.storage.get("view")) || { updated: 0, live: [], alerts: [], stats: {}, today: {}, tracking: 0, cost: COST, threshold: ALERT_SCORE };
  }
}
