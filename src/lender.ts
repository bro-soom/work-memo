/* 진행 금융사와 직접/중개 구분
   - 숨형은 BNK 담당자: BNK 건 = 직접 진행, 다른 금융사 건 = 중개
   - 진행 금융사 찾는 순서: ① 가장 최근 "접수" 이력 줄의 금융사 → ② 머리줄 태그의 금융사 → ③ 첫 견적의 금융사
   - 금융사 이름 통일표(lender_aliases): OK·ok·오케이저축 → OK저축은행 */
import { getDb } from "./db";
import type { Parsed } from "./parse";

export const DIRECT_LENDER = "BNK캐피탈";

export type AliasMap = Map<string, string>; // 줄인 이름(소문자·띄어쓰기 없음) → 통일 이름

export const aliasKey = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 통일표 읽기 (작은 표라 매번 새로 읽음: 다른 창에서 고친 것도 바로 반영) */
export async function loadAliases(): Promise<AliasMap> {
  const rows = await getDb().select<{ alias: string; name: string }[]>("SELECT alias, name FROM lender_aliases");
  return new Map(rows.map((r) => [r.alias, r.name]));
}

export async function listAliases(): Promise<{ alias: string; name: string }[]> {
  return getDb().select("SELECT alias, name FROM lender_aliases ORDER BY name, alias");
}

export async function saveAlias(alias: string, name: string): Promise<void> {
  await getDb().execute(
    "INSERT INTO lender_aliases (alias, name) VALUES ($1, $2) ON CONFLICT(alias) DO UPDATE SET name = excluded.name",
    [aliasKey(alias), name.trim()],
  );
}

export async function deleteAlias(alias: string): Promise<void> {
  await getDb().execute("DELETE FROM lender_aliases WHERE alias = $1", [alias]);
}

/** 금융사 이름을 통일 이름으로. 통일표에 없으면 적은 그대로 */
export function normLender(raw: string, map: AliasMap): string {
  const t = raw.trim();
  if (!t) return "";
  return map.get(aliasKey(t)) ?? t;
}

/** 글 안에서 통일표에 있는 금융사 이름을 찾음 (긴 이름 먼저). 영어 이름(OK, SBI)은 앞뒤에 영어 글자가 붙어 있으면 무시 */
export function findLender(text: string, map: AliasMap): string {
  const low = text.toLowerCase();
  const keys = [...map.keys()].sort((a, b) => b.length - a.length);
  for (const k of keys) {
    let from = 0;
    for (;;) {
      const i = low.indexOf(k, from);
      if (i < 0) break;
      const before = low[i - 1] ?? " ";
      const after = low[i + k.length] ?? " ";
      const latin = /[a-z]/.test(k[0]);
      if (!latin || (!/[a-z]/.test(before) && !/[a-z]/.test(after))) return map.get(k)!;
      from = i + 1;
    }
  }
  return "";
}

/** 메모에서 진행 금융사 고르기 */
export function pickLender(p: Parsed, map: AliasMap): string {
  const hist = p.history
    .map((h, i) => ({ ...h, i }))
    .filter((h) => /접수/.test(h.text))
    .sort((a, b) => b.date.localeCompare(a.date) || b.i - a.i);
  for (const h of hist) {
    const l = findLender(h.text, map);
    if (l) return l;
  }
  const fromTag = p.tag ? findLender(p.tag, map) : "";
  if (fromTag) return fromTag;
  // 첫 견적: 통일표에 있는 금융사 견적을 먼저, 없으면 맨 첫 견적
  const known = p.quotes.find((q) => map.has(aliasKey(q.lender)));
  const q = known ?? p.quotes[0];
  return q ? normLender(q.lender, map) : "";
}

export function isDirect(lender: string, map?: AliasMap): boolean {
  const n = map ? normLender(lender, map) : lender.trim();
  return n === DIRECT_LENDER || aliasKey(n).startsWith("bnk");
}

/** 직접 / 중개 / (금융사 없음) */
export function dealKind(lender: string, map?: AliasMap): "직접" | "중개" | "" {
  if (!lender.trim()) return "";
  return isDirect(lender, map) ? "직접" : "중개";
}

/** 진행금액(만원): 진행 금융사의 견적 금액 → 없으면 첫 견적 금액 */
export function dealAmount(lender: string, quotes: { lender: string; limit_amt: string }[], map: AliasMap): number {
  const num = (s: string) => Number(String(s).replace(/[^\d]/g, "")) || 0;
  const target = normLender(lender, map);
  const hit = target ? quotes.find((q) => normLender(q.lender, map) === target && num(q.limit_amt)) : undefined;
  if (hit) return num(hit.limit_amt);
  const first = quotes.find((q) => map.has(aliasKey(q.lender)) && num(q.limit_amt)) ?? quotes.find((q) => num(q.limit_amt));
  return first ? num(first.limit_amt) : 0;
}
