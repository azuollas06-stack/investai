// InvestAI: gyvas portfelio prijungimas. Naršyklė atsiunčia TIK SKAITYMO raktą, serveris paima pozicijas iš brokerio
// ir grąžina vienodu formatu. Raktai niekur nesaugomi ir neįrašomi į žurnalus (jie lieka tik vartotojo naršyklėje).
// Palaikoma: Trading 212 (Public API), Binance (read-only API key), Interactive Brokers (Flex Web Service).

const num = (x) => (x === null || x === undefined || x === "" || isNaN(+x) ? null : +x);
const clean = (s, n = 200) => String(s || "").replace(/\s+/g, "").slice(0, n);
class BErr extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

async function call(url, init = {}, ms = 15000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...init, signal: ac.signal }); }
  catch { throw new BErr("Brokerio serveris neatsako. Pabandyk po minutės.", 502); }
  finally { clearTimeout(t); }
}

/* ---------- Trading 212 ---------- */
async function t212(key, secret) {
  if (!key || !secret) throw new BErr("Įvesk API raktą ir slaptą raktą (API Secret).");
  const H = { Authorization: "Basic " + btoa(`${key}:${secret}`), Accept: "application/json" };
  const base = "https://live.trading212.com/api/v0/equity";
  const [rp, rs] = [await call(`${base}/positions`, { headers: H }), await call(`${base}/account/summary`, { headers: H })];
  for (const r of [rp, rs]) {
    if (r.status === 401) throw new BErr("Trading 212 nepriėmė rakto. Patikrink API Key ir API Secret (secret rodomas tik kuriant raktą).", 401);
    if (r.status === 403) throw new BErr("Raktui trūksta leidimų. Kurdamas raktą pažymėk „Account data“ ir „Portfolio“.", 403);
    if (r.status === 429) throw new BErr("Trading 212 riboja užklausas. Pabandyk po kelių sekundžių.", 429);
    if (!r.ok) throw new BErr(`Trading 212 klaida (${r.status}).`, 502);
  }
  const pos = await rp.json(), sum = await rs.json();
  const cur = sum.currency || "EUR";
  const positions = (Array.isArray(pos) ? pos : []).map((p) => {
    const i = p.instrument || {}, w = p.walletImpact || {};
    return { t: String(i.ticker || "").replace(/_[A-Z]{2,3}_EQ$|_EQ$/, "").replace(/[a-z]+$/, ""), raw: i.ticker, isin: i.isin || null, n: i.name || i.ticker,
      q: num(p.quantity), px: num(p.currentPrice), pcur: i.currency || null, avg: num(p.averagePricePaid),
      value: num(w.currentValue), cost: num(w.totalCost), pnl: num(w.unrealizedProfitLoss), vcur: w.currency || cur, type: null };
  }).filter((p) => p.q > 0);
  const c = sum.cash || {};
  const cash = (num(c.availableToTrade) || 0) + (num(c.reservedForOrders) || 0) + (num(c.inPies) || 0);
  return { broker: "t212", name: "Trading 212", currency: cur, cash, total: num(sum.totalValue), positions };
}

