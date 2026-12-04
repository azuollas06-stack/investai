// InvestAI „Fomo“: Solana memecoin rizikos skeneris.
// Duomenys: DexScreener (rinka), RugCheck (mint/freeze, LP, holderiai, insideriai), Solana RPC (atsarginis).
// Viskas nemokami vieši šaltiniai. Rezultatas – rizikos balas su paaiškinimais, ne pirkimo signalas.

const DS = "https://api.dexscreener.com";
const RC = "https://api.rugcheck.xyz/v1";
const RPC = "https://api.mainnet-beta.solana.com";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const num = (x) => (x === null || x === undefined || x === "" || isNaN(+x) ? null : +x);

async function getJSON(url, opt = {}, ms = 7000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: ac.signal, headers: { Accept: "application/json", "User-Agent": "InvestAI-Fomo/1.0", ...(opt.headers || {}) } });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}
const rpc = (method, params) => getJSON(RPC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 6000)
  .then((j) => (j && j.result) || null);

/* ---------- Rinka (DexScreener) ---------- */
function pickPair(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) return null;
  return [...pairs].sort((a, b) => (num(b.liquidity && b.liquidity.usd) || 0) - (num(a.liquidity && a.liquidity.usd) || 0))[0];
}
function market(pairs) {
  const p = pickPair(pairs);
  if (!p) return null;
  const tx = p.txns || {}, v = p.volume || {}, ch = p.priceChange || {};
  const info = p.info || {};
  return {
    name: p.baseToken && p.baseToken.name, symbol: p.baseToken && p.baseToken.symbol,
    price: num(p.priceUsd), fdv: num(p.fdv), mcap: num(p.marketCap), liq: num(p.liquidity && p.liquidity.usd),
    vol24: num(v.h24), vol1: num(v.h1), vol5m: num(v.m5),
    ch5m: num(ch.m5), ch1: num(ch.h1), ch6: num(ch.h6), ch24: num(ch.h24),
    buys1: tx.h1 ? num(tx.h1.buys) : null, sells1: tx.h1 ? num(tx.h1.sells) : null,
    buys24: tx.h24 ? num(tx.h24.buys) : null, sells24: tx.h24 ? num(tx.h24.sells) : null,
    created: num(p.pairCreatedAt), dex: p.dexId, quote: p.quoteToken && p.quoteToken.symbol, url: p.url,
    image: info.imageUrl || null,
    websites: (info.websites || []).map((w) => w.url).filter(Boolean).slice(0, 2),
    socials: (info.socials || []).map((s) => ({ type: s.type, url: s.url })).filter((s) => s.url).slice(0, 3),
    boosts: p.boosts ? num(p.boosts.active) : null, pairs: pairs.length,
  };
}

