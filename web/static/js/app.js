/* Volt · utilidades compartilhadas por todas as páginas */

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

const fmt = {
  brl: (v) => (v == null ? "—" : brl.format(Number(v))),
  brlShort: (v) => {
    if (v == null) return "—";
    const n = Number(v);
    return n >= 1e6 ? `R$ ${(n / 1e6).toFixed(1).replace(".", ",")} mi` : `R$ ${Math.round(n / 1000)} mil`;
  },
  km: (v) => (v == null ? "—" : `${num.format(v)} km`),
  kwh: (v) => (v == null ? "—" : `${String(Number(v)).replace(".", ",")} kWh`),
  month: (iso) => monthFmt.format(new Date(iso)),
  year: (v) => (v.is_zero_km ? "0 km" : v.model_year),
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* SITE vem do base.html. No GitHub Pages (static = true) não há servidor:
   os dados estão em arquivos JSON gerados por scripts/build_static_site.py. */
const SITE = window.SITE || { base: "", static: false };
const page = (path) => `${SITE.base}${path}${SITE.static && path !== "/" && !path.includes("#") ? "/" : ""}`;

async function getJSON(url, label) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} em ${label}`);
  return res.json();
}

async function api(path, params = {}) {
  if (SITE.static) return staticApi(path, params);
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null));
  return getJSON(`/api${path}${qs.toString() ? `?${qs}` : ""}`, path);
}

/* ---------- Versão estática da API (mesmos filtros e ordenações do api/main.py) ---------- */
let allVehicles;
const nullsLast = (a, b) => (a == null) - (b == null);
const ORDERS = {
  price_asc: (a, b) => a.price_brl - b.price_brl,
  price_desc: (a, b) => b.price_brl - a.price_brl,
  range_desc: (a, b) => nullsLast(a.range_inmetro_km, b.range_inmetro_km)
    || (b.range_inmetro_km ?? 0) - (a.range_inmetro_km ?? 0) || a.price_brl - b.price_brl,
  price_per_km: (a, b) => nullsLast(a.price_per_km, b.price_per_km) || (a.price_per_km ?? 0) - (b.price_per_km ?? 0),
  name: (a, b) => a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model)
    || a.version.localeCompare(b.version) || (a.model_year ?? 0) - (b.model_year ?? 0),
};

async function staticApi(path, p) {
  const file = (name) => getJSON(`${SITE.base}/api/${name}.json`, path);
  if (path !== "/vehicles") return file(path.slice(1));   // /vehicles/123 -> api/vehicles/123.json

  allVehicles ??= file("vehicles").then((rows) => rows.map((r) => ({
    ...r, price_brl: Number(r.price_brl), price_per_km: r.price_per_km == null ? null : Number(r.price_per_km),
  })));
  const has = (v) => v !== "" && v != null;
  const words = (p.q || "").toLowerCase().split(/\s+/).filter(Boolean);
  const zero = has(p.zero_km) ? String(p.zero_km) === "true" : null;
  return (await allVehicles)
    .filter((v) => (!p.brand || v.brand_slug === p.brand)
      && (!p.category || v.category_slug === p.category)
      && (!has(p.min_price) || v.price_brl >= Number(p.min_price))
      && (!has(p.max_price) || v.price_brl <= Number(p.max_price))
      && (!has(p.min_range) || (v.range_inmetro_km ?? -1) >= Number(p.min_range))
      && (zero == null || v.is_zero_km === zero)
      && words.every((w) => `${v.brand} ${v.model} ${v.version} ${v.model_slug}`.toLowerCase().includes(w)))
    .sort(ORDERS[p.order || "price_asc"])
    .slice(0, Number(p.limit) || 100);
}

/* Cores fixas por marca, usadas nos gráficos */
const BRAND_COLORS = { byd: "#39d6ff", volvo: "#d4ff3a", gwm: "#a78bfa" };
const EXTRA_COLORS = ["#ff8a5b", "#ff5fa2", "#5be3a1", "#ffd24a", "#7aa2ff", "#c792ea", "#4dd0e1", "#f78c6c", "#9ccc65", "#e57373"];
const brandColor = (slug) => {
  if (BRAND_COLORS[slug]) return BRAND_COLORS[slug];
  let h = 0; for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return EXTRA_COLORS[h % EXTRA_COLORS.length];
};

/* ---------- Logos das marcas ---------- */
const Brands = { map: {} };
Brands.ready = api("/brands").then((list) => list.forEach((b) => (Brands.map[b.slug] = b))).catch(() => {});

function initials(name) {
  if (name.length <= 4) return name.toUpperCase();          // BYD, GWM, MG, Kia
  const words = name.split(/[\s-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

/* Logo da marca; se não houver SVG, um selo com as iniciais na cor da marca. */
function brandMark(slug, name, size = "sm") {
  const logo = Brands.map[slug]?.logo_url;
  return logo
    ? `<span class="brand-mark brand-mark-${size}" title="${name}"><img src="${logo}" alt="${name}" loading="lazy"></span>`
    : `<span class="brand-mark brand-mark-${size} is-mono" style="--c:${brandColor(slug)}" title="${name}">${initials(name)}</span>`;
}

/* ---------- Bandeja de comparação (salva no navegador) ---------- */
const Compare = {
  key: "volt-compare",
  max: 3,
  list() { try { return JSON.parse(localStorage.getItem(this.key)) || []; } catch { return []; } },
  save(items) { localStorage.setItem(this.key, JSON.stringify(items)); this.render(); },
  has(id) { return this.list().some((i) => i.id === id); },
  toggle(item) {
    const before = this.list();
    let items = [...before];
    if (this.has(item.id)) items = items.filter((i) => i.id !== item.id);
    else {
      const out = items.length >= this.max ? items.shift() : null; // tira o mais antigo
      items.push(item);
      if (out) toast(`O comparador aceita ${this.max} carros. Saiu: ${out.label}.`, { label: "Desfazer", run: () => this.save(before) });
    }
    this.save(items);
    const badge = document.querySelector("[data-compare-count]");
    badge.classList.remove("bump"); void badge.offsetWidth; badge.classList.add("bump");
    setTimeout(() => badge.classList.remove("bump"), 300);
    return this.has(item.id);
  },
  render() {
    const items = this.list();
    const badge = document.querySelector("[data-compare-count]");
    badge.querySelector("b").textContent = items.length;
    badge.classList.toggle("has-items", items.length > 0);
    const tray = document.getElementById("tray");
    const onComparePage = document.body.classList.contains("page-compare");
    tray.classList.toggle("is-open", items.length > 0 && !onComparePage);
    document.getElementById("tray-items").innerHTML = items
      .map((i) => `<span class="tray-item">${i.label}<button data-remove="${i.id}" type="button" aria-label="Remover ${i.label}">×</button></span>`)
      .join("");
    document.getElementById("tray-count").textContent = `(${items.length})`;
    document.querySelectorAll(".toggle-compare").forEach((b) => {
      const on = this.has(Number(b.dataset.id));
      b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on);
    });
    document.dispatchEvent(new CustomEvent("compare:change", { detail: items }));
  },
};

document.addEventListener("click", (e) => {
  const rm = e.target.closest("[data-remove]");
  if (rm) Compare.save(Compare.list().filter((i) => i.id !== Number(rm.dataset.remove)));
  if (e.target.closest("#tray-clear")) Compare.save([]);
  const t = e.target.closest(".toggle-compare");
  if (t) Compare.toggle({ id: Number(t.dataset.id), label: t.dataset.label });
});

const carLabel = (v) => `${v.model} ${v.version}${v.is_zero_km ? "" : ` ${v.model_year}`}`;
const checkSvg = '<svg viewBox="0 0 12 10"><path d="M1 5l3.5 3.5L11 1"/></svg>';
function compareButton(v) {
  const on = Compare.has(v.version_id);
  return `<button class="toggle-compare ${on ? "is-on" : ""}" type="button" aria-pressed="${on}"
            data-id="${v.version_id}" data-label="${carLabel(v)}"><span class="box">${checkSvg}</span>Comparar</button>`;
}

/* ---------- Revelar ao rolar ---------- */
const revealer = new IntersectionObserver((entries) => {
  entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); revealer.unobserve(en.target); } });
}, { threshold: 0.12 });
const observeReveals = () => document.querySelectorAll(".reveal:not(.is-in)").forEach((el) => revealer.observe(el));

/* ---------- Números que sobem (count-up) ---------- */
function countUp(el, to, format = (n) => num.format(n), ms = 1400) {
  if (reducedMotion) { el.textContent = format(to); return; }
  const start = performance.now();
  const step = (t) => {
    const p = Math.min((t - start) / ms, 1);
    const eased = 1 - Math.pow(1 - p, 4);
    el.textContent = format(Math.round(to * eased));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Nav muda ao rolar ---------- */
const nav = document.getElementById("nav");
const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 30);
window.addEventListener("scroll", onScroll, { passive: true });

/* ---------- Tema padrão dos gráficos ---------- */
if (window.Chart) {
  Chart.defaults.color = "#8d94a1";
  Chart.defaults.font.family = "Satoshi, system-ui, sans-serif";
  Chart.defaults.borderColor = "rgba(255,255,255,.06)";
  Chart.defaults.plugins.tooltip.backgroundColor = "#181c25";
  Chart.defaults.plugins.tooltip.borderColor = "rgba(255,255,255,.16)";
  Chart.defaults.plugins.tooltip.borderWidth = 1;
  Chart.defaults.plugins.tooltip.padding = 12;
  Chart.defaults.plugins.tooltip.cornerRadius = 10;
}

// Foto de fora (Wikimedia) que não abriu: mostra o nome do carro no lugar da imagem quebrada.
// O evento "error" não sobe pela página, por isso o "true" (fase de captura).
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.model) return;
  const span = document.createElement("span");
  span.className = img.dataset.fallback;
  span.textContent = img.dataset.model;
  img.replaceWith(span);
}, true);

function carImage(v, cls = "") {
  return v.image_url
    ? `<img class="${cls}" src="${v.image_url}" alt="${v.brand} ${v.model}" loading="lazy" data-model="${v.model}" data-fallback="placeholder">`
    : `<span class="placeholder">${v.model}</span>`;
}

/* ---------- Card de carro (vitrine e "parecidos" da página de modelo) ---------- */
function card(v, i = 0, maxRange = 600) {
  const pct = v.range_inmetro_km ? Math.min(100, (v.range_inmetro_km / maxRange) * 100) : 0;
  return `
  <article class="card" style="animation-delay:${Math.min(i % 12, 12) * 40}ms">
    <a href="${page(`/modelo/${v.model_slug}`)}" class="card-media" tabindex="-1">
      ${carImage(v)}
      <span class="badge ${v.is_zero_km ? "badge-new" : ""}">${fmt.year(v)}</span>
    </a>
    <div class="card-body">
      <div class="card-brand">${brandMark(v.brand_slug, v.brand)}${v.brand} · ${v.category ?? "—"}</div>
      <h3 class="card-title"><a href="${page(`/modelo/${v.model_slug}`)}">${v.model}</a></h3>
      <div class="card-version">${v.version}</div>
      <div class="card-price">${fmt.brl(v.price_brl)}</div>
      <div class="range-bar"><i data-w="${pct}"></i></div>
      <div class="card-meta">
        <span>Autonomia <b>${fmt.km(v.range_inmetro_km)}</b></span>
        <span>${v.price_per_km ? `<b>${fmt.brl(v.price_per_km)}</b>/km` : "sem dado do Inmetro"}</span>
      </div>
      <div class="card-actions">
        ${compareButton(v)}
        <a class="card-link" href="${page(`/modelo/${v.model_slug}`)}" aria-label="Ver ${v.brand} ${v.model}">Ver modelo →</a>
      </div>
    </div>
  </article>`;
}
const fillBars = (root) => requestAnimationFrame(() =>
  root.querySelectorAll(".range-bar i").forEach((b) => (b.style.width = `${b.dataset.w}%`)));

/* Fronteira eficiente de preço × autonomia: os carros em que nenhum outro é mais
   barato E vai mais longe. Andamos do maior alcance para o menor e guardamos
   cada novo "menor preço" que aparece. */
function efficientFrontier(rows) {
  const sorted = rows.filter((r) => r.range_inmetro_km)
    .sort((a, b) => b.range_inmetro_km - a.range_inmetro_km || a.price_brl - b.price_brl);
  let cheapest = Infinity;
  return sorted.filter((r) => Number(r.price_brl) < cheapest && (cheapest = Number(r.price_brl))).reverse();
}

/* ---------- Aviso rápido no rodapé da tela ---------- */
let toastTimer;
function toast(text, action) {
  const el = document.getElementById("toast");
  el.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = action.label;
    b.onclick = () => { action.run(); el.classList.remove("is-open"); };
    el.append(b);
  }
  el.classList.add("is-open");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("is-open"), 6000);
}

/* ---------- Campo com lista de resultados (setas, Enter e mouse) ----------
   find(texto) devolve [{ html, pick }]; pick roda quando a opção é escolhida. */
function searchList(input, list, find) {
  let options = [], active = -1, timer, turn = 0;
  const mark = (i) => {
    active = options.length ? (i + options.length) % options.length : -1;
    [...list.children].forEach((li, n) => li.setAttribute("aria-selected", n === active));
    const li = list.children[active];
    if (li && options.length) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  };
  const show = (found) => {
    options = found || [];
    list.innerHTML = found == null ? "" : options.length
      ? options.map((o, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}">${o.html}</li>`).join("")
      : '<li class="muted" aria-disabled="true">Nada encontrado. Tente só a marca ou parte do nome.</li>';
    input.setAttribute("aria-expanded", options.length > 0);
    mark(found?.length ? 0 : -1);
  };
  const run = async () => {
    const mine = ++turn;                                  // ignora respostas que chegam atrasadas
    const found = await Promise.resolve(find(input.value.trim())).catch(() => []);
    if (mine === turn) show(found);
  };
  const close = () => { turn++; clearTimeout(timer); show(null); };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 160); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark(active + (e.key === "ArrowDown" ? 1 : -1)); }
    else if (e.key === "Enter" && options[active]) { e.preventDefault(); options[active].pick(); }
    else if (e.key === "Escape" && input.value && !input.closest("dialog")) { input.value = ""; close(); }
  });
  list.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) options[li.dataset.i].pick(); });
  return { run, close };
}

