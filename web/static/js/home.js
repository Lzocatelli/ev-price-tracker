/* Página inicial: hero animado, filtros, cards e marcas */

/* ---------- Hero: estrada de luz em perspectiva (canvas) ---------- */
(function heroCanvas() {
  const canvas = document.getElementById("hero-canvas");
  const ctx = canvas.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w, h, streaks = [];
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
    if (!reduce) requestAnimationFrame(frame);
  }
  resize(); addEventListener("resize", resize); frame();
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
  const item = (b) => `<button class="marquee-item" data-brand="${b.slug}" type="button">${brandMark(b.slug, b.name, "md")}<span>${b.name}</span></button>`;
  // Lista duplicada para o loop da animação não ter emenda.
  document.getElementById("brand-marquee").innerHTML = list.map(item).join("") + list.map(item).join("");
  document.getElementById("brand-marquee").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-brand]"); if (!btn) return;
    document.getElementById("f-brand").value = btn.dataset.brand;
    state.brand = btn.dataset.brand; load();
    document.getElementById("explorar").scrollIntoView({ behavior: "smooth" });
  });
});

/* ---------- Filtros ---------- */
const state = { category: "", brand: "", q: "", max_price: "", zero_km: "true", order: "price_asc" };
let maxRange = 500;

api("/categories").then((cats) => {
  const box = document.getElementById("cat-chips");
  box.insertAdjacentHTML("beforeend", cats.map((c) => `<button class="chip" data-cat="${c.slug}">${c.name}</button>`).join(""));
  box.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip"); if (!chip) return;
    box.querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", c === chip));
    state.category = chip.dataset.cat; load();
  });
});
api("/brands").then((brands) => {
  document.getElementById("f-brand").insertAdjacentHTML("beforeend",
    brands.map((b) => `<option value="${b.slug}">${b.name}</option>`).join(""));
});

let debounce;
document.getElementById("f-q").addEventListener("input", (e) => {
  clearTimeout(debounce); debounce = setTimeout(() => { state.q = e.target.value.trim(); load(); }, 250);
});
document.getElementById("f-brand").addEventListener("change", (e) => { state.brand = e.target.value; load(); });
document.getElementById("f-order").addEventListener("change", (e) => { state.order = e.target.value; load(); });
const maxInput = document.getElementById("f-max");
maxInput.addEventListener("input", () => {
  const v = Number(maxInput.value);
  document.getElementById("f-max-label").textContent = v >= 900000 ? "qualquer preço" : fmt.brlShort(v);
  clearTimeout(debounce); debounce = setTimeout(() => { state.max_price = v >= 900000 ? "" : v; load(); }, 200);
});
document.getElementById("f-max-label").textContent = "qualquer preço";
document.getElementById("f-zero").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  e.currentTarget.querySelectorAll("button").forEach((x) => x.classList.toggle("is-active", x === b));
  state.zero_km = b.dataset.zero; load();
});

/* ---------- Cards ---------- */
function card(v, i) {
  const pct = v.range_inmetro_km ? Math.min(100, (v.range_inmetro_km / maxRange) * 100) : 0;
  return `
  <article class="card" style="animation-delay:${Math.min(i, 12) * 40}ms">
    <a href="${page(`/modelo/${v.model_slug}`)}" class="card-media">
      ${carImage(v)}
      <span class="badge ${v.is_zero_km ? "badge-new" : ""}">${fmt.year(v)}</span>
    </a>
    <div class="card-body">
      <div class="card-brand">${brandMark(v.brand_slug, v.brand)}${v.brand} · ${v.category ?? "—"}</div>
      <h3 class="card-title">${v.model}</h3>
      <div class="card-version">${v.version}</div>
      <div class="card-price">${fmt.brl(v.price_brl)}</div>
      <div class="range-bar"><i data-w="${pct}"></i></div>
      <div class="card-meta">
        <span>Autonomia <b>${fmt.km(v.range_inmetro_km)}</b></span>
        <span><b>${v.price_per_km ? fmt.brl(v.price_per_km) : "—"}</b>/km</span>
      </div>
      <div class="card-actions">
        ${compareButton(v)}
        <a class="card-link" href="${page(`/modelo/${v.model_slug}`)}">Ver modelo →</a>
      </div>
    </div>
  </article>`;
}