/* ---------- Saugumas (RugCheck, atsarginis – RPC) ---------- */
function security(rc, mintInfo, largest, supply, poolOwners) {
  const s = { source: rc ? "rugcheck" : mintInfo ? "rpc" : null };
  if (rc) {
    s.mintAuthority = rc.mintAuthority || (rc.token && rc.token.mintAuthority) || null;
    s.freezeAuthority = rc.freezeAuthority || (rc.token && rc.token.freezeAuthority) || null;
    s.rcScore = num(rc.score_normalised !== undefined ? rc.score_normalised : rc.score);
    s.rugged = !!rc.rugged;
    s.holders = num(rc.totalHolders);
    s.insiders = !!rc.graphInsidersDetected || (rc.insiderNetworks || []).length > 0;
    s.insiderNetworks = (rc.insiderNetworks || []).length;
    s.creator = rc.creator || null;
    const dec = rc.token ? num(rc.token.decimals) : null, sup = rc.token ? num(rc.token.supply) : null;
    s.creatorPct = rc.creatorBalance !== undefined && rc.creatorBalance !== null && sup ? (num(rc.creatorBalance) / sup) * 100 : null;
    const mk = rc.markets || [];
    const lps = mk.map((m) => (m.lp ? num(m.lp.lpLockedPct) : null)).filter((x) => x !== null);
    s.lpLockedPct = lps.length ? Math.max(...lps) : null;
    const pools = new Set(mk.flatMap((m) => [m.liquidityA, m.liquidityB, m.pubkey, m.lp && m.lp.lpMint].filter(Boolean)));
    const holders = (rc.topHolders || []).map((h) => ({ address: h.owner || h.address, pct: num(h.pct), insider: !!h.insider,
      pool: pools.has(h.address) || pools.has(h.owner) || poolOwners.has(h.owner) }));
    s.top = holders.slice(0, 10);
    if (holders.some((h) => h.insider)) s.insiders = true;
    const real = holders.filter((h) => !h.pool);
    s.top10 = real.slice(0, 10).reduce((t, h) => t + (h.pct || 0), 0);
    s.risks = (rc.risks || []).map((r) => ({ name: r.name, level: r.level, description: r.description, value: r.value })).slice(0, 12);
    s.mutable = rc.tokenMeta ? !!rc.tokenMeta.mutable : null;
    s.decimals = dec;
  } else if (mintInfo) {
    const d = mintInfo.value && mintInfo.value.data && mintInfo.value.data.parsed && mintInfo.value.data.parsed.info;
    if (d) {
      s.mintAuthority = d.mintAuthority || null;
      s.freezeAuthority = d.freezeAuthority || null;
      s.decimals = num(d.decimals);
    }
    const tot = supply && supply.value ? num(supply.value.uiAmount) : null;
    if (largest && largest.value && tot) {
      s.top = largest.value.slice(0, 10).map((a) => ({ address: a.address, pct: (num(a.uiAmount) / tot) * 100, insider: false, pool: false }));
      // be pulo: dažniausiai didžiausia sąskaita yra pulas / bonding curve
      s.top10 = s.top.slice(1, 11).reduce((t, h) => t + (h.pct || 0), 0);
      s.top10note = "be didžiausios sąskaitos (dažniausiai tai pulas)";
    }
  }
  return s;
}