/* ---------- Busca global (botão do menu, tecla "/" ou Ctrl+K) ---------- */
const finder = document.getElementById("finder");
const finderInput = document.getElementById("finder-q");
const go = (url) => { finder.close(); goTo(url); };
const PLACES = [
  ["Autonomia na estrada", "/#estrada"], ["Explorar carros", "/#explorar"],
  ["Marcas frente a frente", "/#marcas"], ["Comparador", "/comparar"],
];
const finderList = searchList(finderInput, document.getElementById("finder-list"), async (q) => {
  const places = PLACES.map(([name, path]) => ({
    html: `<span>${name}</span><small>ir para</small>`, pick: () => go(page(path)), name,
  }));
  if (q.length < 2) return places;
  const [rows] = await Promise.all([api("/vehicles", { q, limit: 1000 }), Brands.ready]);
  const models = {};   // uma linha por modelo, com o preço 0 km mais baixo (ou o usado, se não houver)
  for (const v of rows) {
    const m = models[v.model_slug];
    if (!m || (v.is_zero_km && !m.is_zero_km)) models[v.model_slug] = v;
  }
  return [
    ...Object.values(models).slice(0, 8).map((v) => ({
      html: `<span>${brandMark(v.brand_slug, v.brand, "md")}${v.brand} <b>${v.model}</b></span>
             <small>${v.is_zero_km ? "0 km" : "usado"} desde ${fmt.brlShort(v.price_brl)}</small>`,
      pick: () => go(page(`/modelo/${v.model_slug}`)),
    })),
    ...places.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())),
  ];
});
function openFinder() {
  if (finder.open) return;
  finderInput.value = ""; finder.showModal(); finderList.run();
}
document.querySelectorAll("[data-finder]").forEach((b) => b.addEventListener("click", openFinder));
finder.addEventListener("click", (e) => { if (e.target === finder) finder.close(); });   // clique fora
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, select, textarea");
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); openFinder(); }
});

