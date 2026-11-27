import { loadCatalog, type Catalog } from "./data";
import type { Herb, HerbSummary } from "./mygo";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const ESC: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c] ?? c);
const fold = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s·、,，/()（）-]/g, "");

interface Filters {
  q: string;
  category: string;
  nature: string;
  flavor: string;
  meridian: string;
  favoritesOnly: boolean;
}

const NATURES = [
  { label: "全部", value: "" },
  { label: "寒凉", value: "寒凉" },
  { label: "平性", value: "平" },
  { label: "温热", value: "温热" },
];
const FLAVORS = ["甘", "苦", "辛", "酸", "咸", "淡", "涩"];
const MERIDIANS = ["肺", "心", "肝", "脾", "肾", "胃", "胆", "大肠", "小肠", "膀胱", "三焦", "心包"];

const FAV_KEY = "bencao:favorites";
function readFavorites(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
    return new Set<string>(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set<string>();
  }
}

const state: {
  catalog: Catalog | null;
  full: Map<string, Herb>;
  filters: Filters;
  sort: string;
  favorites: Set<string>;
  selected: string | null;
} = {
  catalog: null,
  full: new Map(),
  filters: { q: "", category: "", nature: "", flavor: "", meridian: "", favoritesOnly: false },
  sort: "default",
  favorites: readFavorites(),
  selected: null,
};

const grid = $("#grid");
const detail = $("#detail");
const backdrop = $("#detail-backdrop");
const search = $("#search") as HTMLInputElement;

function natureClass(h: HerbSummary): string {
  if (h.natureGroup === "寒凉") return "cool";
  if (h.natureGroup === "温热") return "warm";
  return "neutral";
}

function renderCategories(): void {
  const c = state.catalog;
  if (!c) return;
  $("#cat-total").textContent = `${c.categories.length} 类`;
  const all = `<button class="cat-item ${state.filters.category === "" ? "active" : ""}" data-cat="">
      <span>全部药材</span><em>${c.stats.total}</em></button>`;
  $("#category-list").innerHTML =
    all +
    c.categories
      .map(
        (x) => `<button class="cat-item ${state.filters.category === x.name ? "active" : ""}" data-cat="${esc(x.name)}">
          <span>${esc(x.name)}</span><em>${x.count}</em></button>`,
      )
      .join("");
}

function renderChips(el: HTMLElement, group: string, values: { label: string; value: string }[]): void {
  const current = state.filters[group as keyof Filters];
  el.innerHTML = values
    .map(
      (v) => `<button class="chip ${current === v.value ? "active" : ""}" data-group="${group}" data-value="${esc(v.value)}">${esc(v.label)}</button>`,
    )
    .join("");
}

function renderFilters(): void {
  renderCategories();
  renderChips($("#nature-list"), "nature", NATURES);
  renderChips($("#flavor-list"), "flavor", [
    { label: "全部", value: "" },
    ...FLAVORS.map((f) => ({ label: f, value: f })),
  ]);
  renderChips($("#meridian-list"), "meridian", [
    { label: "全部", value: "" },
    ...MERIDIANS.map((m) => ({ label: m, value: m })),
  ]);
  $("#fav-count").textContent = String(state.favorites.size);
  $("#fav-toggle").classList.toggle("active", state.filters.favoritesOnly);
  $("#fav-toggle").setAttribute("aria-pressed", String(state.filters.favoritesOnly));
}

function renderActiveFilters(): void {
  const f = state.filters;
  const items: { group: keyof Filters; label: string }[] = [];
  if (f.q) items.push({ group: "q", label: `「${f.q}」` });
  if (f.category) items.push({ group: "category", label: f.category });
  if (f.nature) items.push({ group: "nature", label: f.nature });
  if (f.flavor) items.push({ group: "flavor", label: `${f.flavor}味` });
  if (f.meridian) items.push({ group: "meridian", label: `归${f.meridian}经` });
  if (f.favoritesOnly) items.push({ group: "favoritesOnly", label: "我的收藏" });
  $("#active-filters").innerHTML = items
    .map((x) => `<button class="filter-pill" data-clear="${x.group}">${esc(x.label)} <span>×</span></button>`)
    .join("");
}

