/* Página inicial: hero animado, filtros, cards e marcas */

/* ---------- Hero: estrada de luz em perspectiva (canvas) ---------- */
(function heroCanvas() {
  const canvas = document.getElementById("hero-canvas");
  const ctx = canvas.getContext("2d");
  let w, h, streaks = [], visible = true;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const colors = ["212,255,58", "57,214,255", "167,139,250", "255,255,255"];
  const spawn = () => ({
    lane: (Math.random() - 0.5) * 2.4, z: Math.random(), speed: 0.004 + Math.random() * 0.01,
    len: 0.04 + Math.random() * 0.12, c: colors[Math.floor(Math.random() * colors.length)],
  });
  for (let i = 0; i < 140; i++) streaks.push(spawn());

  const project = (lane, z) => {
    const horizon = h * 0.42, vx = w / 2;
    const p = Math.pow(z, 2.2);
    return [vx + lane * w * 0.9 * p, horizon + (h - horizon) * p * 1.3, p];
  };
  function frame() {
    ctx.fillStyle = "rgba(7,8,11,.35)"; ctx.fillRect(0, 0, w, h);
    // brilho do horizonte
    const g = ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, w * 0.5);
    g.addColorStop(0, "rgba(212,255,58,.10)"); g.addColorStop(1, "rgba(212,255,58,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (const s of streaks) {
      const [x1, y1, p1] = project(s.lane, s.z);
      const [x2, y2] = project(s.lane, Math.min(s.z + s.len, 1.2));
      ctx.strokeStyle = `rgba(${s.c},${0.15 + p1 * 0.7})`;
      ctx.lineWidth = 0.5 + p1 * 2.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      s.z += s.speed * (0.4 + s.z);
      if (s.z > 1.2) Object.assign(s, spawn(), { z: 0 });
    }
    if (!reducedMotion && visible) requestAnimationFrame(frame);
  }
  resize(); addEventListener("resize", resize); frame();
  // Fora da tela, a animação para: não gasta bateria de quem está lendo o resto.
  new IntersectionObserver(([en]) => {
    const was = visible; visible = en.isIntersecting;
    if (visible && !was && !reducedMotion) requestAnimationFrame(frame);
  }).observe(canvas);
})();

/* ---------- Estatísticas do topo ---------- */
api("/overview").then((o) => {
  document.getElementById("hero-month").textContent = fmt.month(o.reference_month);
  countUp(document.getElementById("st-versions"), o.versions);
  countUp(document.getElementById("st-brands"), o.brands, String, 900);
  countUp(document.getElementById("st-cheapest"), Math.round(o.cheapest_price), (n) => fmt.brlShort(n));
  document.getElementById("st-cheapest-label").textContent = `0 km mais barato · ${o.cheapest_label}`;
  if (o.longest_range_km) {
    countUp(document.getElementById("st-range"), o.longest_range_km);
    document.getElementById("st-range-label").textContent = `maior autonomia · ${o.longest_range_label}`;
  }
});

/* ---------- Faixa de logos (clique filtra pela marca) ---------- */
Brands.ready.then(() => {
  const list = Object.values(Brands.map).sort((a, b) => a.name.localeCompare(b.name));
  const item = (b, copy) => `<button class="marquee-item" data-brand="${b.slug}" type="button" ${copy ? 'tabindex="-1" aria-hidden="true"' : ""}>${brandMark(b.slug, b.name, "md")}<span>${b.name}</span></button>`;
  // Lista duplicada para o loop da animação não ter emenda (a cópia fica fora do teclado e do leitor de tela).
  document.getElementById("brand-marquee").innerHTML = list.map((b) => item(b)).join("") + list.map((b) => item(b, true)).join("");
  document.getElementById("brand-marquee").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-brand]"); if (!btn) return;
    showBrand(btn.dataset.brand);
  });
});

/* ---------- Filtros ----------
   O estado mora na URL (?marca=byd&ate=300000): dá para voltar, recarregar ou
   mandar o link para alguém sem perder a busca. */
const DEFAULTS = { category: "", brand: "", q: "", max_price: "", zero_km: "true", order: "price_asc" };
const URL_KEYS = { category: "categoria", brand: "marca", q: "busca", max_price: "ate", zero_km: "estado", order: "ordem" };
const ZERO_URL = { true: "0km", false: "usados", "": "todos" };
const PRICE_TOP = 900000;
const PAGE_SIZE = innerWidth < 720 ? 8 : 12;
const $ = (id) => document.getElementById(id);

