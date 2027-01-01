/* Página de um modelo: foto grande, histórico e tabela de versões */

const slug = document.getElementById("model-hero").dataset.slug;
let chart;

function drawHistory(v) {
  document.getElementById("hist-title").textContent = `${v.model} ${v.version} · ${fmt.year(v)}`;
  const change = v.change_pct_3m == null ? null : Number(v.change_pct_3m);
  const el = document.getElementById("hist-change");
  el.innerHTML = change == null ? "" :
    `<span class="${change > 0 ? "up" : "down"}">${change > 0 ? "▲ +" : "▼ "}${change.toFixed(1).replace(".", ",")}%</span> no período`;

  const ctx = document.getElementById("history").getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, 400);
  grad.addColorStop(0, "rgba(212,255,58,.35)"); grad.addColorStop(1, "rgba(212,255,58,0)");
  chart?.destroy();
  chart = new Chart(ctx, {
    type: "line",
    data: {
      labels: v.history.map((h) => fmt.month(h.reference_month)),
      datasets: [{ data: v.history.map((h) => Number(h.price_brl)), borderColor: "#d4ff3a", backgroundColor: grad,
                   fill: true, tension: 0, borderWidth: 2, pointRadius: 5, pointBackgroundColor: "#07080b", pointBorderWidth: 2 }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt.brl(c.raw) } } },
      scales: { y: { ticks: { callback: (x) => fmt.brl(x) } } },
    },
  });
}

async function select(versionId, row) {
  document.querySelectorAll("#versions tbody tr").forEach((r) => {
    r.classList.toggle("is-selected", r === row);
    r.querySelector(".pick").setAttribute("aria-pressed", r === row);
  });
  drawHistory(await api(`/vehicles/${versionId}`));
}

/* Até 4 modelos da mesma categoria com o preço mais próximo (um card por modelo). */
async function similar(m, ref) {
  if (!ref.category_slug) return;
  const rows = await api("/vehicles", { category: ref.category_slug, zero_km: ref.is_zero_km, limit: 1000 });
  const gap = (v) => Math.abs(v.price_brl - ref.price_brl);
  const closest = {};
  rows.filter((v) => v.model_slug !== m.slug)
    .forEach((v) => { if (!closest[v.model_slug] || gap(v) < gap(closest[v.model_slug])) closest[v.model_slug] = v; });
  const list = Object.values(closest).sort((a, b) => gap(a) - gap(b)).slice(0, 4);
  if (!list.length) return;
  const grid = document.getElementById("similar-grid");
  grid.innerHTML = list.map((v, i) => card(v, i)).join("");
  document.getElementById("similar").hidden = false;
  fillBars(grid);
}

Promise.all([api(`/models/${slug}`), Brands.ready]).then(([m]) => {
  document.title = `${m.brand} ${m.model} · Volt`;
  document.getElementById("model-eyebrow").innerHTML = `${brandMark(m.brand_slug, m.brand, "md")}${m.brand} · ${m.category ?? "Elétrico"}`;
  document.getElementById("model-name").textContent = m.model;
  document.getElementById("crumbs").insertAdjacentHTML("beforeend",
    `<a href="${page("/")}?marca=${m.brand_slug}&estado=todos#explorar">${m.brand}</a><span aria-current="page">${m.model}</span>`);

  // Resumo do topo: considera os 0 km; se o modelo só existe usado, considera os usados.
  const zero = m.versions.filter((v) => v.is_zero_km);
  const pool = zero.length ? zero : m.versions;
  const lowest = pool.reduce((a, b) => (Number(b.price_brl) < Number(a.price_brl) ? b : a));
  const ranges = pool.map((v) => v.range_inmetro_km).filter(Boolean);
  const perKm = pool.map((v) => Number(v.price_per_km)).filter(Boolean);
  const kpis = [
    [zero.length ? "0 km a partir de" : "Usado a partir de", fmt.brl(lowest.price_brl)],
    ["Autonomia Inmetro", ranges.length ? `até ${fmt.km(Math.max(...ranges))}` : "sem dado"],
    ["Custo por km", perKm.length ? `desde ${fmt.brl(Math.min(...perKm))}` : "sem dado"],
  ];
  document.getElementById("kpis").innerHTML = kpis.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  document.getElementById("model-ctas").innerHTML =
    `${compareButton(lowest)}<a class="btn-ghost" href="#versoes">Ver ${m.versions.length === 1 ? "a versão" : `as ${m.versions.length} versões`} ↓</a>`;
  similar(m, lowest);
  if (m.image_url) {
    const img = document.getElementById("model-img");
    const pre = new Image();
    pre.onload = () => { img.style.backgroundImage = `url("${m.image_url}")`; img.classList.add("is-loaded"); };
    pre.src = m.image_url;
    const credit = document.getElementById("model-credit");
    credit.textContent = `Foto: ${m.image_credit ?? "Wikimedia Commons"}`;
    if (m.image_source_url) {   // a licença Creative Commons pede o link para a origem
      const a = document.createElement("a");
      a.href = m.image_source_url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "ver original ↗";
      credit.append(" · ", a);
    }
  }
  const tbody = document.querySelector("#versions tbody");
  tbody.innerHTML = m.versions.map((v) => `
    <tr data-id="${v.version_id}">
      <td><button type="button" class="pick" aria-pressed="false">${v.version}</button></td>
      <td data-th="Ano">${fmt.year(v)}</td>
      <td data-th="Preço FIPE">${fmt.brl(v.price_brl)}</td>
      <td data-th="Autonomia">${fmt.km(v.range_inmetro_km)}</td>
      <td data-th="Bateria">${fmt.kwh(v.battery_kwh)}</td>
      <td data-th="R$ / km">${v.price_per_km ? fmt.brl(v.price_per_km) : "—"}</td>
      <td>${compareButton(v)}</td>
    </tr>`).join("");
  tbody.addEventListener("click", (e) => {
    if (e.target.closest(".toggle-compare")) return;
    const tr = e.target.closest("tr"); if (!tr) return;
    select(tr.dataset.id, tr);
    document.getElementById("hist-card").scrollIntoView({ block: "nearest" });   // mostra o gráfico que mudou
  });
  const first = tbody.querySelector("tr");
  select(first.dataset.id, first);
}).catch(() => {
  document.getElementById("model-name").textContent = "Modelo não encontrado";
  document.getElementById("model-ctas").innerHTML = `<a class="btn" href="${page("/#explorar")}">Ver todos os carros</a>`;
  document.getElementById("versoes").hidden = true;
});