function matches(h: HerbSummary): boolean {
  const f = state.filters;
  if (f.favoritesOnly && !state.favorites.has(h.key)) return false;
  if (f.category && h.category !== f.category) return false;
  if (f.nature && h.natureGroup !== f.nature) return false;
  if (f.flavor && !h.flavors.some((x) => x === f.flavor || x.endsWith(f.flavor))) return false;
  if (f.meridian && !h.meridians.includes(f.meridian)) return false;
  const terms = f.q.split(/\s+/).map(fold).filter(Boolean);
  if (terms.length === 0) return true;
  const full = state.full.get(h.key);
  const hay = fold(
    [
      h.name, h.pinyin, h.category, h.nature, h.description,
      ...h.flavors, ...h.meridians, ...h.actions,
      full?.english ?? "", full?.latin ?? "", full?.dosage ?? "",
      ...(full?.indications ?? []), ...(full?.actions ?? []),
      ...(full?.constituents ?? []), full?.classic ?? "",
    ].join(" "),
  );
  return terms.every((t) => hay.includes(t));
}

function sortHerbs(items: HerbSummary[]): HerbSummary[] {
  const out = [...items];
  if (state.sort === "name") {
    out.sort((a, b) => fold(a.pinyin).localeCompare(fold(b.pinyin)) || a.name.localeCompare(b.name, "zh"));
  } else if (state.sort === "nature") {
    const order: Record<string, number> = { 寒凉: 0, 平: 1, 温热: 2 };
    out.sort(
      (a, b) =>
        (order[a.natureGroup] ?? 3) - (order[b.natureGroup] ?? 3) ||
        fold(a.pinyin).localeCompare(fold(b.pinyin)),
    );
  }
  return out;
}

function cardHTML(h: HerbSummary): string {
  const fav = state.favorites.has(h.key);
  const actions = h.actions.map((a) => `<span>${esc(a)}</span>`).join("");
  const meridians = h.meridians.length ? `归 ${esc(h.meridians.join(" · "))} 经` : "归经未详";
  return `<article class="card" data-key="${esc(h.key)}" tabindex="0" role="button" aria-label="查看 ${esc(h.name)} 详情">
    <button class="card-fav ${fav ? "on" : ""}" data-fav="${esc(h.key)}" aria-label="${fav ? "取消收藏" : "收藏"} ${esc(h.name)}">${fav ? "★" : "☆"}</button>
    <div class="card-head">
      <h3>${esc(h.name)}</h3>
      <p>${esc(h.pinyin)}</p>
    </div>
    <div class="card-tags">
      <span class="badge-cat">${esc(h.category)}</span>
      <span class="badge-nature ${natureClass(h)}">${esc(h.nature)}</span>
      ${h.flavors.slice(0, 3).map((f) => `<span class="badge-flavor">${esc(f)}</span>`).join("")}
    </div>
    <div class="card-actions"><span class="mini-label">功效</span><div class="action-tags">${actions}</div></div>
    <div class="card-foot"><span class="meridian">${meridians}</span><span class="more">查看作用 →</span></div>
  </article>`;
}

function renderGrid(): void {
  const c = state.catalog;
  if (!c) return;
  const items = sortHerbs(c.list.filter(matches));
  grid.innerHTML = items.map(cardHTML).join("");
  $("#empty").hidden = items.length > 0;
  grid.hidden = items.length === 0;
  const f = state.filters;
  const title = f.category || (f.favoritesOnly ? "我的收藏" : f.q ? `搜索「${f.q}」` : "全部药材");
  $("#result-title").textContent = title;
  $("#result-count").textContent = `共 ${items.length} 味${items.length !== c.stats.total ? ` / 全库 ${c.stats.total} 味` : ""}`;
  renderActiveFilters();
}

function toggleFavorite(key: string): void {
  if (state.favorites.has(key)) state.favorites.delete(key);
  else state.favorites.add(key);
  localStorage.setItem(FAV_KEY, JSON.stringify([...state.favorites]));
  renderFilters();
  renderGrid();
  if (state.selected === key) void openDetail(key);
}

function relatedHerbs(key: string): HerbSummary[] {
  const c = state.catalog;
  if (!c) return [];
  const cur = state.full.get(key);
  if (!cur) return [];
  return c.list
    .filter((h) => h.key !== key)
    .map((h) => {
      let score = h.category === cur.category ? 2 : 0;
      for (const a of h.actions) if (cur.actions.includes(a)) score += 3;
      for (const m of h.meridians) if (cur.meridians.includes(m)) score += 1;
      return { h, score };
    })
    .filter((x) => x.score > 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.h);
}

function block(title: string, body: string, cls = ""): string {
  return body ? `<section class="detail-block ${cls}"><h4>${title}</h4>${body}</section>` : "";
}

