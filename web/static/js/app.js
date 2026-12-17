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
  const q = (p.q || "").toLowerCase();
  const zero = has(p.zero_km) ? String(p.zero_km) === "true" : null;
  return (await allVehicles)
    .filter((v) => (!p.brand || v.brand_slug === p.brand)
      && (!p.category || v.category_slug === p.category)
      && (!has(p.min_price) || v.price_brl >= Number(p.min_price))
      && (!has(p.max_price) || v.price_brl <= Number(p.max_price))
      && (!has(p.min_range) || (v.range_inmetro_km ?? -1) >= Number(p.min_range))
      && (zero == null || v.is_zero_km === zero)
      && (!q || [v.model, v.version, v.brand].some((s) => s.toLowerCase().includes(q))))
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
    let items = this.list();
    if (this.has(item.id)) items = items.filter((i) => i.id !== item.id);
    else {
      if (items.length >= this.max) items.shift(); // tira o mais antigo
      items.push(item);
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
      .map((i) => `<span class="tray-item">${i.label}<button data-remove="${i.id}" aria-label="Remover">×</button></span>`)
      .join("");
    document.querySelectorAll(".toggle-compare").forEach((b) => b.classList.toggle("is-on", this.has(Number(b.dataset.id))));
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

const checkSvg = '<svg viewBox="0 0 12 10"><path d="M1 5l3.5 3.5L11 1"/></svg>';
function compareButton(v) {
  const label = `${v.model} ${v.version}${v.is_zero_km ? "" : ` ${v.model_year}`}`;
  return `<button class="toggle-compare ${Compare.has(v.version_id) ? "is-on" : ""}" type="button"
            data-id="${v.version_id}" data-label="${label}"><span class="box">${checkSvg}</span>Comparar</button>`;
}

/* ---------- Revelar ao rolar ---------- */
const revealer = new IntersectionObserver((entries) => {
  entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); revealer.unobserve(en.target); } });
}, { threshold: 0.12 });
const observeReveals = () => document.querySelectorAll(".reveal:not(.is-in)").forEach((el) => revealer.observe(el));

/* ---------- Números que sobem (count-up) ---------- */
function countUp(el, to, format = (n) => num.format(n), ms = 1400) {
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

function carImage(v, cls = "") {
  return v.image_url
    ? `<img class="${cls}" src="${v.image_url}" alt="${v.brand} ${v.model}" loading="lazy">`
    : `<span class="placeholder">${v.model}</span>`;
}

document.addEventListener("DOMContentLoaded", () => {
  onScroll();
  Compare.render();
  observeReveals();
  api("/overview").then((o) => {
    const el = document.getElementById("ref-month");
    if (el) el.textContent = `Dados FIPE de ${fmt.month(o.reference_month)}`;
  }).catch(() => {});
});
