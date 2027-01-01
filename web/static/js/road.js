/* A estrada: a rolagem da página vira quilômetros rodados.
   A seção é alta (560svh) e o conteúdo fica preso na tela (position: sticky). Quanto
   da seção já passou (0 a 1) vira um km (0 a 600), e o "mundo" desliza para o lado.
   Não mexe na rolagem do navegador: só lê a posição e desenha. */
(function road() {
  const section = document.getElementById("estrada");
  const el = (id) => document.getElementById(id);
  const world = el("road-world"), hills = el("road-hills"), kmText = el("road-km"), best = el("road-best");

  const KM_MAX = 600;
  /* [fração da rolagem, km]. Os primeiros 150 km não têm nenhum carro parado, então
     passam rápido; depois a velocidade cai para dar tempo de ver cada um. */
  const CURVE = [[0, 0], [0.02, 0], [0.12, 150], [0.95, KM_MAX], [1, KM_MAX]];
  const MIN_GAP_KM = 28;                 // distância mínima entre dois outdoors, para não encostarem
  const CITIES = [["Campinas", 95], ["Ribeirão Preto", 320], ["Curitiba", 405], ["Rio de Janeiro", 430], ["Belo Horizonte", 585]];

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  let pxPerKm, anchor, km = 0, drawn = -1, running = false, frontier = [], stops = [], bestIndex = -2;

  function measure() {
    const small = innerWidth < 720;
    pxPerKm = small ? 9 : 12.5;
    anchor = innerWidth * (small ? 0.42 : 0.36);      // onde o carro fica na tela
    section.style.setProperty("--px-km", `${pxPerKm}px`);
    section.style.setProperty("--anchor", `${anchor}px`);
    drawn = -1;
  }
  // Interpolação linear na curva: from/to dizem qual coluna entra e qual sai (0 = rolagem, 1 = km).
  function onCurve(x, from, to) {
    const i = Math.max(1, CURVE.findIndex((pt) => pt[from] >= x));
    const a = CURVE[i - 1], b = CURVE[i];
    return a[to] + clamp((x - a[from]) / (b[from] - a[from] || 1)) * (b[to] - a[to]);
  }
  function targetKm() {
    const r = section.getBoundingClientRect();
    return onCurve(clamp(-r.top / Math.max(1, r.height - innerHeight)), 0, 1);
  }

  function draw() {
    world.style.transform = `translate3d(${anchor - km * pxPerKm}px, 0, 0)`;
    hills.style.transform = `translate3d(${-km * pxPerKm * 0.12}px, 0, 0)`;
    kmText.textContent = Math.round(km);
    for (const s of stops) {
      s.bar.style.transform = `scaleX(${clamp(1 - km / s.range)})`;
      s.node.classList.toggle("is-out", km > s.range);
    }
    // O texto só muda quando troca o carro mais barato que ainda chega neste km.
    const i = frontier.findIndex((v) => v.range_inmetro_km >= Math.round(km));
    if (i !== bestIndex && frontier.length) {
      bestIndex = i;
      const v = frontier[i];
      best.innerHTML = v
        ? `Mais barato que chega aqui<br><a href="${page(`/modelo/${v.model_slug}`)}"><b>${v.brand} ${v.model}</b> ${fmt.brl(v.price_brl)}</a>`
        : "Daqui em diante,<br><b>nenhum 0 km medido pelo Inmetro chega.</b>";
    }
  }
  function loop() {
    const to = targetKm();
    km = reducedMotion || Math.abs(to - km) < 0.05 ? to : km + (to - km) * 0.14;   // freia suave
    if (km !== drawn) { drawn = km; draw(); }
    if (running) requestAnimationFrame(loop);
  }

  measure();
  addEventListener("resize", measure);
  new IntersectionObserver(([en]) => {
    const was = running; running = en.isIntersecting;
    if (running && !was) requestAnimationFrame(loop);
  }, { rootMargin: "20% 0px" }).observe(section);

  /* Marcos de 50 em 50 km e placas das cidades */
  const marks = [];
  for (let k = 50; k <= KM_MAX; k += 50) marks.push(`<span class="road-tick" style="--km:${k}">${k}</span>`);
  CITIES.forEach(([name, k]) => marks.push(`<span class="road-sign" style="--km:${k}">${name} <b>~${k}</b></span>`));
  el("road-marks").innerHTML = `<span class="road-sign" style="--km:0">São Paulo <b>0</b></span>` + marks.join("");

  /* Outdoors: os carros da fronteira eficiente, do maior alcance para o menor, com espaço entre eles */
  Promise.all([api("/vehicles", { zero_km: true, limit: 1000 }), Brands.ready]).then(([rows]) => {
    frontier = efficientFrontier(rows);
    let last = Infinity;
    const picked = [...frontier].reverse()
      .filter((v) => last - v.range_inmetro_km >= MIN_GAP_KM && (last = v.range_inmetro_km)).reverse();
    el("road-stops").innerHTML = picked.map((v) => `
      <li class="road-stop" style="--km:${v.range_inmetro_km}">
        <a href="${page(`/modelo/${v.model_slug}`)}">
          <span class="road-photo">${v.image_url ? `<img src="${v.image_url}" alt="" loading="lazy" data-model="${v.model}" data-fallback="road-noimg">` : `<span class="road-noimg">${v.model}</span>`}</span>
          <span class="road-name">${brandMark(v.brand_slug, v.brand)}${v.brand} ${v.model}</span>
          <span class="road-facts"><b>${fmt.brl(v.price_brl)}</b><span>${v.range_inmetro_km} km</span></span>
          <span class="road-battery"><i></i></span>
        </a>
      </li>`).join("");
    stops = [...section.querySelectorAll(".road-stop")].map((node, i) => ({
      node, bar: node.querySelector(".road-battery i"), range: picked[i].range_inmetro_km,
    }));
    drawn = -1;
  }).catch(() => { section.hidden = true; });

  /* Teclado: ao focar um outdoor fora da tela, dirige até ele. */
  section.addEventListener("focusin", (e) => {
    const stop = stops.find((s) => s.node.contains(e.target));
    if (!stop || !e.target.matches(":focus-visible")) return;
    const top = section.offsetTop + onCurve(stop.range, 1, 0) * (section.offsetHeight - innerHeight);
    scrollTo({ top, behavior: "instant" });
  });
})();