function detailHTML(h: Herb): string {
  const fav = state.favorites.has(h.key);
  const tags = [
    `<span class="detail-tag cat">${esc(h.category)}</span>`,
    `<span class="detail-tag ${h.natureGroup === "寒凉" ? "cool" : h.natureGroup === "温热" ? "warm" : "neutral"}">${esc(h.nature)}性</span>`,
    ...h.flavors.map((f) => `<span class="detail-tag">${esc(f)}味</span>`),
  ].join("");
  const attributes = `<div class="attr-grid">
    <div><span>药性</span><strong>${esc(h.nature)}</strong></div>
    <div><span>五味</span><strong>${esc(h.flavors.join("、") || "未详")}</strong></div>
    <div><span>归经</span><strong>${esc(h.meridians.join("、") || "未详")}</strong></div>
    <div><span>常用量</span><strong>${esc(h.dosage || "见说明")}</strong></div>
  </div>`;
  const actionsBody = h.actions.length
    ? `<ol class="action-list">${h.actions.map((a) => `<li>${esc(a)}</li>`).join("")}</ol>`
    : "";
  const indicationsBody = h.indications.length
    ? `<ul class="dot-list">${h.indications.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`
    : "";
  const dosageBody = h.dosage || h.dosageNote
    ? `<p class="plain">${esc(h.dosage)}${h.dosageNote ? ` <span class="muted">· ${esc(h.dosageNote)}</span>` : ""}</p>`
    : "";
  const processingBody = h.processing.length
    ? `<div class="proc-list">${h.processing
        .map(
          (p) => `<div class="proc"><strong>${esc(p.name)}</strong><span>${esc(p.method)}</span><p>${esc(p.effect)}</p></div>`,
        )
        .join("")}</div>`
    : "";
  const pharmaBody = h.pharmacology || h.constituents.length
    ? `${h.pharmacology ? `<p class="plain">${esc(h.pharmacology)}</p>` : ""}${
        h.constituents.length
          ? `<div class="tag-cloud">${h.constituents.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`
          : ""
      }`
    : "";
  const warnings = [
    h.contraindications ? `<p><strong>配伍与使用禁忌</strong>　${esc(h.contraindications)}</p>` : "",
    h.safety ? `<p><strong>安全提示</strong>　${esc(h.safety)}</p>` : "",
    h.pregnancy ? `<p><strong>妊娠</strong>　${esc(h.pregnancy)}</p>` : "",
  ].filter(Boolean).join("");
  const classicBody = h.classic
    ? `<blockquote>${esc(h.classic)}${h.classicSource ? `<cite>— ${esc(h.classicSource)}</cite>` : ""}</blockquote>`
    : "";
  const related = relatedHerbs(h.key);
  const relatedBody = related.length
    ? `<div class="related-list">${related
        .map(
          (x) => `<button data-related="${esc(x.key)}"><strong>${esc(x.name)}</strong><span>${esc(x.category)}</span></button>`,
        )
        .join("")}</div>`
    : "";
  return `
    <div class="detail-head">
      <button class="detail-close" data-close aria-label="关闭详情">×</button>
      <div class="detail-eyebrow">MATERIA MEDICA · ${esc(h.category)}</div>
      <div class="detail-title-row">
        <h2>${esc(h.name)}</h2>
        <button class="detail-fav ${fav ? "on" : ""}" data-fav="${esc(h.key)}" aria-label="收藏">${fav ? "★" : "☆"}</button>
      </div>
      <p class="detail-pinyin">${esc(h.pinyin)} <span>·</span> ${esc(h.english)}</p>
      <p class="detail-latin">${esc(h.latin)}</p>
      <div class="detail-tags">${tags}</div>
    </div>
    <div class="detail-body">
      ${block("药材概述", h.description ? `<p class="plain">${esc(h.description)}</p>` : "")}
      ${block("四气五味 · 归经", attributes)}
      ${block(`功效作用 · ${h.actions.length} 项`, actionsBody, "highlight")}
      ${block("主治病症", indicationsBody)}
      ${block("用法用量", dosageBody)}
      ${block("炮制与药用", processingBody)}
      ${block("现代药理", pharmaBody)}
      ${block("禁忌与安全", warnings ? `<div class="warning">${warnings}</div>` : "", "warn-block")}
      ${block("典籍原文", classicBody, "classic-block")}
      ${block("同类 / 同功药材", relatedBody)}
      <p class="detail-note">内容仅供学习参考，不构成诊疗或用药建议；具体使用请咨询执业中医师。</p>
    </div>`;
}

async function openDetail(key: string): Promise<void> {
  const c = state.catalog;
  if (!c) return;
  state.selected = key;
  detail.hidden = false;
  backdrop.hidden = false;
  document.body.classList.add("detail-open");
  requestAnimationFrame(() => {
    detail.classList.add("open");
    backdrop.classList.add("open");
  });
  detail.innerHTML = `<div class="detail-loading">正在查阅药典…</div>`;
  const h = await c.detail(key);
  if (state.selected !== key || !h) return;
  detail.innerHTML = detailHTML(h);
  detail.scrollTop = 0;
}

function closeDetail(): void {
  state.selected = null;
  detail.classList.remove("open");
  backdrop.classList.remove("open");
  document.body.classList.remove("detail-open");
  window.setTimeout(() => {
    detail.hidden = true;
    backdrop.hidden = true;
  }, 220);
}

function resetFilters(): void {
  state.filters = { q: "", category: "", nature: "", flavor: "", meridian: "", favoritesOnly: false };
  search.value = "";
  renderFilters();
  renderGrid();
}

function bindEvents(): void {
  search.addEventListener("input", () => {
    state.filters.q = search.value.trim();
    renderGrid();
  });
  $("#fav-toggle").addEventListener("click", () => {
    state.filters.favoritesOnly = !state.filters.favoritesOnly;
    renderFilters();
    renderGrid();
  });
  $("#category-list").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-cat]");
    if (!btn) return;
    const value = btn.dataset.cat ?? "";
    state.filters.category = state.filters.category === value ? "" : value;
    renderFilters();
    renderGrid();
  });
  for (const id of ["#nature-list", "#flavor-list", "#meridian-list"]) {
    $(id).addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-group]");
      if (!btn) return;
      const group = btn.dataset.group as keyof Filters;
      if (group !== "nature" && group !== "flavor" && group !== "meridian") return;
      const value = btn.dataset.value ?? "";
      state.filters[group] = state.filters[group] === value ? "" : value;
      renderFilters();
      renderGrid();
    });
  }
  $("#active-filters").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-clear]");
    if (!btn) return;
    const group = btn.dataset.clear as keyof Filters;
    if (group === "favoritesOnly") state.filters.favoritesOnly = false;
    else if (group === "q") {
      state.filters.q = "";
      search.value = "";
    } else state.filters[group] = "";
    renderFilters();
    renderGrid();
  });
  $("#reset-filters").addEventListener("click", resetFilters);
  $("#empty-reset").addEventListener("click", resetFilters);
  ($("#sort") as HTMLSelectElement).addEventListener("change", (e) => {
    state.sort = (e.target as HTMLSelectElement).value;
    renderGrid();
  });
  grid.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const fav = target.closest<HTMLElement>("[data-fav]");
    if (fav?.dataset.fav) {
      toggleFavorite(fav.dataset.fav);
      return;
    }
    const card = target.closest<HTMLElement>("[data-key]");
    if (card?.dataset.key) void openDetail(card.dataset.key);
  });
  grid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
    if (card?.dataset.key) {
      e.preventDefault();
      void openDetail(card.dataset.key);
    }
  });
  detail.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-close]")) return closeDetail();
    const fav = target.closest<HTMLElement>("[data-fav]");
    if (fav?.dataset.fav) return toggleFavorite(fav.dataset.fav);
    const related = target.closest<HTMLElement>("[data-related]");
    if (related?.dataset.related) void openDetail(related.dataset.related);
  });
  backdrop.addEventListener("click", closeDetail);
  document.addEventListener("keydown", (e) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (e.key === "Escape") return closeDetail();
    if ((e.key === "/" && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });
}

async function init(): Promise<void> {
  const c = await loadCatalog();
  state.catalog = c;
  state.full = new Map(c.herbs.map((h) => [h.key, h]));
  $("#stat-total").textContent = String(c.stats.total);
  $("#stat-cats").textContent = String(c.stats.categories);
  $("#stat-meridians").textContent = String(c.stats.meridians);
  $("#source-badge").textContent = `● ${c.source} · ${c.stats.source}`;
  renderFilters();
  renderGrid();
  bindEvents();
  // A shareable deep link, e.g. ?herb=gan_cao, opens that herb directly.
  const deepLink = new URLSearchParams(location.search).get("herb");
  if (deepLink && state.full.has(deepLink)) void openDetail(deepLink);
}

void init();