function readUrl() {
  const qs = new URLSearchParams(location.search);
  const s = { ...DEFAULTS };
  for (const [key, name] of Object.entries(URL_KEYS)) if (qs.has(name)) s[key] = qs.get(name);
  if (qs.has("estado")) s.zero_km = Object.keys(ZERO_URL).find((k) => ZERO_URL[k] === s.zero_km) ?? DEFAULTS.zero_km;
  if (!ORDERS[s.order]) s.order = DEFAULTS.order;
  if (s.max_price && !(Number(s.max_price) >= 0)) s.max_price = "";
  return s;
}
function writeUrl() {
  const qs = new URLSearchParams();
  for (const [key, name] of Object.entries(URL_KEYS)) {
    if (state[key] !== DEFAULTS[key]) qs.set(name, key === "zero_km" ? ZERO_URL[state[key]] : state[key]);
  }
  history.replaceState({ shown }, "", `${location.pathname}${qs.toString() ? `?${qs}` : ""}${location.hash}`);
}

const state = readUrl();
let shown = history.state?.shown || PAGE_SIZE;   // quantos cards estão abertos (volta igual no "voltar" do navegador)
let found = [];

/* Deixa os controles com a cara do estado atual. */
function syncControls() {
  $("cat-chips").querySelectorAll(".chip").forEach((c) => {
    const on = c.dataset.cat === state.category;
    c.classList.toggle("is-active", on); c.setAttribute("aria-pressed", on);
  });
  $("f-zero").querySelectorAll("button").forEach((b) => {
    const on = b.dataset.zero === state.zero_km;
    b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", on);
  });
  if ($("f-q").value.trim() !== state.q) $("f-q").value = state.q;
  $("f-brand").value = state.brand;
  $("f-order").value = state.order;
  $("f-max").value = state.max_price || PRICE_TOP;
  const label = state.max_price ? fmt.brlShort(state.max_price) : "qualquer preço";
  $("f-max-label").textContent = label;
  $("f-max").setAttribute("aria-valuetext", label);

  const pills = [];
  if (state.q) pills.push(["q", `“${state.q}”`]);
  if (state.category) pills.push(["category", $("cat-chips").querySelector(".is-active")?.textContent || state.category]);
  if (state.brand) pills.push(["brand", Brands.map[state.brand]?.name || state.brand]);
  if (state.max_price) pills.push(["max_price", `até ${label}`]);
  $("pills").replaceChildren(...pills.map(([key, text]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pill"; b.dataset.reset = key; b.textContent = text;
    b.setAttribute("aria-label", `Remover filtro ${text}`);
    return b;
  }));
  if (pills.length) $("pills").insertAdjacentHTML("beforeend", '<button type="button" class="pill-clear" data-reset="all">Limpar filtros</button>');
  const hiddenOnes = pills.filter(([key]) => key !== "q" && key !== "category").length;
  $("filter-n").hidden = !hiddenOnes; $("filter-n").textContent = hiddenOnes;
}

/* Todo filtro passa por aqui: muda o estado, volta para a primeira página e busca. */
function setFilter(changes) {
  Object.assign(state, changes);
  shown = PAGE_SIZE;
  writeUrl(); syncControls();
  // Se a pessoa já tinha descido pela lista, volta para o começo dos resultados.
  const top = $("results").getBoundingClientRect().top;
  if (top < 0) scrollTo({ top: scrollY + top - $("filters").offsetHeight - 80, behavior: "instant" });
  return load();
}
function resetFilter(key) {
  const { order, zero_km } = state;
  setFilter(key === "all" ? { ...DEFAULTS, order, zero_km } : { [key]: DEFAULTS[key] });
}
function showBrand(slug) {
  setFilter({ ...DEFAULTS, brand: slug });
  $("explorar").scrollIntoView();
}

api("/categories").then((cats) => {
  $("cat-chips").insertAdjacentHTML("beforeend",
    cats.map((c) => `<button class="chip" type="button" data-cat="${c.slug}">${c.name}</button>`).join(""));
  syncControls();
});
Brands.ready.then(() => {
  const options = Object.values(Brands.map).map((b) => `<option value="${b.slug}">${b.name}</option>`).join("");
  $("f-brand").insertAdjacentHTML("beforeend", options);
  syncControls();
});

let debounce;
const later = (fn, ms) => { clearTimeout(debounce); debounce = setTimeout(fn, ms); };
$("cat-chips").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) setFilter({ category: c.dataset.cat }); });
$("f-zero").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setFilter({ zero_km: b.dataset.zero }); });
$("f-brand").addEventListener("change", (e) => setFilter({ brand: e.target.value }));
$("f-order").addEventListener("change", (e) => setFilter({ order: e.target.value }));
$("f-q").addEventListener("input", (e) => later(() => setFilter({ q: e.target.value.trim() }), 250));
$("f-max").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  const max_price = v >= PRICE_TOP ? "" : String(v);
  $("f-max-label").textContent = max_price ? fmt.brlShort(v) : "qualquer preço";
  later(() => setFilter({ max_price }), 200);
});
$("filter-toggle").addEventListener("click", () => {
  const open = $("filters").classList.toggle("is-open");
  $("filter-toggle").setAttribute("aria-expanded", open);
});
document.addEventListener("click", (e) => { const b = e.target.closest("[data-reset]"); if (b) resetFilter(b.dataset.reset); });

