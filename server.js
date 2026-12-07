require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3001);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const EBOOK_FILE = path.join(DATA_DIR, "ebook-alis-ai.pdf");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR, { recursive: true });

app.use(express.json({ limit: "8mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(PUBLIC_DIR));

function readDb() {
  try {
    if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {}
  return { perfis: {}, videos: {}, grupos: {}, creditos_mov: {}, pedidos: {}, webhooks_processados: {} };
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

function getCol(db, name) {
  if (!db[name] || typeof db[name] !== "object") db[name] = {};
  return db[name];
}

function keyFromEmail(email) {
  const s = String(email || "").trim().toLowerCase();
  let out = "";
  for (const ch of s) out += /[a-z0-9-]/.test(ch) ? ch : "_" + ch.codePointAt(0).toString(16);
  return out.slice(0, 64) || "vazio";
}

function parseCookies(req) {
  const list = {};
  const rc = req.headers.cookie;
  if (!rc) return list;
  rc.split(";").forEach((c) => {
    const i = c.indexOf("=");
    if (i > -1) list[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return list;
}

function signSession(obj) {
  const data = Buffer.from(JSON.stringify(obj)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const exp = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(exp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(data, "base64url").toString("utf8")); } catch { return null; }
}

function getCurrentUser(req) {
  const user = verifySession(parseCookies(req).alis_session);
  if (!user || !user.email) return null;
  return {
    email: user.email,
    nome: user.nome || "",
    foto: user.foto || "",
    admin: Boolean(process.env.ADMIN_EMAIL && user.email.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase())
  };
}

function requireUser(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.status(401).json({ erro: "nao_autenticado" });
  req.user = user;
  req.ownerKey = keyFromEmail(user.email);
  next();
}

/* Login simples (sem pedir senha do Google) */
app.get("/_api/d/_auth/entrar", (req, res) => {
  const volta = typeof req.query.volta === "string" && req.query.volta.startsWith("/") ? req.query.volta : "/";
  res.type("html").send(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Entrar — Alis AI</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080a14;color:#f8fafc;font-family:system-ui,sans-serif;padding:16px}
  form{width:100%;max-width:380px;background:#111526;border:1px solid #232946;border-radius:18px;padding:24px}
  h1{margin:0 0 6px;font-size:20px} p{margin:0 0 16px;font-size:13px;color:#8f96b3}
  label{display:block;font-size:12px;font-weight:600;margin:10px 0 5px}
  input{width:100%;box-sizing:border-box;padding:11px;border-radius:10px;border:1px solid #232946;background:#080a14;color:#fff;font-size:14px}
  button{margin-top:16px;width:100%;padding:12px;border:none;border-radius:12px;background:#7c3aed;color:#fff;font-weight:700;font-size:15px;cursor:pointer}
</style></head><body>
<form method="POST" action="/_api/d/_auth/entrar">
  <input type="hidden" name="volta" value="${volta.replace(/"/g, "&quot;")}" />
  <h1>Entrar na Alis AI</h1>
  <p>Informe seu nome e e-mail para salvar seus vídeos, grupos e 200 créditos de teste.</p>
  <label>Nome</label><input name="nome" required minlength="2" placeholder="Seu nome" />
  <label>E-mail</label><input type="email" name="email" required placeholder="voce@exemplo.com" />
  <button type="submit">Continuar</button>
</form></body></html>`);
});

app.post("/_api/d/_auth/entrar", (req, res) => {
  const nome = String(req.body.nome || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const volta = typeof req.body.volta === "string" && req.body.volta.startsWith("/") ? req.body.volta : "/";
  if (!email.includes("@") || nome.length < 2) return res.status(400).send("Nome ou e-mail inválido.");

  const db = readDb();
  const ownerKey = keyFromEmail(email);
  const bonusId = "bonus_" + ownerKey;
  const movs = getCol(db, "creditos_mov");
  if (!movs[bonusId]) {
    movs[bonusId] = {
      id: bonusId,
      dono: ownerKey,
      tipo: "bonus",
      qtd: 200,
      descricao: "Bônus de boas-vindas (teste grátis único)",
      criadoEm: new Date().toISOString()
    };
    writeDb(db);
  }

  const token = signSession({ email, nome, foto: "" });
  res.setHeader("Set-Cookie", `alis_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  res.redirect(volta);
});

app.post("/_api/d/_auth/sair", (req, res) => {
  res.setHeader("Set-Cookie", "alis_session=; Path=/; HttpOnly; Max-Age=0");
  res.json({ ok: true });
});

app.get("/_api/d/_me", (req, res) => {
  res.json({ usuario: getCurrentUser(req) });
});

/* Dados por usuário */
const ALLOWED_COLS = new Set(["perfis", "videos", "grupos", "creditos_mov", "pedidos"]);

app.get("/_api/d/:col", requireUser, (req, res) => {
  const col = req.params.col;
  if (!ALLOWED_COLS.has(col)) return res.status(404).json({ erro: "colecao_invalida" });
  const db = readDb();
  const itens = Object.values(getCol(db, col)).filter((it) => it.dono === req.ownerKey || it.id === req.ownerKey);
  res.json({ itens, proximo: null });
});

app.get("/_api/d/:col/:id", requireUser, (req, res) => {
  const { col, id } = req.params;
  if (!ALLOWED_COLS.has(col)) return res.status(404).json({ erro: "colecao_invalida" });
  const db = readDb();
  const item = getCol(db, col)[id];
  if (!item) return res.status(404).json({ erro: "nao_encontrado" });
  if (item.dono && item.dono !== req.ownerKey) return res.status(403).json({ erro: "proibido" });
  res.json({ item });
});

app.put("/_api/d/:col/:id", requireUser, (req, res) => {
  const { col, id } = req.params;
  if (!ALLOWED_COLS.has(col)) return res.status(404).json({ erro: "colecao_invalida" });
  const db = readDb();
  const table = getCol(db, col);
  if (table[id] && table[id].dono && table[id].dono !== req.ownerKey) return res.status(403).json({ erro: "proibido" });
  const item = Object.assign({}, req.body || {}, { id, dono: req.ownerKey });
  table[id] = item;
  writeDb(db);
  res.json({ item });
});

app.delete("/_api/d/:col/:id", requireUser, (req, res) => {
  const { col, id } = req.params;
  if (!ALLOWED_COLS.has(col)) return res.status(404).json({ erro: "colecao_invalida" });
  const db = readDb();
  const table = getCol(db, col);
  if (table[id] && table[id].dono && table[id].dono !== req.ownerKey) return res.status(403).json({ erro: "proibido" });
  delete table[id];
  writeDb(db);
  res.json({ ok: true });
});

/* Lista imagens da mascote colocadas em /public */
app.get("/api/mascot-sheets", (req, res) => {
  try {
    const files = fs.readdirSync(PUBLIC_DIR)
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
      .map((f) => "/" + encodeURIComponent(f));
    res.json({ files });
  } catch {
    res.json({ files: [] });
  }
});

/* Status real das APIs */
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    providers: {
      geminiText: Boolean(process.env.GEMINI_API_KEY),
      cloudflareImage: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
      mercadoPago: Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN),
      mercadoPagoWebhook: Boolean(process.env.MERCADO_PAGO_WEBHOOK_SECRET),
      shopee: Boolean(process.env.SHOPEE_APP_ID && process.env.SHOPEE_APP_SECRET),
      mercadoLivre: Boolean(process.env.MERCADO_LIVRE_CLIENT_ID && process.env.MERCADO_LIVRE_CLIENT_SECRET),
      tiktok: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
      meta: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
      whatsapp: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN)
    }
  });
});

/* Gemini Free Tier: Roteiro + Chat */
async function callGemini(promptText) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const err = new Error("IA oficial pendente de configuração (GEMINI_API_KEY ausente no servidor).");
    err.status = 503;
    throw err;
  }
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] })
  });
  const data = await resp.json();
  if (!resp.ok) {
    const err = new Error(data?.error?.message || `Erro HTTP ${resp.status} no Gemini`);
    err.status = resp.status;
    throw err;
  }
  return (data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "").trim();
}