async function load() {
  const grid = document.getElementById("grid");
  grid.innerHTML = Array(6).fill('<div class="skeleton"></div>').join("");
  try {
    const [rows] = await Promise.all([api("/vehicles", { ...state, limit: 200 }), Brands.ready]);
    maxRange = Math.max(500, ...rows.map((r) => r.range_inmetro_km || 0));
    document.getElementById("result-count").textContent = `${rows.length} ${rows.length === 1 ? "versão" : "versões"}`;
    grid.innerHTML = rows.length ? rows.map(card).join("")
      : '<div class="empty">Nenhum carro com esses filtros. Tente aumentar o preço máximo.</div>';
    requestAnimationFrame(() => grid.querySelectorAll(".range-bar i").forEach((b) => (b.style.width = `${b.dataset.w}%`)));
  } catch (err) {
    grid.innerHTML = `<div class="empty">Não consegui falar com a API (${err.message}). O banco está rodando?</div>`;
  }
}
load();

/* ---------- Marcas frente a frente ---------- */
Promise.all([api("/brands/stats"), Brands.ready]).then(([all]) => {
  // Com muitas marcas, mostramos as que têm mais versões 0 km (as outras aparecem no gráfico).
  const stats = [...all].sort((a, b) => b.versions - a.versions).slice(0, 8)
    .sort((a, b) => Number(a.avg_price) - Number(b.avg_price));
  document.getElementById("brand-cards").innerHTML = stats.map((b) => `
    <article class="brand-card reveal" style="--glow:${brandColor(b.slug)}">
      <p class="eyebrow" style="color:${brandColor(b.slug)}">${b.versions} versões 0 km</p>
      <h3 class="brand-title">${brandMark(b.slug, b.name, "lg")}${b.name}</h3>
      <dl>
        <div><dt>Preço médio</dt><dd>${fmt.brlShort(b.avg_price)}</dd></div>
        <div><dt>A partir de</dt><dd>${fmt.brlShort(b.min_price)}</dd></div>
        <div><dt>Autonomia média</dt><dd>${fmt.km(b.avg_range_km)}</dd></div>
        <div><dt>R$ por km</dt><dd>${b.avg_price_per_km ? fmt.brl(b.avg_price_per_km) : "—"}</dd></div>
      </dl>
    </article>`).join("");
  observeReveals();
});

api("/vehicles", { zero_km: true, limit: 500 }).then((rows) => {
  const withRange = rows.filter((r) => r.range_inmetro_km);
  const byBrand = {};
  withRange.forEach((r) => (byBrand[r.brand_slug] ??= { label: r.brand, data: [] }).data.push({
    x: r.range_inmetro_km, y: Number(r.price_brl), name: `${r.model} ${r.version}`,
  }));
  new Chart(document.getElementById("scatter"), {
    type: "scatter",
    data: {
      datasets: Object.entries(byBrand).map(([slug, d]) => ({
        ...d, backgroundColor: brandColor(slug), borderColor: brandColor(slug),
        pointRadius: 6, pointHoverRadius: 10,
      })),
    },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 1200, easing: "easeOutQuart" },
      scales: {
        x: { title: { display: true, text: "Autonomia Inmetro (km)" } },
        y: { title: { display: true, text: "Preço FIPE" }, ticks: { callback: (v) => fmt.brlShort(v) } },
      },
      plugins: {
        legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 6, padding: 14 } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label} ${c.raw.name}: ${fmt.brl(c.raw.y)} · ${c.raw.x} km` } },
      },
    },
  });
});