/* ---------- Vitrine ---------- */
let turn = 0;
function paint(from = 0) {
  const grid = $("grid");
  const maxRange = Math.max(500, ...found.map((r) => r.range_inmetro_km || 0));
  const html = found.slice(from, shown).map((v, i) => card(v, i, maxRange)).join("");
  if (from) grid.insertAdjacentHTML("beforeend", html); else grid.innerHTML = html;
  fillBars(grid);
  const n = Math.min(shown, found.length);
  $("more").hidden = n >= found.length;
  $("more-label").textContent = `Mostrando ${n} de ${found.length}`;
  $("more-bar").style.width = `${(100 * n) / found.length}%`;
}
$("more-btn").addEventListener("click", () => {
  const from = shown;
  shown += PAGE_SIZE * 2;
  writeUrl(); paint(from);
  $("grid").children[from]?.querySelector(".card-title a").focus({ preventScroll: true });
});

async function load() {
  const grid = $("grid"), mine = ++turn;
  grid.innerHTML = Array(Math.min(shown, 48)).fill('<div class="skeleton"></div>').join("");
  $("more").hidden = true;
  try {
    const [rows] = await Promise.all([api("/vehicles", { ...state, limit: 1000 }), Brands.ready]);
    if (mine !== turn) return;                            // chegou depois de um filtro mais novo
    found = rows;
    $("result-count").textContent = `${rows.length} ${rows.length === 1 ? "versão" : "versões"}`;
    if (rows.length) paint();
    else grid.innerHTML = `<div class="empty"><p>Nenhum carro com esses filtros.</p>
      ${state.zero_km === "true" ? '<button type="button" class="btn-ghost" id="try-used">Incluir usados</button>' : ""}
      <button type="button" class="btn-ghost" data-reset="all">Limpar filtros</button></div>`;
  } catch (err) {
    if (mine !== turn) return;
    $("result-count").textContent = "";
    grid.innerHTML = `<div class="empty"><p>Não consegui carregar os carros (${err.message}).</p>
      <button type="button" class="btn-ghost" id="retry">Tentar de novo</button></div>`;
  }
}
$("grid").addEventListener("click", (e) => {
  if (e.target.id === "try-used") setFilter({ zero_km: "" });
  if (e.target.id === "retry") load();
});
syncControls();
load().then(() => {
  // Quem chega por /#marcas: a vitrine acabou de mudar de altura, então acerta a posição.
  if (location.hash === "#marcas" && performance.getEntriesByType("navigation")[0]?.type === "navigate") $("marcas").scrollIntoView({ behavior: "instant" });
});

/* ---------- Marcas frente a frente ---------- */
Promise.all([api("/brands/stats"), Brands.ready]).then(([all]) => {
  // Com muitas marcas, mostramos as que têm mais versões 0 km (as outras aparecem no gráfico).
  const stats = [...all].sort((a, b) => b.versions - a.versions).slice(0, 8)
    .sort((a, b) => Number(a.avg_price) - Number(b.avg_price));
  document.getElementById("brand-cards").innerHTML = stats.map((b) => `
    <article class="brand-card reveal">
      <p class="eyebrow">${b.versions} versões 0 km</p>
      <h3 class="brand-title">${brandMark(b.slug, b.name, "lg")}<button type="button" data-brand="${b.slug}" aria-label="Ver carros ${b.name}">${b.name}</button></h3>
      <dl>
        <div><dt>Preço médio</dt><dd>${fmt.brlShort(b.avg_price)}</dd></div>
        <div><dt>A partir de</dt><dd>${fmt.brlShort(b.min_price)}</dd></div>
        <div><dt>Autonomia média</dt><dd>${fmt.km(b.avg_range_km)}</dd></div>
        <div><dt>R$ por km</dt><dd>${b.avg_price_per_km ? fmt.brl(b.avg_price_per_km) : "—"}</dd></div>
      </dl>
      <span class="card-link" aria-hidden="true">Ver carros →</span>
    </article>`).join("");
  observeReveals();
});
$("brand-cards").addEventListener("click", (e) => { const b = e.target.closest("[data-brand]"); if (b) showBrand(b.dataset.brand); });

/* ---------- Gráfico preço × autonomia ----------
   São quase 20 marcas: uma cor para cada não dá para distinguir. Então tudo fica
   cinza e a cor mostra só o que interessa: a fronteira eficiente e a marca escolhida. */