app.post("/api/ai", async (req, res) => {
  try {
    const nome = String(req.body?.nome || "").trim();
    const detalhes = String(req.body?.detalhes || "").trim();
    const modelo = String(req.body?.modelo || "demonstracao").trim();
    const duracao = Number(req.body?.duracao || 30);
    if (!nome) return res.status(400).json({ error: "Informe o nome do produto." });

    const prompt = [
      "Você é a Alis AI, assistente em português brasileiro para afiliados.",
      `Crie um roteiro comercial curto de ${duracao} segundos (estilo: ${modelo}) para o produto: "${nome}".`,
      `Dados reais confirmados pelo usuário: "${detalhes || "não informados"}".`,
      "REGRAS: 1) NÃO invente características, descontos, certificações ou resultados. 2) Termine com 'Confira o produto no link oficial'. 3) Responda em JSON puro com as chaves: titulo, capa, roteiro, legenda, cta, hashtags (array com no máximo 3 strings)."
    ].join("\n");

    const raw = await callGemini(prompt);
    let parsed = null;
    try {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]);
    } catch {}

    res.json({
      titulo: parsed?.titulo || `${nome} — Roteiro Alis AI`,
      capa: parsed?.capa || nome,
      roteiro: parsed?.roteiro || raw,
      legenda: parsed?.legenda || `${nome}. Confira o produto no link oficial.`,
      cta: parsed?.cta || "Confira o produto no link oficial",
      hashtags: Array.isArray(parsed?.hashtags) ? parsed.hashtags.slice(0, 3) : ["#achadinhos", "#oferta", "#alisai"],
      aviso: "Gerado pela Gemini API oficial configurada no servidor."
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();
    const context = String(req.body?.context || "Início").trim();
    if (!message) return res.status(400).json({ error: "Digite uma mensagem." });

    const prompt = [
      "Você é a Alis, assistente curta, acolhedora e objetiva do app Alis AI em português brasileiro.",
      `Tela atual: ${context}.`,
      `Status real do servidor: IA de texto/chat=${Boolean(process.env.GEMINI_API_KEY)}, Imagem=${Boolean(process.env.CLOUDFLARE_API_TOKEN)}, Mercado Pago=${Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN)}.`,
      "Regras: responda curto para iniciantes, nunca invente integrações desconectadas, nunca peça senhas ou chaves.",
      `Pergunta do usuário: ${message}`
    ].join("\n");

    const reply = await callGemini(prompt);
    res.json({ reply });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

/* Imagem gratuita via Cloudflare Workers AI (se configurada) */
app.post("/api/media/image", requireUser, async (req, res) => {
  const accId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accId || !token) {
    return res.status(503).json({ error: "Provedor de imagem pendente de configuração oficial." });
  }
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "Informe o prompt da imagem." });

  try {
    const resp = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accId}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });
    const data = await resp.json();
    if (!resp.ok || !data?.result?.image) return res.status(502).json({ error: "Erro ao gerar imagem." });
    res.json({ imageDataUrl: `data:image/png;base64,${data.result.image}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* Mercado Pago Checkout Pro + Webhook */
function getPlanCatalog() {
  try {
    if (process.env.ALIS_PLAN_CATALOG_JSON) return JSON.parse(process.env.ALIS_PLAN_CATALOG_JSON);
  } catch {}
  return [
    { id: "inicial", name: "Inicial", credits: 1000, videos: 50, price: 99, bonus: true },
    { id: "criador", name: "Criador", credits: 2000, videos: 100, price: 189, bonus: true },
    { id: "pro", name: "Pro", credits: 5000, videos: 250, price: 449, bonus: true },
    { id: "escala", name: "Escala", credits: 10000, videos: 500, price: 799, bonus: true }
  ];
}

app.get("/api/plans", (req, res) => {
  res.json({ checkoutConfigured: Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN), plans: getPlanCatalog() });
});

app.post("/api/payments/mercado-pago/checkout", requireUser, async (req, res) => {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if (!accessToken) return res.status(503).json({ error: "Checkout pendente de configuração oficial." });

  const plan = getPlanCatalog().find((p) => p.id === String(req.body?.planId || "").trim());
  if (!plan || !(Number(plan.price) > 0)) return res.status(400).json({ error: "Plano inválido." });

  const orderId = "ord_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  const publicUrl = (process.env.APP_PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");

  try {
    const resp = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ id: plan.id, title: `Alis AI — Plano ${plan.name}`, quantity: 1, currency_id: "BRL", unit_price: Number(plan.price) }],
        external_reference: orderId,
        notification_url: `${publicUrl}/api/webhooks/mercado-pago`,
        back_urls: { success: `${publicUrl}/?pg=ok`, pending: `${publicUrl}/?pg=pend`, failure: `${publicUrl}/?pg=err` },
        auto_return: "approved"
      })
    });
    const pref = await resp.json();
    if (!resp.ok || !pref.init_point) return res.status(502).json({ error: pref.message || "Erro no Mercado Pago." });

    const db = readDb();
    getCol(db, "pedidos")[orderId] = {
      id: orderId, dono: req.ownerKey, email: req.user.email, tipo: "assinatura",
      planId: plan.id, valor: Number(plan.price), creditos: Number(plan.credits),
      bonusElegivel: Boolean(plan.bonus), bonusLiberado: false, status: "pagamento_iniciado",
      criadoEm: new Date().toISOString()
    };
    writeDb(db);
    res.json({ orderId, init_point: pref.init_point });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/webhooks/mercado-pago", async (req, res) => {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  if (!accessToken || !secret) return res.status(503).json({ error: "Webhook pendente de configuração." });

  const xSig = req.headers["x-signature"];
  const xReqId = req.headers["x-request-id"];
  if (!xSig || !xReqId) return res.status(401).json({ error: "Cabeçalhos ausentes." });

  let ts = "", v1 = "";
  String(xSig).split(",").forEach((p) => {
    const [k, v] = p.split("=");
    if (k?.trim() === "ts") ts = (v || "").trim();
    if (k?.trim() === "v1") v1 = (v || "").trim();
  });
  const dataId = String(req.query["data.id"] || req.body?.data?.id || "").toLowerCase();
  let manifest = "";
  if (dataId) manifest += `id:${dataId};`;
  if (xReqId) manifest += `request-id:${xReqId};`;
  manifest += `ts:${ts};`;

  const hash = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(hash), b = Buffer.from(v1);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Assinatura inválida." });

  if (!dataId) return res.status(200).json({ ignored: true });
  const db = readDb();
  const proc = getCol(db, "webhooks_processados");
  if (proc[dataId]) return res.status(200).json({ idempotent: true });

  const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const payment = await mpResp.json();
  const order = getCol(db, "pedidos")[payment.external_reference];
  if (!order) return res.status(200).json({ orderNotFound: true });

  if (payment.status === "approved" && payment.currency_id === "BRL" && Number(payment.transaction_amount) === Number(order.valor)) {
    order.status = "pagamento_aprovado";
    order.bonusLiberado = Boolean(order.bonusElegivel);
    const movId = "mov_mp_" + dataId;
    getCol(db, "creditos_mov")[movId] = {
      id: movId, dono: order.dono, tipo: "compra", qtd: Number(order.creditos),
      descricao: `Plano ${order.planId} (MP #${dataId})`, criadoEm: new Date().toISOString()
    };
    proc[dataId] = { at: new Date().toISOString() };
  } else {
    order.status = payment.status || "pendente";
  }
  writeDb(db);
  res.status(200).json({ ok: true });
});

app.get("/api/ebook/download", requireUser, (req, res) => {
  const db = readDb();
  const ok = Object.values(getCol(db, "pedidos")).some(
    (p) => p.dono === req.ownerKey && p.status === "pagamento_aprovado" && p.bonusLiberado
  );
  if (!ok) return res.status(403).json({ error: "Bônus bloqueado até confirmação oficial do webhook." });
  if (!fs.existsSync(EBOOK_FILE)) return res.status(404).json({ error: "Bônus preparado. O arquivo será disponibilizado após o upload do material oficial." });
  res.download(EBOOK_FILE, "Ebook-Alis-AI-Iniciantes.pdf");
});

app.listen(PORT, () => console.log(`Alis AI servidor ativo na porta ${PORT}`));