/* ---------- Rizikos balas ---------- */
export function riskScore(ca, m, s) {
  let score = 0;
  const red = [], green = [], info = [];
  const add = (pts, title, text) => { score += pts; red.push({ pts, title, text }); };
  const isPump = ca.endsWith("pump") || (m && m.dex === "pumpfun");
  if (s.rugged) { add(100, "Jau „rugged“", "RugCheck pažymėjo šį token'ą kaip jau sužlugusį (likvidumas ištrauktas)."); }
  if (s.mintAuthority) add(30, "Kūrėjas gali prispausdinti naujų token'ų", "Mint authority neatšaukta: kūrėjas bet kada gali sukurti daugiau token'ų ir išpilti juos rinkai.");
  else if (s.source) green.push("Naujų token'ų prispausdinti nebegalima (mint authority atšaukta)");
  if (s.freezeAuthority) add(30, "Kūrėjas gali užšaldyti tavo token'us", "Freeze authority neatšaukta: kūrėjas gali užšaldyti tavo sąskaitą, ir nebegalėsi parduoti (honeypot).");
  else if (s.source) green.push("Užšaldyti tavo token'ų negali (freeze authority atšaukta)");
  if (s.lpLockedPct !== null && s.lpLockedPct !== undefined) {
    if (s.lpLockedPct < 80 && !isPump) add(20, `Likvidumas neužrakintas (${Math.round(s.lpLockedPct)} %)`, "Kūrėjas gali ištraukti likvidumą, ir kaina nukris iki nulio („hard rug“).");
    else if (s.lpLockedPct >= 80) green.push(`Likvidumas užrakintas ar sudegintas (${Math.round(s.lpLockedPct)} %)`);
  }
  if (s.top10 !== null && s.top10 !== undefined) {
    if (s.top10 > 50) add(25, `Top 10 holderių turi ${Math.round(s.top10)} %`, "Keli didžiausi holderiai gali vienu metu parduoti ir numušti kainą.");
    else if (s.top10 > 30) add(15, `Top 10 holderių turi ${Math.round(s.top10)} %`, "Didelė koncentracija – išpylimo rizika.");
    else green.push(`Holderiai pasiskirstę gana plačiai (top 10: ${Math.round(s.top10)} %)`);
  }
  if (s.insiders) add(15, "Aptikti susiję insideriai", `RugCheck rado ${s.insiderNetworks || "kelis"} susijusių piniginių tinklus – dažnai tai vieno žmogaus piniginės.`);
  if (s.creatorPct !== null && s.creatorPct !== undefined && s.creatorPct > 5) add(10, `Kūrėjas turi ${s.creatorPct.toFixed(1)} %`, "Kūrėjas gali bet kada parduoti savo dalį.");
  if (s.mutable) add(5, "Metaduomenys keičiami", "Kūrėjas gali pakeisti pavadinimą ar paveikslėlį.");
  if (m) {
    const ratio = m.fdv && m.liq ? m.fdv / m.liq : null;
    if (ratio && ratio > 20) add(15, `FDV ${Math.round(ratio)}× didesnis už likvidumą`, "Net nedidelis pardavimas smarkiai numuša kainą, o išeiti su didesne suma sunku.");
    else if (ratio && ratio > 10) add(8, `FDV ${Math.round(ratio)}× didesnis už likvidumą`, "Plona rinka – kaina labai jautri pardavimams.");
    if (m.liq !== null && m.liq < 20000) add(15, `Mažas likvidumas ($${Math.round(m.liq).toLocaleString("lt-LT")})`, "Su tokiu likvidumu kaina juda dešimtimis procentų nuo mažų sandorių.");
    const ageH = m.created ? (Date.now() - m.created) / 36e5 : null;
    if (ageH !== null && ageH < 24) add(10, `Labai naujas (${ageH < 1 ? Math.max(1, Math.round(ageH * 60)) + " min." : Math.round(ageH) + " val."})`, "Daugumai naujų token'ų pirmosios paros baigiasi kritimu.");
    if (m.ch1 !== null && m.ch1 > 300) add(10, `Jau +${Math.round(m.ch1).toLocaleString("lt-LT")} % per valandą`, "Didžioji kilimo dalis jau įvyko – vėlyvi pirkėjai dažniausiai perka iš ankstyvųjų.");
    if (m.buys1 !== null && m.sells1 !== null && m.sells1 > m.buys1 * 1.2) add(5, "Daugiau pardavimų nei pirkimų", "Per paskutinę valandą pardavimų daugiau – galimai prasideda išpylimas.");
    if (ageH !== null && ageH > 24 * 30) green.push("Token'as senesnis nei mėnuo");
    if (m.liq && m.liq > 250000) green.push("Didelis likvidumas");
  }
  const danger = (s.risks || []).filter((r) => r.level === "danger").length;
  if (danger) add(Math.min(20, danger * 5), `RugCheck: ${danger} pavojingi požymiai`, (s.risks || []).filter((r) => r.level === "danger").map((r) => r.name).join(", "));
  if (isPump) add(10, "Kilmė: pump.fun", "Iš pump.fun token'ų tik ~1 % pasiekia biržą, o dauguma ir po to greitai krenta.");
  if (isPump) info.push("Sukurta pump.fun platformoje: ~98 % tokių token'ų baigiasi „rug“ arba „pump & dump“ (Solidus Labs, 2025).");
  score = Math.min(100, score);
  const level = score >= 75 ? ["Labai didelė rizika", "xhi"] : score >= 50 ? ["Didelė rizika", "hi"] : score >= 25 ? ["Vidutinė rizika", "mid"] : ["Mažesnė rizika", "lo"];
  red.sort((a, b) => b.pts - a.pts);
  return { score, level: level[0], cls: level[1], red, green, info };
}

/* ---------- Maršrutai ---------- */
export async function scanToken(ca) {
  const [ds, rc, mintInfo, largest, supply] = await Promise.all([
    getJSON(`${DS}/tokens/v1/solana/${ca}`),
    getJSON(`${RC}/tokens/${ca}/report`, {}, 9000),
    rpc("getAccountInfo", [ca, { encoding: "jsonParsed" }]),
    rpc("getTokenLargestAccounts", [ca]),
    rpc("getTokenSupply", [ca]),
  ]);
  const m = market(ds);
  const s = security(rc, mintInfo, largest, supply, new Set());
  if (!m && !rc && !mintInfo) return null;
  if (!s.source && mintInfo === null && !m) return null;
  const risk = riskScore(ca, m, s);
  return {
    ca, scanned: new Date().toISOString(), market: m, security: s, risk,
    links: {
      dexscreener: `https://dexscreener.com/solana/${ca}`, pumpfun: ca.endsWith("pump") ? `https://pump.fun/coin/${ca}` : null,
      bubblemaps: `https://app.bubblemaps.io/sol/token/${ca}`, rugcheck: `https://rugcheck.xyz/tokens/${ca}`,
      solscan: `https://solscan.io/token/${ca}`,
    },
  };
}

