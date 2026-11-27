import type { Herb, HerbSummary, HerbCategory, LibraryStats } from "./mygo";
import { isMyGo } from "mygo-runtime";
import localData from "./data/herbs.json";

// The very same dataset is embedded in the Go binary (//go:embed) and bundled
// here, so the page also works when opened in a plain browser as a preview.
const localHerbs = localData as unknown as Herb[];

const forceLocal = new URLSearchParams(location.search).has("local");
export const inApp = !forceLocal && isMyGo();

function toSummary(h: Herb): HerbSummary {
  return {
    key: h.key,
    name: h.name,
    pinyin: h.pinyin,
    category: h.category,
    nature: h.nature,
    natureGroup: h.natureGroup,
    flavors: h.flavors,
    meridians: h.meridians,
    actions: h.actions.slice(0, 3),
    description: h.description,
  };
}

function localCategories(): HerbCategory[] {
  const counts = new Map<string, number>();
  for (const h of localHerbs) counts.set(h.category, (counts.get(h.category) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
}

function localStats(): LibraryStats {
  const meridians = new Set<string>();
  for (const h of localHerbs) for (const m of h.meridians) meridians.add(m);
  return {
    total: localHerbs.length,
    categories: localCategories().length,
    meridians: meridians.size,
    source: "本草典开放数据 v1 · CC BY-SA 4.0",
  };
}

export interface Catalog {
  /** The full records, used for related-herb suggestions and browser preview. */
  herbs: Herb[];
  list: HerbSummary[];
  categories: HerbCategory[];
  stats: LibraryStats;
  detail(key: string): Promise<Herb | undefined>;
  source: string;
}

/** Load the catalog from the bound Go service, or fall back to bundled data. */
export async function loadCatalog(): Promise<Catalog> {
  if (inApp) {
    try {
      // Import lazily: the generated client talks to MyGo's bridge, which only
      // exists inside the desktop window.
      const { HerbLibrary } = await import("./mygo");
      const [list, categories, stats] = await Promise.all([
        HerbLibrary.list(),
        HerbLibrary.categories(),
        HerbLibrary.stats(),
      ]);
      return {
        herbs: localHerbs,
        list,
        categories,
        stats,
        detail: async (key) => {
          try {
            return await HerbLibrary.detail(key);
          } catch {
            return undefined;
          }
        },
        source: "MyGo 桌面应用 · 数据由 Go 绑定服务提供",
      };
    } catch (err) {
      console.warn("Go service unavailable, using bundled data", err);
    }
  }
  return {
    herbs: localHerbs,
    list: localHerbs.map(toSummary),
    categories: localCategories(),
    stats: localStats(),
    detail: async (key) => localHerbs.find((h) => h.key === key),
    source: "浏览器预览 · 内置药材数据",
  };
}
