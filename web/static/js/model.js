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
                   fill: true, tension: 0.35, borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: "#07080b", pointBorderWidth: 2 }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt.brl(c.raw) } } },
      scales: { y: { ticks: { callback: (x) => fmt.brl(x) } } },
    },
  });
}

async function select(versionId, row) {
  document.querySelectorAll("#versions tbody tr").forEach((r) => r.classList.toggle("is-selected", r === row));
  drawHistory(await api(`/vehicles/${versionId}`));
}

Promise.all([api(`/models/${slug}`), Brands.ready]).then(([m]) => {
  document.title = `${m.brand} ${m.model} · Volt`;
  document.getElementById("model-eyebrow").innerHTML = `${brandMark(m.brand_slug, m.brand, "md")}${m.brand} · ${m.category ?? "Elétrico"}`;
  document.getElementById("model-name").textContent = m.model;
  if (m.image_url) {
    const img = document.getElementById("model-img");
    const pre = new Image();
    pre.onload = () => { img.style.backgroundImage = `url("${m.image_url}")`; img.classList.add("is-loaded"); };
    pre.src = m.image_url;
    document.getElementById("model-credit").textContent = `Foto: ${m.image_credit ?? "Wikimedia Commons"}`;
  }
  const tbody = document.querySelector("#versions tbody");
  tbody.innerHTML = m.versions.map((v) => `
    <tr data-id="${v.version_id}">
      <td><b>${v.version}</b></td>
      <td>${fmt.year(v)}</td>
      <td>${fmt.brl(v.price_brl)}</td>
      <td>${fmt.km(v.range_inmetro_km)}</td>
      <td>${fmt.kwh(v.battery_kwh)}</td>
      <td>${v.price_per_km ? fmt.brl(v.price_per_km) : "—"}</td>
      <td>${compareButton(v)}</td>
    </tr>`).join("");
  tbody.addEventListener("click", (e) => {
    if (e.target.closest(".toggle-compare")) return;
    const tr = e.target.closest("tr"); if (tr) select(tr.dataset.id, tr);
  });
  const first = tbody.querySelector("tr");
  select(first.dataset.id, first);
}).catch(() => {
  document.getElementById("model-name").textContent = "Modelo não encontrado";
});