Promise.all([api("/vehicles", { zero_km: true, limit: 1000 }), Brands.ready]).then(([rows]) => {
  const cars = rows.filter((r) => r.range_inmetro_km);
  const frontier = efficientFrontier(cars);
  const onLine = new Set(frontier.map((v) => v.version_id));
  const point = (v) => ({ x: v.range_inmetro_km, y: Number(v.price_brl), v });
  const small = innerWidth < 720;
  const dot = { pointBorderColor: "#12151c", pointBorderWidth: 2, pointHoverBorderWidth: 2, pointHitRadius: 10 };

  // Nome do carro direto na linha, pulando os que ficariam um em cima do outro.
  const names = {
    id: "names",
    afterDatasetsDraw(c) {
      const { ctx } = c; let lastX = Infinity;
      ctx.save(); ctx.font = "500 12px Satoshi, system-ui, sans-serif"; ctx.fillStyle = "#f4f5f7";
      [...c.getDatasetMeta(0).data].reverse().forEach((p, i) => {
        if (lastX - p.x < (small ? 84 : 118)) return;
        ctx.textAlign = i === 0 ? "right" : "left";   // embaixo e à direita, onde a linha não passa
        ctx.fillText(frontier[frontier.length - 1 - i].model, p.x + (i === 0 ? 8 : 6), p.y + (i === 0 ? 22 : 18));
        lastX = p.x;
      });
      ctx.restore();
    },
  };
  const chart = new Chart($("scatter"), {
    type: "scatter",
    plugins: [names],
    data: {
      datasets: [
        { label: "Ninguém bate", data: frontier.map(point), showLine: true, borderColor: "#d4ff3a", borderWidth: 2,
          backgroundColor: "#d4ff3a", pointRadius: 6, pointHoverRadius: 9, ...dot },
        { label: "Marca", data: [], backgroundColor: "#39d6ff", pointRadius: 7, pointHoverRadius: 10, ...dot },
        { label: "Outras versões", data: cars.filter((v) => !onLine.has(v.version_id)).map(point),
          backgroundColor: "#5d6676", pointRadius: 5, pointHoverRadius: 9, ...dot },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: reducedMotion ? false : { duration: 900, easing: "easeOutQuart" },
      layout: { padding: { right: 12 } },
      onClick: (_, hit) => { if (hit.length) location.href = page(`/modelo/${chart.data.datasets[hit[0].datasetIndex].data[hit[0].index].v.model_slug}`); },
      onHover: (e, hit) => { e.native.target.style.cursor = hit.length ? "pointer" : ""; },
      scales: {
        x: { title: { display: true, text: "Autonomia Inmetro (km)" }, grid: { display: false } },
        // Escala logarítmica: a maioria custa de R$ 100 a 500 mil e sumiria embaixo dos Porsche de R$ 2 milhões.
        y: { type: "logarithmic", min: 75000, title: { display: true, text: "Preço FIPE (escala logarítmica)" },
          afterBuildTicks: (axis) => { axis.ticks = [1e5, 2e5, 5e5, 1e6, 2e6].map((value) => ({ value })); },
          ticks: { callback: (v) => fmt.brlShort(v) } },
      },
      plugins: {
        legend: { position: "bottom", labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 8, boxHeight: 8, padding: 18,
          filter: (item, data) => data.datasets[item.datasetIndex].data.length > 0 } },
        tooltip: { callbacks: {
          title: ([c]) => `${c.raw.v.brand} ${c.raw.v.model} ${c.raw.v.version}`,
          label: (c) => `${fmt.brl(c.raw.y)} · ${fmt.km(c.raw.x)} · ${fmt.brl(c.raw.v.price_per_km)}/km`,
        } },
      },
    },
  });

  const brands = [...new Map(cars.map((v) => [v.brand_slug, v.brand]))].sort((a, b) => a[1].localeCompare(b[1]));
  $("chart-brand").insertAdjacentHTML("beforeend", brands.map(([slug, name]) => `<option value="${slug}">${name}</option>`).join(""));
  $("chart-brand").addEventListener("change", (e) => {
    const slug = e.target.value, ds = chart.data.datasets;
    ds[1].label = brands.find(([s]) => s === slug)?.[1] ?? "Marca";
    ds[1].data = cars.filter((v) => v.brand_slug === slug).map(point);
    chart.update();
  });
  $("frontier-rows").innerHTML = frontier.map((v) => `<tr>
    <td><a href="${page(`/modelo/${v.model_slug}`)}"><b>${v.brand} ${v.model}</b> ${v.version}</a></td>
    <td>${fmt.km(v.range_inmetro_km)}</td><td>${fmt.brl(v.price_brl)}</td><td>${fmt.brl(v.price_per_km)}</td></tr>`).join("");
});