export async function trending() {
  const [top, latest] = await Promise.all([getJSON(`${DS}/token-boosts/top/v1`), getJSON(`${DS}/token-profiles/latest/v1`)]);
  const addrs = [...new Set([...(top || []), ...(latest || [])].filter((t) => t.chainId === "solana").map((t) => t.tokenAddress))].slice(0, 30);
  if (!addrs.length) return [];
  const pairs = await getJSON(`${DS}/tokens/v1/solana/${addrs.join(",")}`);
  const by = {};
  for (const p of pairs || []) {
    const a = p.baseToken && p.baseToken.address;
    if (!a) continue;
    if (!by[a] || (num(p.liquidity && p.liquidity.usd) || 0) > (num(by[a].liquidity && by[a].liquidity.usd) || 0)) by[a] = p;
  }
  return addrs.filter((a) => by[a]).map((a) => {
    const m = market([by[a]]);
    const quick = riskScore(a, m, { source: null });
    return { ca: a, name: m.name, symbol: m.symbol, image: m.image, price: m.price, fdv: m.fdv, liq: m.liq, vol24: m.vol24,
      ch1: m.ch1, ch24: m.ch24, created: m.created, dex: m.dex, quickRisk: quick.score, flags: quick.red.slice(0, 2).map((r) => r.title) };
  }).sort((x, y) => (y.vol24 || 0) - (x.vol24 || 0)).slice(0, 20);
}

// Grąžina Response arba null (jei maršrutas ne Fomo)
export async function handleFomo(req, env, url, c, ctx, helpers) {
  if (url.pathname !== "/token" && url.pathname !== "/trending") return null;
  const { json, sha256hex, today } = helpers;
  // Prieiga: InvestAI svetainė (Origin) arba signalų botas (X-Bot-Key)
  const k = (req.headers.get("X-Bot-Key") || "").trim();
  const bot = env.BOT_KEY_HASH && /^[0-9a-f]{64}$/.test(k) && (await sha256hex(k)) === env.BOT_KEY_HASH;
  if (!c.ok && !bot) return json({ error: "Užklausa ne iš InvestAI svetainės." }, 403, c.headers);
  const ip = req.headers.get("CF-Connecting-IP") || "0";
  const lim = await env.LIMITER.get(env.LIMITER.idFromName("fomo-" + today())).take(bot ? "bot" : ip, +env.FOMO_PER_IP || 300, +env.FOMO_DAY || 20000);
  if (!lim.ok) return json({ error: "Šiandien skenavimų limitas pasiektas. Pabandyk rytoj." }, 429, c.headers);

  const cache = caches.default;
  if (url.pathname === "/trending") {
    const key = new Request("https://fomo.cache/trending");
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, { headers: { ...c.headers, "Content-Type": "application/json; charset=utf-8" } });
    const list = await trending();
    const body = JSON.stringify({ updated: new Date().toISOString(), items: list });
    ctx.waitUntil(cache.put(key, new Response(body, { headers: { "Cache-Control": "max-age=90" } })));
    return new Response(body, { headers: { ...c.headers, "Content-Type": "application/json; charset=utf-8" } });
  }
  const ca = (url.searchParams.get("ca") || "").trim();
  if (!B58.test(ca)) return json({ error: "Tai nepanašu į Solana token'o adresą." }, 400, c.headers);
  const key = new Request("https://fomo.cache/token/" + ca);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { ...c.headers, "Content-Type": "application/json; charset=utf-8" } });
  const res = await scanToken(ca);
  if (!res) return json({ error: "Token'as nerastas. Patikrink adresą (tik Solana)." }, 404, c.headers);
  const body = JSON.stringify(res);
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { "Cache-Control": "max-age=45" } })));
  return new Response(body, { headers: { ...c.headers, "Content-Type": "application/json; charset=utf-8" } });
}