/* Links para uma seção desta mesma página só rolam: não recarregam nem perdem os filtros. */
function goTo(url) {
  const to = new URL(url, location.href);
  const target = to.hash && to.pathname === location.pathname && document.getElementById(to.hash.slice(1));
  if (!target) { location.href = to; return; }
  history.replaceState(history.state, "", `${location.pathname}${location.search}${to.hash}`);
  target.scrollIntoView();
  target.focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href*='#']");
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.pathname !== location.pathname) return;
  if (document.getElementById(a.hash.slice(1))) { e.preventDefault(); goTo(a.href); }
});

/* ---------- Seção atual marcada no menu ---------- */
const spy = new IntersectionObserver((entries) => entries.forEach((en) => {
  const link = document.querySelector(`.nav-links a[href$="#${en.target.id}"]`);
  if (en.isIntersecting) link?.setAttribute("aria-current", "true"); else link?.removeAttribute("aria-current");
}), { rootMargin: "-45% 0px -54% 0px" });   // uma faixa fina no meio da tela
document.querySelectorAll("main > section[id]").forEach((s) => spy.observe(s));

document.addEventListener("DOMContentLoaded", () => {
  onScroll();
  Compare.render();
  observeReveals();
  api("/overview").then((o) => {
    const el = document.getElementById("ref-month");
    if (el) el.textContent = `Dados FIPE de ${fmt.month(o.reference_month)}`;
  }).catch(() => {});
});
