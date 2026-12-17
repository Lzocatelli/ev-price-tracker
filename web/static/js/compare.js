/* Comparador: até 3 versões lado a lado + histórico de preço */

const ROWS = [
  { label: "Preço FIPE", get: (v) => Number(v.price_brl), show: fmt.brl, best: "min" },
  { label: "Autonomia", get: (v) => v.range_inmetro_km, show: fmt.km, best: "max" },
  { label: "R$ por km", get: (v) => (v.price_per_km ? Number(v.price_per_km) : null), show: (x) => (x ? fmt.brl(x) : "—"), best: "min" },
  { label: "Bateria", get: (v) => (v.battery_kwh ? Number(v.battery_kwh) : null), show: fmt.kwh, best: "max" },
  { label: "Categoria", get: (v) => v.category, show: (x) => x ?? "—" },
  { label: "Ano", get: (v) => fmt.year(v), show: (x) => x },
  { label: "Variação no período", get: (v) => (v.change_pct_3m == null ? null : Number(v.change_pct_3m)),
    show: (x) => (x == null ? "—" : `<span class="${x > 0 ? "up" : "down"}">${x > 0 ? "+" : ""}${x.toFixed(1).replace(".", ",")}%</span>`) },
  { label: "Código FIPE", get: (v) => v.fipe_code, show: (x) => `<span class="muted">${x}</span>` },
];

let chart;

async function render(items) {
  const box = document.getElementById("compare");
  const card = document.getElementById("history-card");
  if (!items.length) {
    box.style.setProperty("--cols", 1);
    box.innerHTML = `<div class="compare-empty">Nada para comparar ainda.<br>Busque um carro acima ou marque <b>Comparar</b> nos cards da <a href="${page("/#explorar")}" style="color:var(--accent)">página inicial</a>.</div>`;
    card.hidden = true;
    return;
  }
  await Brands.ready;
  const cars = await Promise.all(items.map((i) => api(`/vehicles/${i.id}`).catch(() => null)));
  const valid = cars.filter(Boolean);
  box.style.setProperty("--cols", valid.length);

  let html = '<div class="row-label"></div>' + valid.map((v) => `
    <div class="col-head">
      <a class="card-media" href="${page(`/modelo/${v.model_slug}`)}">${carImage(v)}</a>
      <div class="inner">
        <div class="card-brand">${brandMark(v.brand_slug, v.brand)}${v.brand}</div>
        <h3 class="card-title">${v.model}</h3>
        <div class="card-version">${v.version}</div>
      </div>
      <button class="btn-ghost remove" data-remove="${v.version_id}" type="button">Remover</button>
    </div>`).join("");

  for (const row of ROWS) {
    const vals = valid.map(row.get);
    const nums = vals.filter((x) => typeof x === "number");
    const best = row.best && nums.length > 1 ? (row.best === "min" ? Math.min(...nums) : Math.max(...nums)) : null;
    html += `<div class="row-label">${row.label}</div>` + vals.map((x) =>
      `<div class="val ${best !== null && x === best ? "is-best" : ""}">${row.show(x)}</div>`).join("");
  }
  box.innerHTML = html;

  card.hidden = false;
  const months = [...new Set(valid.flatMap((v) => v.history.map((h) => h.reference_month)))].sort();
  const palette = ["#d4ff3a", "#39d6ff", "#a78bfa"];
  chart?.destroy();
  chart = new Chart(document.getElementById("history"), {
    type: "line",
    data: {
      labels: months.map(fmt.month),
      datasets: valid.map((v, i) => ({
        label: `${v.model} ${v.version} (${fmt.year(v)})`,
        data: months.map((m) => { const h = v.history.find((x) => x.reference_month === m); return h ? Number(h.price_brl) : null; }),
        borderColor: palette[i], backgroundColor: palette[i], tension: 0.35, borderWidth: 2.5, pointRadius: 5, spanGaps: true,
      })),
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: { y: { ticks: { callback: (v) => fmt.brl(v) } } },
      plugins: {
        legend: { labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt.brl(c.raw)}` } },
      },
    },
  });
}

document.addEventListener("compare:change", (e) => render(e.detail));

/* ---------- Busca para adicionar ---------- */
const input = document.getElementById("pick-q");
const results = document.getElementById("pick-results");
let t;
input.addEventListener("input", () => {
  clearTimeout(t);
  t = setTimeout(async () => {
    const q = input.value.trim();
    if (q.length < 2) { results.innerHTML = ""; return; }
    const rows = await api("/vehicles", { q, limit: 12, order: "name" });
    results.innerHTML = rows.map((v) => `
      <li data-id="${v.version_id}" data-label="${v.model} ${v.version}${v.is_zero_km ? "" : ` ${v.model_year}`}">
        <span>${v.brand} ${v.model} ${v.version} · ${fmt.year(v)}</span><b>${fmt.brlShort(v.price_brl)}</b>
      </li>`).join("") || '<li class="muted">Nada encontrado</li>';
  }, 200);
});
results.addEventListener("click", (e) => {
  const li = e.target.closest("li[data-id]"); if (!li) return;
  if (!Compare.has(Number(li.dataset.id))) Compare.toggle({ id: Number(li.dataset.id), label: li.dataset.label });
  input.value = ""; results.innerHTML = "";
});
document.addEventListener("click", (e) => { if (!e.target.closest("#picker")) results.innerHTML = ""; });

render(Compare.list());