/* ---------- Binance ---------- */
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const STABLE = new Set(["USDT", "USDC", "FDUSD", "BUSD", "TUSD", "DAI", "USDP", "USD1"]);
async function binance(key, secret) {
  if (!key || !secret) throw new BErr("Įvesk API Key ir Secret Key.");
  const B = "https://api.binance.com";
  const signed = async (path, params = {}, method = "GET") => {
    const q = new URLSearchParams({ ...params, recvWindow: "15000", timestamp: String(Date.now()) }).toString();
    const r = await call(`${B}${path}?${q}&signature=${await hmac(secret, q)}`, { method, headers: { "X-MBX-APIKEY": key } });
    if (r.status === 451 || r.status === 403) throw new BErr("Binance šiuo metu neleidžia jungtis iš serverio vietos. Naudok CSV arba „+“.", 451);
    if (r.status === 401 || r.status === 400) {
      const j = await r.json().catch(() => ({}));
      if (j.code === -2015 || j.code === -2014 || j.code === -1022) throw new BErr("Binance nepriėmė rakto. Patikrink API Key ir Secret Key, ir kad įjungtas „Enable Reading“.", 401);
      throw new BErr(`Binance klaida: ${String(j.msg || r.status).slice(0, 120)}`, 400);
    }
    if (!r.ok) throw new BErr(`Binance klaida (${r.status}).`, 502);
    return r.json();
  };
  const acc = await signed("/api/v3/account", { omitZeroBalances: "true" });
  const [earn, fund, prices] = await Promise.all([
    signed("/sapi/v1/simple-earn/flexible/position", { size: "100" }).catch(() => null),
    signed("/sapi/v1/asset/get-funding-asset", {}, "POST").catch(() => null),
    call(`${B}/api/v3/ticker/price`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  const px = {};
  for (const p of prices || []) if (p.symbol && p.symbol.endsWith("USDT")) px[p.symbol.slice(0, -4)] = num(p.price);
  const bal = {};
  const add = (a, q) => { if (!a || !(q > 0)) return; bal[a] = (bal[a] || 0) + q; };
  for (const b of acc.balances || []) {
    let a = b.asset;
    if (/^LD[A-Z0-9]+$/.test(a)) { if (earn) continue; a = a.slice(2); }   // senas „Earn“ atvaizdavimas spot'e
    add(a, (num(b.free) || 0) + (num(b.locked) || 0));
  }
  for (const r of (earn && earn.rows) || []) add(r.asset, num(r.totalAmount));
  for (const f of Array.isArray(fund) ? fund : []) add(f.asset, (num(f.free) || 0) + (num(f.locked) || 0) + (num(f.freeze) || 0));
  const positions = [];
  let cash = 0;
  for (const [a, q] of Object.entries(bal)) {
    const p = STABLE.has(a) ? 1 : px[a];
    if (!p) continue;
    const value = q * p;
    if (value < 1) continue;                                                   // smulkmė („dust“)
    if (STABLE.has(a)) { cash += value; continue; }
    positions.push({ t: a, isin: null, n: a, q, px: p, pcur: "USD", avg: null, value, cost: null, pnl: null, vcur: "USD", type: "Kriptovaliuta" });
  }
  positions.sort((x, y) => y.value - x.value);
  return { broker: "binance", name: "Binance", currency: "USD", cash, total: positions.reduce((s, p) => s + p.value, cash), positions };
}

/* ---------- Interactive Brokers (Flex Web Service) ---------- */
const attrs = (tag) => { const o = {}; for (const m of tag.matchAll(/(\w+)="([^"]*)"/g)) o[m[1]] = m[2].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"); return o; };
async function ibkr(token, query) {
  if (!/^\d{6,30}$/.test(token || "") || !/^\d{3,12}$/.test(query || "")) throw new BErr("Įvesk Flex Web Service raktą (Token) ir užklausos numerį (Query ID) – abu sudaryti tik iš skaičių.");
  const S = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";
  const h = { "User-Agent": "InvestAI/1.0" };
  const r1 = await (await call(`${S}/SendRequest?t=${token}&q=${query}&v=3`, { headers: h })).text();
  const st = (r1.match(/<Status>(\w+)<\/Status>/) || [])[1];
  if (st !== "Success") {
    const msg = (r1.match(/<ErrorMessage>([^<]+)<\/ErrorMessage>/) || [])[1] || "nežinoma klaida";
    throw new BErr(`Interactive Brokers: ${msg.slice(0, 160)}`, 400);
  }
  const ref = (r1.match(/<ReferenceCode>(\d+)<\/ReferenceCode>/) || [])[1];
  const url = (r1.match(/<Url>([^<]+)<\/Url>/) || [])[1] || `${S}/GetStatement`;
  let xml = null;
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, i ? 3000 : 1500));
    const t = await (await call(`${url}?t=${token}&q=${ref}&v=3`, { headers: h })).text();
    if (t.includes("<FlexQueryResponse")) { xml = t; break; }
    const code = (t.match(/<ErrorCode>(\d+)<\/ErrorCode>/) || [])[1];
    if (code && code !== "1019" && code !== "1009") throw new BErr(`Interactive Brokers: ${((t.match(/<ErrorMessage>([^<]+)/) || [])[1] || code).slice(0, 160)}`, 400);
  }
  if (!xml) throw new BErr("Interactive Brokers dar ruošia ataskaitą. Pabandyk po minutės.", 504);
  const info = attrs((xml.match(/<AccountInformation [^>]*>/) || [""])[0]);
  const base = info.currency || "EUR";
  const positions = [];
  for (const m of xml.matchAll(/<OpenPosition [^>]*\/?>/g)) {
    const a = attrs(m[0]);
    if (a.levelOfDetail && a.levelOfDetail !== "SUMMARY") continue;
    const q = num(a.position), fx = num(a.fxRateToBase) || 1;
    if (!q) continue;
    const value = num(a.positionValue) !== null ? num(a.positionValue) * fx : q * (num(a.markPrice) || 0) * fx;
    const cost = num(a.costBasisMoney) !== null ? num(a.costBasisMoney) * fx : null;
    positions.push({ t: (a.symbol || "").split(" ")[0], isin: a.isin || null, n: a.description || a.symbol, q, px: num(a.markPrice), pcur: a.currency || null,
      avg: num(a.costBasisPrice), value, cost, pnl: num(a.fifoPnlUnrealized) !== null ? num(a.fifoPnlUnrealized) * fx : cost !== null ? value - cost : null, vcur: base,
      type: a.assetCategory === "CRYPTO" ? "Kriptovaliuta" : a.assetCategory === "BOND" ? "Obligacijos" : a.assetCategory === "OPT" ? "Opcionai" : null });
  }
  let cash = 0;
  const cr = [...xml.matchAll(/<CashReportCurrency [^>]*>/g)].map((m) => attrs(m[0])).find((a) => a.currency === "BASE_SUMMARY");
  if (cr) cash = num(cr.endingCash) || 0;
  else for (const m of xml.matchAll(/<CashReportCurrency [^>]*>/g)) { const a = attrs(m[0]); if (a.currency !== "BASE_SUMMARY") cash += (num(a.endingCash) || 0) * (num(a.fxRateToBase) || 1); }
  if (!positions.length && !cash) throw new BErr("Ataskaitoje neradome pozicijų. Flex užklausoje pažymėk skiltį „Open Positions“ (ir „Cash Report“).", 400);
  return { broker: "ibkr", name: "Interactive Brokers", currency: base, cash, total: positions.reduce((s, p) => s + p.value, cash), positions };
}

