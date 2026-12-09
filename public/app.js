(function () {
  let currentView = "home", user = null, credits = 200, health = {}, plans = [];
  let videos = [], groups = [], opps = [], uploadedImages = [];
  const mascotMap = { avatar: "", boas_vindas: "", analise: "", carregamento: "", espera: "", erro: "", conclusao: "" };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function imgFromSrc(src) {
    return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }
  function removeWhiteBg(img) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0);
    const im = ctx.getImageData(0, 0, w, h), d = im.data, vis = new Uint8Array(w * h), q = new Int32Array(w * h);
    let head = 0, tail = 0;
    const push = (x, y) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const p = y * w + x; if (vis[p]) return; const i4 = p * 4;
      if (d[i4 + 3] < 15 || (d[i4] >= 242 && d[i4 + 1] >= 242 && d[i4 + 2] >= 242)) { vis[p] = 1; q[tail++] = p; }
    };
    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
    for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
    while (head < tail) { const p = q[head++], px = p % w, py = (p - px) / w; d[p * 4 + 3] = 0; push(px + 1, py); push(px - 1, py); push(px, py + 1); push(px, py - 1); }
    ctx.putImageData(im, 0, 0); return c;
  }
  function findSegs(counts, minV, minSize, minGap) {
    const out = []; let inS = false, start = 0, gap = 0;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > minV) { if (!inS) { inS = true; start = i; } gap = 0; }
      else if (inS) { gap++; if (gap >= minGap) { if (i - gap - start + 1 >= minSize) out.push([start, i - gap]); inS = false; } }
    }
    if (inS && counts.length - 1 - start + 1 >= minSize) out.push([start, counts.length - 1]);
    return out;
  }
  function trimAndExport(canvas, x0, y0, x1, y1) {
    const w = canvas.width, d = canvas.getContext("2d").getImageData(0, 0, w, canvas.height).data;
    let minX = x1, maxX = x0, minY = y1, maxY = y0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (d[(y * w + x) * 4 + 3] > 20) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (maxX <= minX || maxY <= minY) return null;
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bh > bw * 1.45) {
      let bestY = Math.floor((minY + maxY) / 2), bestC = Infinity;
      for (let y = Math.floor(minY + bh * 0.35); y <= Math.floor(minY + bh * 0.65); y++) {
        let c = 0; for (let x = minX; x <= maxX; x++) if (d[(y * w + x) * 4 + 3] > 20) c++;
        if (c < bestC) { bestC = c; bestY = y; }
      }
      return [trimAndExport(canvas, minX, minY, maxX, bestY - 1), trimAndExport(canvas, minX, bestY + 1, maxX, maxY)].flat().filter(Boolean);
    }
    const pad = 8, out = document.createElement("canvas");
    out.width = bw + pad * 2; out.height = bh + pad * 2;
    out.getContext("2d").drawImage(canvas, minX, minY, bw, bh, pad, pad, bw, bh);
    return [out.toDataURL("image/png")];
  }
  function sliceSheet(canvas) {
    const w = canvas.width, h = canvas.height, d = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    const rc = new Int32Array(h);
    for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) c++; rc[y] = c; }
    const rows = findSegs(rc, Math.max(8, Math.floor(w * 0.01)), Math.floor(h * 0.12), 4), poses = [];
    rows.forEach(([y0, y1]) => {
      const cc = new Int32Array(w);
      for (let x = 0; x < w; x++) { let c = 0; for (let y = y0; y <= y1; y++) if (d[(y * w + x) * 4 + 3] > 20) c++; cc[x] = c; }
      findSegs(cc, Math.max(4, Math.floor((y1 - y0) * 0.01)), Math.floor(w * 0.06), 4).forEach(([x0, x1]) => {
        const res = trimAndExport(canvas, x0, y0, x1, y1); if (res) poses.push(...res);
      });
    });
    return { rows: rows.length, poses };
  }

  async function loadMascots() {
    try {
      const r = await fetch("/api/mascot-sheets").then((x) => x.json());
      if (r.files && r.files.length) {
        let s1 = [], s2 = [];
        for (const url of r.files) {
          const res = sliceSheet(removeWhiteBg(await imgFromSrc(url)));
          if (res.poses.length >= 7 && !s2.length) s2 = res.poses;
          else if (res.poses.length <= 6 && !s1.length) s1 = res.poses;
          else if (!s2.length) s2 = res.poses; else s1 = res.poses;
        }
        mascotMap.avatar = s1[0] || s2[1] || s2[0] || "";
        mascotMap.boas_vindas = s1[4] || s2[0] || s1[0] || "";
        mascotMap.analise = s1[2] || s2[7] || s2[4] || mascotMap.boas_vindas;
        mascotMap.carregamento = s1[1] || s2[2] || mascotMap.boas_vindas;
        mascotMap.espera = s2[5] || s1[1] || mascotMap.boas_vindas;
        mascotMap.erro = s2[4] || s1[2] || mascotMap.boas_vindas;
        mascotMap.conclusao = s2[3] || s1[0] || mascotMap.boas_vindas;
      }
    } catch {}
    const put = (id, src, fb) => { if ($(id)) $(id).innerHTML = src ? `<img src="${src}" alt="Alis AI" />` : `<div class="mascot-fallback">${fb}</div>`; };
    put("topAvatarBox", mascotMap.avatar, "Alis");
    put("heroMascotBox", mascotMap.boas_vindas, "Suba a foto da Alis em public/");
    put("summaryMascotBox", mascotMap.boas_vindas, "Alis");
    put("chatFabPic", mascotMap.avatar || mascotMap.boas_vindas, "💬");
    put("chatHeadPic", mascotMap.avatar || mascotMap.boas_vindas, "💬");
    renderGenBanner("analise", "Estúdio Alis AI", "Envie link ou 1 a 5 imagens para criar seu conteúdo.");
  }

  function renderGenBanner(pose, title, desc) {
    const el = $("genMascotBanner"), src = mascotMap[pose] || mascotMap.boas_vindas;
    el.innerHTML = `<div class="mascot-inline-img">${src ? `<img src="${src}" alt="Alis AI" />` : `<div class="mascot-fallback">Alis</div>`}</div>` +
      `<div><strong>${esc(title)}</strong><span>${esc(desc)}</span></div>`;
  }

  function navigate(view, subTab) {
    currentView = view;
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    const bnav = (view === "opportunities" || view === "results") ? "home" : view;
    document.querySelectorAll("#bottomNav .bnav-btn").forEach((b) => b.classList.toggle("active", b.getAttribute("data-nav") === bnav));
    if (subTab && view === "account") {
      document.querySelectorAll("#accTabs .pill-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-tab") === subTab));
      document.querySelectorAll("#view-account .subpanel").forEach((p) => p.classList.toggle("active", p.id === "atab-" + subTab));
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll("[data-nav]").forEach((el) => el.addEventListener("click", () => navigate(el.getAttribute("data-nav"), el.getAttribute("data-sub"))));
  $("btnTopHome").onclick = () => navigate("home");
  $("btnCreditsPill").onclick = () => navigate("account", "plans");
  $("btnStartNow").onclick = () => navigate("account", "plans");

  const bindTabs = (barId, prefix, viewId) => {
    $(barId).querySelectorAll(".pill-tab").forEach((b) => b.addEventListener("click", () => {
      const t = b.getAttribute("data-tab");
      $(barId).querySelectorAll(".pill-tab").forEach((x) => x.classList.remove("active")); b.classList.add("active");
      $(viewId).querySelectorAll(".subpanel").forEach((p) => p.classList.toggle("active", p.id === prefix + t));
    }));
  };
  bindTabs("grpTabs", "gtab-", "view-groups");
  bindTabs("accTabs", "atab-", "view-account");

  async function api(url, method, body) {
    const res = await fetch(url, { method: method || "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.erro || "HTTP " + res.status);
    return data;
  }

  async function bootData() {
    try { health = (await api("/api/health")).providers || {}; } catch {}
    try { user = (await api("/_api/d/_me")).usuario; } catch {}
    if (user) {
      $("topHelloTitle").textContent = "Olá, " + (user.nome || user.email.split("@")[0]) + "!";
      $("accUserTitle").textContent = user.nome || user.email;
      $("accUserDesc").textContent = user.email + " • Conectado na sua conta.";
      $("btnAuthAction").style.display = "none"; $("btnLogoutAction").style.display = "inline-flex";
      try {
        const [v, g, c] = await Promise.all([api("/_api/d/videos"), api("/_api/d/grupos"), api("/_api/d/creditos_mov")]);
        videos = v.itens || []; groups = g.itens || [];
        credits = (c.itens || []).reduce((acc, it) => acc + (Number(it.qtd) || 0), 0);
        $("topCreditsVal").textContent = credits;
      } catch {}
    }
    try {
      const p = await api("/api/plans"); plans = p.plans || [];
      $("mpBadgeState").textContent = p.checkoutConfigured ? "Conectado" : "Pendente";
      $("mpBadgeState").className = "badge " + (p.checkoutConfigured ? "ok" : "warn");
      $("mpMsg").textContent = p.checkoutConfigured ? "Mercado Pago ativo! Escolha um plano acima." : "Checkout pendente de configuração oficial.";
    } catch {}
    renderStatuses(); renderLists();
  }

  $("btnAuthAction").onclick = () => { location.href = "/_api/d/_auth/entrar?volta=" + encodeURIComponent(location.pathname); };
  $("btnLogoutAction").onclick = async () => { await api("/_api/d/_auth/sair", "POST"); location.reload(); };

  function renderStatuses() {
    const list = [
      { name: "Gemini (Chat e Roteiros)", ok: health.geminiText },
      { name: "Cloudflare AI (Imagens)", ok: health.cloudflareImage },
      { name: "Muse (Imagem / Vídeo)", ok: health.muse },
      { name: "Mercado Pago", ok: health.mercadoPago && health.mercadoPagoWebhook },
      { name: "Telegram Bot", ok: health.telegram },
      { name: "Shopee Open Platform", ok: health.shopee },
      { name: "TikTok Shop / Posting", ok: health.tiktok },
      { name: "Mercado Livre", ok: health.mercadoLivre },
      { name: "Meta (Instagram / Facebook)", ok: health.meta },
      { name: "WhatsApp Business", ok: health.whatsapp }
    ];
    $("homeServicesList").innerHTML = ""; $("accServicesList").innerHTML = "";
    list.forEach((s, i) => {
      const html = `<div class="list-row-left"><div class="icon-circle ${s.ok ? "teal" : "muted"}" style="width:36px;height:36px;border-radius:10px;"><span style="font-weight:800;font-size:12px;">${esc(s.name[0])}</span></div>` +
        `<div><strong>${esc(s.name)}</strong><small>${s.ok ? "Conectado" : "Pendente de configuração"}</small></div></div><span class="badge ${s.ok ? "ok" : "warn"}">${s.ok ? "Ativo" : "Pendente"}</span>`;
      const b1 = document.createElement("button"); b1.className = "list-row"; b1.innerHTML = html; b1.onclick = () => navigate("account", "apis");
      $("accServicesList").appendChild(b1);
      if (i < 4) { const b2 = b1.cloneNode(true); b2.onclick = () => navigate("account", "apis"); $("homeServicesList").appendChild(b2); }
    });
    $("providersList").innerHTML = [
      { n: "Google Gemini (Texto / Roteiro / Chat)", ok: health.geminiText },
      { n: "Cloudflare Workers AI (Imagens)", ok: health.cloudflareImage },
      { n: "Muse (Imagem / Vídeo)", ok: health.muse },
      { n: "Google Flow / Veo (Vídeo)", ok: false }
    ].map((p) => `<div class="list-row"><div><strong>${esc(p.n)}</strong><small>${p.ok ? "Conectado" : "Pendente de configuração"}</small></div><span class="badge ${p.ok ? "ok" : "warn"}">${p.ok ? "Ativo" : "Pendente"}</span></div>`).join("");
  }

  function renderLists() {
    $("homeCounterTitle").textContent = `Você tem ${videos.length} conteúdos e ${groups.length} grupos`;
    $("libraryList").innerHTML = videos.length ? videos.map((v) => `<div class="list-row"><div><strong>${esc(v.titulo || v.produtoNome)}</strong><small>${esc(v.status || "Rascunho")}</small></div></div>`).join("") : `<div class="list-row"><small>Nenhum conteúdo salvo ainda.</small></div>`;
    $("grpSavedList").innerHTML = groups.length ? groups.map((g) => `<div class="list-row"><div><strong>${esc(g.nome)}</strong><small>${esc(g.canal)} • ${esc(g.link)}</small></div></div>`).join("") : `<div class="list-row"><small>Nenhum grupo cadastrado ainda.</small></div>`;
    const pl = $("plansList"); pl.innerHTML = "";
    plans.forEach((p) => {
      const b = document.createElement("button"); b.className = "list-row";
      b.innerHTML = `<div><strong>${esc(p.name)} — R$ ${p.price}</strong><small>${p.credits} créditos • até ${p.videos} vídeos ${p.bonus ? "• Inclui E-book" : ""}</small></div><span class="badge">Assinar</span>`;
      b.onclick = async () => {
        try { const r = await api("/api/payments/mercado-pago/checkout", "POST", { planId: p.id }); if (r.init_point) window.open(r.init_point, "_blank"); }
        catch (err) { $("mpMsg").textContent = err.message; }
      };
      pl.appendChild(b);
    });
  }

  function setStep(n) {
    document.querySelectorAll("#genStepper .pill-tab").forEach((b) => b.classList.toggle("active", Number(b.getAttribute("data-step")) === n));
    document.querySelectorAll(".step-pane").forEach((p) => p.classList.toggle("active", p.id === "gstep-" + n));
    if (n === 4) {
      $("prevInfo").textContent = `Modelo: ${$("vModel").selectedOptions[0].text} (${$("vFormat").value})\nCapa: ${$("sCover").value}\n\n${$("sCaption").value}`;
      if (uploadedImages.length && !$("prevImgWrap").innerHTML) $("prevImgWrap").innerHTML = `<img src="${uploadedImages[0]}" style="width:100%;max-height:180px;object-fit:contain;border-radius:10px;" />`;
    }
  }
  document.querySelectorAll("#genStepper .pill-tab").forEach((b) => b.onclick = () => setStep(Number(b.getAttribute("data-step"))));
  document.querySelectorAll("[data-gostep]").forEach((b) => b.onclick = () => setStep(Number(b.getAttribute("data-gostep"))));

  $("prodFiles").addEventListener("change", (e) => {
    uploadedImages = Array.from(e.target.files || []).slice(0, 5).map((f) => URL.createObjectURL(f));
    $("prodThumbs").innerHTML = uploadedImages.map((u) => `<div class="thumb-item"><img src="${u}" alt="Produto" /></div>`).join("");
  });
  $("btnNext1").onclick = () => { if (!$("prodLink").value.trim() && !uploadedImages.length) { $("msgStep1").className = "alert err"; $("msgStep1").textContent = "Informe link ou imagens do produto."; return; } setStep(2); };
  $("btnNext2").onclick = () => {
    const cat = $("secCat").value, per = $("secPerson").value;
    if ((cat === "lingerie" || cat === "adulto" || cat === "restrito") && per === "crianca") { $("safetyBox").className = "alert err"; $("safetyBox").textContent = "Bloqueado para essa categoria."; return; }
    if (!$("pName").value.trim() || !$("secConfirmData").checked) { $("safetyBox").className = "alert err"; $("safetyBox").textContent = "Preencha o nome e marque a confirmação."; return; }
    setStep(3);
  };
  const fillFallback = () => {
    const n = $("pName").value.trim() || "Produto", pr = $("pPrice").value.trim();
    $("sCover").value = n + (pr ? " • " + pr : "");
    $("sScript").value = `Conheça ${n}. ${$("pFeat").value.trim()}\nConfira o produto no link oficial.`;
    $("sCaption").value = `${n}${pr ? " por " + pr : ""}. Confira o produto no link oficial. #achadinhos #oferta #alisai`;
  };
  $("btnNext3").onclick = () => { if ($("vMusic").value === "nao_confirmado") { $("audioBox").className = "alert err"; $("audioBox").textContent = "Áudio sem licença comercial."; return; } fillFallback(); setStep(4); };
  $("btnGenScriptAi").onclick = async () => {
    if ($("vMusic").value === "nao_confirmado") { $("audioBox").className = "alert err"; $("audioBox").textContent = "Áudio sem licença comercial."; return; }
    renderGenBanner("carregamento", "Alis criando...", "Consultando Gemini API oficial.");
    try {
      const r = await api("/api/ai", "POST", { nome: $("pName").value.trim(), detalhes: [$("pBrand").value, $("pColor").value, $("pPrice").value, $("pFeat").value].filter(Boolean).join(", "), modelo: $("vModel").value, duracao: Number($("vDuration").value) });
      $("sCover").value = r.capa; $("sScript").value = r.roteiro; $("sCaption").value = `${r.legenda}\n${r.cta}\n${(r.hashtags || []).join(" ")}`;
      $("prevBadge").textContent = "Roteiro IA Real"; $("prevBadge").className = "badge ok";
      renderGenBanner("conclusao", "Pronto!", "Revise o conteúdo antes de salvar ou continuar.");
    } catch (err) { renderGenBanner("espera", "IA pendente", err.message); fillFallback(); }
    setStep(4);
  };
  $("btnGenCoverImg").onclick = async () => {
    try { const r = await api("/api/media/image", "POST", { prompt: `Commercial studio product photography background for ${$("pName").value.trim()}, clean lighting` }); $("prevImgWrap").innerHTML = `<img src="${r.imageDataUrl}" style="width:100%;max-height:220px;object-fit:contain;border-radius:10px;" />`; }
    catch (err) { alert(err.message); }
  };
  $("btnSaveLib").onclick = async () => {
    const item = { id: "vid_" + Date.now(), produtoNome: $("pName").value.trim(), titulo: $("sCover").value.trim() || $("pName").value.trim(), roteiro: $("sScript").value, status: "Rascunho revisável" };
    if (user) { try { await api("/_api/d/videos/" + item.id, "PUT", item); } catch {} }
    videos.unshift(item); renderLists(); renderGenBanner("conclusao", "Salvo!", "Disponível na Biblioteca.");
  };
  $("btnApprovePrev").onclick = () => setStep(5);
  $("btnSaveSoc").onclick = () => {
    if (!$("socAck").checked) return ($("socMsg").textContent = "Confirme o rascunho antes de salvar.");
    videos.unshift({ id: "soc_" + Date.now(), titulo: `[${$("socNet").value}] Rascunho`, status: "Rascunho OAuth pendente" }); renderLists();
    $("socMsg").textContent = "Rascunho salvo! Publicação real aguarda OAuth oficial.";
  };
  $("btnAddGrp").onclick = async () => {
    const nome = $("gName").value.trim(), link = $("gLink").value.trim(); if (!nome || !link) return;
    const g = { id: "grp_" + Date.now(), nome, link, canal: $("gChan").value };
    if (user) { try { await api("/_api/d/grupos/" + g.id, "PUT", g); } catch {} }
    groups.unshift(g); $("gName").value = ""; $("gLink").value = ""; renderLists();
  };
  $("btnSendTg").onclick = async () => {
    const out = $("tgSendMsg");
    try {
      const r = await api("/api/groups/telegram/send", "POST", { chatId: $("tgChatId").value.trim(), text: $("tgOfferText").value.trim() });
      out.className = "alert ok"; out.textContent = "Oferta publicada no Telegram! (Mensagem #" + r.messageId + ")";
    } catch (err) { out.className = "alert warn"; out.textContent = err.message; }
  };
  $("btnSaveAr").onclick = () => { $("arMsgOut").textContent = "Regra salva localmente. Sem disparo até API oficial autorizada."; };

  $("btnAskAiOpps").onclick = async () => {
    const store = $("oppStore").value, niche = $("oppNiche").value.trim() || "mais vendidos do dia a dia";
    const out = $("oppAiResult");
    out.className = "alert"; out.textContent = "A Alis está pesquisando ideias estratégicas para " + store + "...";
    try {
      const prompt = `Sugira 4 tipos de produtos com boa demanda na ${store} no nicho "${niche}" para afiliado divulgar hoje. Para cada item traga: 1) Nome do tipo de produto, 2) Palavra-chave exata para buscar na loja oficial, 3) Gancho de vídeo curto. NÃO invente preço, estoque, link nem comissão.`;
      const r = await api("/api/chat", "POST", { message: prompt, context: "Produtos em Alta" });
      out.className = "alert ok"; out.textContent = r.reply + "\n\n(Obs.: preços, estoque e comissões em tempo real aparecem quando a API oficial da loja for conectada.)";
    } catch (err) { out.className = "alert warn"; out.textContent = err.message; }
  };

  $("btnAddOpp").onclick = () => {
    const n = $("oppName").value.trim(), u = $("oppUrl").value.trim(); if (!n || !u) return;
    opps.unshift({ n, u });
    $("oppList").innerHTML = opps.map((o) => `<button class="list-row" onclick="window.__useOpp('${esc(o.n)}','${esc(o.u)}')"><div><strong>${esc(o.n)}</strong><small>${esc(o.u)}</small></div><span class="chevron">Criar &rsaquo;</span></button>`).join("");
    $("oppName").value = ""; $("oppUrl").value = "";
  };
  window.__useOpp = (n, u) => { $("pName").value = n; $("prodLink").value = u; navigate("generate"); setStep(2); };

  $("btnEbookDl").onclick = async () => {
    try { const res = await fetch("/api/ebook/download"); if (!res.ok) throw new Error((await res.json()).error); window.open("/api/ebook/download", "_blank"); }
    catch (err) { $("ebookMsg").textContent = err.message; }
  };

  $("btnChatToggle").onclick = () => $("chatDrawer").classList.toggle("open");
  $("btnChatClose").onclick = () => $("chatDrawer").classList.remove("open");
  $("chatForm").onsubmit = async (e) => {
    e.preventDefault();
    const inp = $("chatInput"), text = inp.value.trim(); if (!text) return;
    inp.value = "";
    const box = $("chatMsgs"); box.innerHTML += `<div class="cmsg user">${esc(text)}</div>`; box.scrollTop = box.scrollHeight;
    try { const r = await api("/api/chat", "POST", { message: text, context: currentView }); box.innerHTML += `<div class="cmsg bot">${esc(r.reply)}</div>`; }
    catch (err) { box.innerHTML += `<div class="cmsg bot">${esc(err.message)}</div>`; }
    box.scrollTop = box.scrollHeight;
  };

  loadMascots();
  bootData();
})();
