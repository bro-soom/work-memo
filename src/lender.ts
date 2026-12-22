/* 진행 금융사와 직접/중개 구분
   - 숨형은 BNK 담당자: BNK 건 = 직접 진행, 다른 금융사 건 = 중개 (직접 금융사는 설정에서 바꿀 수 있음)
   - 진행 금융사 찾는 순서: ① 가장 최근 "접수" 이력 줄의 금융사 → ② 머리줄 태그의 금융사 → ③ 첫 견적의 금융사
   - 금융사 이름 통일표(lender_aliases): OK·ok·오케이저축 → OK저축은행 */
import { getDb, getSetting, setSetting } from "./db";
import type { Parsed } from "./parse";

export const DIRECT_LENDER = "BNK캐피탈";

/** 직접 진행(내 담당) 금융사 목록. 설정 direct_lenders에 저장, 기본 BNK캐피탈 */
let directSet = new Set<string>([DIRECT_LENDER]);

async function loadDirect(): Promise<Set<string>> {
  try {
    const v = JSON.parse((await getSetting("direct_lenders")) || "null");
    if (Array.isArray(v)) directSet = new Set(v.map(String));
  } catch {
    /* 저장값이 깨졌으면 기본값 */
  }
  return directSet;
}

export async function getDirectLenders(): Promise<Set<string>> {
  return loadDirect();
}

/** 금융사를 직접(내 담당)으로 켜거나 끔 */
export async function setDirect(name: string, on: boolean): Promise<void> {
  const s = await loadDirect();
  if (on) s.add(name);
  else s.delete(name);
  await setSetting("direct_lenders", JSON.stringify([...s]));
}

/** 금융사 통일 이름 바꾸기: 통일표, 고객의 진행 금융사, 직접 표시 모두 새 이름으로. 새 이름 자체도 약자로 알아보게 */
export async function renameLender(oldName: string, newName: string): Promise<void> {
  const n = newName.trim();
  if (!n || n === oldName) return;
  await getDb().execute("UPDATE lender_aliases SET name = $1 WHERE name = $2", [n, oldName]);
  await getDb().execute("UPDATE customers SET lender = $1 WHERE lender = $2", [n, oldName]);
  await saveAlias(n, n);
  const s = await loadDirect();
  if (s.has(oldName)) {
    s.delete(oldName);
    s.add(n);
    await setSetting("direct_lenders", JSON.stringify([...s]));
  }
}

export type AliasMap = Map<string, string>; // 줄인 이름(소문자·띄어쓰기 없음) → 통일 이름

export const aliasKey = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 통일표 읽기 (작은 표라 매번 새로 읽음: 다른 창에서 고친 것도 바로 반영) */
export async function loadAliases(): Promise<AliasMap> {
  await loadDirect();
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

/** 대시보드처럼 좁은 곳에 쓰는 짧은 이름: OK저축은행 → OK, 하나캐피탈 → 하나캐 */
export function shortLender(name: string): string {
  return name.trim().replace(/(.)저축은행$/, "$1").replace(/(.)캐피탈$/, "$1캐");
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

/** 접수 이력 한 줄에서 진행 금융사 찾기. ">"로 나눈 단계 중 '접수'가 있는 단계를 먼저, 없으면 심사·승인·자서·기표 단계를 봄 (뒤 단계 먼저).
 *  "우금캐로 감"처럼 고객이 다른 곳으로 옮겨 간 말이나 그냥 적은 금융사 이름은 진행 금융사가 아님 */
export function historyLender(text: string, map: AliasMap): string {
  const steps = text.split(">").filter((x) => !/(으로|로)\s*(감|갔|간|갈|넘어|옮|이탈)|도망|이탈/.test(x));
  for (const re of [/접수/, /심사|승인|자서|기표/])
    for (const x of steps.filter((y) => re.test(y)).reverse()) {
      const l = findLender(x, map);
      if (l) return l;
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
    const l = historyLender(h.text, map);
    if (l) return l;
  }
  const fromTag = p.tag ? findLender(p.tag, map) : "";
  if (fromTag) return fromTag;
  // 첫 견적: 통일표에 있는 금융사 견적을 먼저, 없으면 맨 첫 견적
  const known = p.quotes.find((q) => map.has(aliasKey(q.lender)));
  const q = known ?? p.quotes[0];
  return q ? normLender(q.lender, map) : "";
}

/** 직접 건인지: 설정에서 "직접(내 담당)"으로 표시한 금융사면 직접 (loadAliases를 한 번 부른 뒤 정확) */
export function isDirect(lender: string, map?: AliasMap): boolean {
  const n = map ? normLender(lender, map) : lender.trim();
  return directSet.has(n);
}

/** 직접 / 중개 / (금융사 없음) */
export type DealKind = "직접" | "중개" | "";

/** 스티커 메모 색 → 구분 (숨형이 정한 색이 메모 글보다 우선). 노랑=BNK 진행건(직접), 보라=중개.
 *  빨강=자건·반자건: 중개로 보지 않음. BNK 건이면 직접과 자건을 같이, 아니면 자건만 표시 (notes-db kindWithColor) */
export const COLOR_KIND: Record<string, Exclude<DealKind, "">> = { yellow: "직접", purple: "중개" };
export const OWN_COLOR = "red";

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