export async function handleBroker(req, env, c, helpers) {
  const { json, today } = helpers;
  if (!c.ok) return json({ error: "Užklausa ne iš InvestAI svetainės." }, 403, c.headers);
  const ip = req.headers.get("CF-Connecting-IP") || "0";
  const lim = await env.LIMITER.get(env.LIMITER.idFromName("broker-" + today())).take(ip, 120, 20000);
  if (!lim.ok) return json({ error: "Šiandien atnaujinimų limitas pasiektas. Pabandyk rytoj." }, 429, c.headers);
  let b;
  try { b = await req.json(); } catch { return json({ error: "Bloga užklausa." }, 400, c.headers); }
  try {
    const kind = b && b.kind;
    const out = kind === "t212" ? await t212(clean(b.key), clean(b.secret))
      : kind === "binance" ? await binance(clean(b.key), clean(b.secret))
      : kind === "ibkr" ? await ibkr(clean(b.key), clean(b.secret))
      : null;
    if (!out) return json({ error: "Nežinomas brokeris." }, 400, c.headers);
    out.at = new Date().toISOString();
    return json(out, 200, { ...c.headers, "Cache-Control": "no-store" });
  } catch (e) {
    return json({ error: e instanceof BErr ? e.message : "Nepavyko gauti duomenų iš brokerio." }, e instanceof BErr ? e.status : 500, c.headers);
  }
}
