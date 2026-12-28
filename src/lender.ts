/* 진행 금융사와 직접/중개 구분
   - 숨형이 담당하는 금융사(지금은 BNK) 건 = 직접 진행, 다른 금융사 건 = 중개. 담당은 설정에서 바꾸고, 접수한 날의 담당으로 나눔
   - 진행 금융사 찾는 순서: ① 가장 최근 "접수" 이력 줄의 금융사 → ② 머리줄 태그의 금융사 → ③ 첫 견적의 금융사
   - 금융사 이름 통일표(lender_aliases): OK·ok·오케이저축 → OK저축은행 */
import { getDb, getSetting, setSetting } from "./db";
import type { Parsed } from "./parse";
import { today } from "./types";
import type { Customer } from "./types";

export const DIRECT_LENDER = "BNK캐피탈";

/** 직접 담당한 기간. from ""=처음부터, to ""=지금도 담당 중. from·to 날짜도 담당한 날로 봄 */
export interface DirectPeriod {
  from: string;
  to: string;
}

/** 금융사마다 직접 담당 기간. 설정 direct_periods에 저장.
 *  담당 금융사가 바뀌어도 그 기간에 접수한 건은 계속 직접으로 남기려고 켜고 끈 날을 기록함 (12-22 숨형) */
let periods = new Map<string, DirectPeriod[]>([[DIRECT_LENDER, [{ from: "", to: "" }]]]);

async function loadDirect(): Promise<Map<string, DirectPeriod[]>> {
  try {
    const v = JSON.parse((await getSetting("direct_periods")) || "null");
    if (v && typeof v === "object") return (periods = new Map(Object.entries(v as Record<string, DirectPeriod[]>)));
    // 기간을 기록하기 전 버전의 설정: 체크된 금융사는 처음부터 담당한 것으로
    const old = JSON.parse((await getSetting("direct_lenders")) || "null");
    if (Array.isArray(old)) periods = new Map(old.map((n) => [String(n), [{ from: "", to: "" }]]));
  } catch {
    /* 저장값이 깨졌으면 지금 값 그대로 */
  }
  return periods;
}

async function savePeriods(): Promise<void> {
  for (const [n, l] of periods) if (!l.length) periods.delete(n);
  await setSetting("direct_periods", JSON.stringify(Object.fromEntries(periods)));
}

const openPeriod = (l: DirectPeriod[] | undefined) => l?.find((p) => !p.to);

/** 지금 직접 담당하는 금융사 */
export function directNow(): string[] {
  return [...periods].filter(([, l]) => openPeriod(l)).map(([n]) => n);
}

export async function getDirectPeriods(): Promise<Map<string, DirectPeriod[]>> {
  return loadDirect();
}

/** 금융사를 직접(내 담당)으로 켜거나 끔. 오늘 날짜로 기간을 시작하거나 끝냄. 같은 날 다시 누르면 없던 일로 */
export async function setDirect(name: string, on: boolean): Promise<void> {
  const l = (await loadDirect()).get(name) ?? [];
  const open = openPeriod(l);
  const now = today();
  if (on && !open) {
    const last = l.find((p) => p.to === now);
    if (last) last.to = "";
    else l.push({ from: now, to: "" });
  } else if (!on && open) {
    if (open.from === now) l.splice(l.indexOf(open), 1);
    else open.to = now;
  }
  periods.set(name, l);
  await savePeriods();
}

/** 담당 기간 날짜 고치기 (비우면 from=처음부터, to=지금도 담당). 시작이 끝보다 늦으면 저장하지 않고 false */
export async function setPeriodDate(name: string, index: number, key: "from" | "to", date: string): Promise<boolean> {
  const p = (await loadDirect()).get(name)?.[index];
  if (!p) return false;
  const l = (await loadDirect()).get(name)!;
  const next = { ...p, [key]: date };
  if (next.from && next.to && next.from > next.to) return false;
  if (key === "to" && !date && l.some((x) => x !== p && !x.to)) return false;
  Object.assign(p, next);
  await savePeriods();
  return true;
}

/** 지난 담당 기간 넣기 (예: 21-07-01 ~ 22-06-30). from ""=처음부터. 끝 날짜는 꼭 있어야 하고, 시작이 끝보다 늦거나 다른 기간과 겹치면 저장하지 않고 이유를 돌려줌 */
export async function addPeriod(name: string, from: string, to: string): Promise<string> {
  if (!to) return "마지막 날을 골라 주세요";
  if (from && from > to) return "시작일이 마지막 날보다 늦을 수 없습니다";
  const l = (await loadDirect()).get(name) ?? [];
  const lo = from || "0000-00-00";
  const overlap = l.some((p) => (p.from || "0000-00-00") <= to && lo <= (p.to || "9999-99-99"));
  if (overlap) return "이미 있는 담당 기간과 겹칩니다";
  l.push({ from, to });
  l.sort((x, y) => (x.from || "").localeCompare(y.from || ""));
  periods.set(name, l);
  await savePeriods();
  return "";
}

/** 담당 기간 하나 지우기 (잘못 체크했을 때) */
export async function deletePeriod(name: string, index: number): Promise<void> {
  (await loadDirect()).get(name)?.splice(index, 1);
  await savePeriods();
}

/** 금융사 통일 이름 바꾸기: 통일표, 고객의 진행 금융사, 직접 표시 모두 새 이름으로. 새 이름 자체도 약자로 알아보게 */
export async function renameLender(oldName: string, newName: string): Promise<void> {
  const n = newName.trim();
  if (!n || n === oldName) return;
  await getDb().execute("UPDATE lender_aliases SET name = $1 WHERE name = $2", [n, oldName]);
  await getDb().execute("UPDATE customers SET lender = $1 WHERE lender = $2", [n, oldName]);
  await saveAlias(n, n);
  const short = (await loadShorts()).get(oldName);
  if (short) {
    if (!customShort(n)) await setShort(n, short);
    await setShort(oldName, "");
  }
  const s = await loadDirect();
  const moved = s.get(oldName);
  if (moved) {
    s.delete(oldName);
    s.set(n, [...(s.get(n) ?? []), ...moved]);
    await savePeriods();
  }
}

/** 금융사를 표에서 지움: 메모에 쓰는 이름·표시 약자·직접 담당 기록까지. 고객에 적힌 진행 금융사 이름은 그대로 둠 */
export async function deleteLender(name: string): Promise<void> {
  await getDb().execute("DELETE FROM lender_aliases WHERE name = $1", [name]);
  await setShort(name, "");
  if ((await loadDirect()).delete(name)) await savePeriods();
}

export type AliasMap = Map<string, string>; // 줄인 이름(소문자·띄어쓰기 없음) → 통일 이름

export const aliasKey = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 통일표 읽기 (작은 표라 매번 새로 읽음: 다른 창에서 고친 것도 바로 반영) */
export async function loadAliases(): Promise<AliasMap> {
  const [rows] = await Promise.all([
    getDb().select<{ alias: string; name: string }[]>("SELECT alias, name FROM lender_aliases"),
    loadDirect(),
    loadShorts(),
    loadColorKinds(),
  ]);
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

/** "12,000만" → 12000 */
export const amountNum = (s: string): number => Number(String(s ?? "").replace(/[^\d]/g, "")) || 0;

/** 고객의 진행금액(만원): 직접 적은 금액 → 메모의 진행 금융사 한도 */
export function customerAmount(c: { deal_amt: string; lender: string }, quotes: { lender: string; limit_amt: string }[], map: AliasMap): number {
  return amountNum(c.deal_amt) || dealAmount(c.lender, quotes, map);
}

/** 숨형이 설정에서 정한 약자 (통일 이름 → 약자). 설정 lender_short에 저장. 정산표에 쓰는 단어와 똑같이 맞추려는 것 (12-22 숨형).
 *  메모에서 금융사를 알아보는 이름(lender_aliases)과는 따로임 */
let shorts = new Map<string, string>();

async function loadShorts(): Promise<Map<string, string>> {
  try {
    const v = JSON.parse((await getSetting("lender_short")) || "{}");
    shorts = new Map(Object.entries((v && typeof v === "object" ? v : {}) as Record<string, string>));
  } catch {
    /* 저장값이 깨졌으면 지금 값 그대로 */
  }
  return shorts;
}

/** 약자 저장. 비우면 자동 약자로 */
export async function setShort(name: string, short: string): Promise<void> {
  const m = await loadShorts();
  if (short.trim()) m.set(name, short.trim());
  else m.delete(name);
  await setSetting("lender_short", JSON.stringify(Object.fromEntries(m)));
}

export const customShort = (name: string): string => shorts.get(name) ?? "";

/** 숨형이 알려 준 약자. 규칙대로 줄이면 틀리는 것만 */
const KNOWN_SHORT: Record<string, string> = { BNK캐피탈: "BNK", 애큐온캐피탈: "애캐" };

/** 약자를 따로 정하지 않았을 때: OK저축은행 → OK, 하나캐피탈 → 하나캐 */
export function autoShort(name: string): string {
  const n = name.trim();
  return KNOWN_SHORT[n] ?? n.replace(/(.)저축은행$/, "$1").replace(/(.)캐피탈$/, "$1캐");
}

/** 프로그램에서 금융사를 줄여 쓸 때의 이름. 모든 화면과 카톡 문구가 이것을 씀 (loadAliases를 한 번 부른 뒤 정확) */
export function shortLender(name: string): string {
  return shorts.get(name.trim()) || autoShort(name);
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

/** 직접 건인지: 접수한 날(date)에 그 금융사를 직접 담당하고 있었으면 직접. 날짜를 모르면 지금 담당인지로 봄 (loadAliases를 한 번 부른 뒤 정확) */
export function isDirect(lender: string, date: string, map?: AliasMap): boolean {
  const l = periods.get(map ? normLender(lender, map) : lender.trim());
  if (!l) return false;
  if (!date) return !!openPeriod(l);
  return l.some((p) => (!p.from || p.from <= date) && (!p.to || date <= p.to));
}

/** 직접·중개를 나누는 기준일: 가장 최근 접수일, 없으면 고객을 처음 넣은 날 */
export const dealDate = (c: Pick<Customer, "received_at" | "created_at">) => (c.received_at || c.created_at || "").slice(0, 10);

/** 직접 / 중개 / (금융사 없음) */
export type DealKind = "직접" | "중개" | "";

/** 스티커 메모 색 → 구분 (숨형이 정한 색이 메모 글보다 우선). 설정 "메모 색 → 구분"에서 숨형이 고름 (12-23).
 *  자건(반자건 포함): 중개로 보지 않음. 직접 담당 건이면 직접과 자건을 같이, 아니면 자건만 표시 (notes-db kindWithColor).
 *  정하지 않은 색은 자동 (진행 금융사로 직접/중개를 나눔). 설정 color_kinds에 저장 */
export type ColorKind = "직접" | "중개" | "자건";
export const COLOR_KINDS: ColorKind[] = ["직접", "중개", "자건"];
export const DEFAULT_COLOR_KINDS: Record<string, ColorKind> = { yellow: "직접", purple: "중개", red: "자건" };
let colorKinds: Record<string, ColorKind> = { ...DEFAULT_COLOR_KINDS };

async function loadColorKinds(): Promise<void> {
  try {
    const v = JSON.parse((await getSetting("color_kinds")) || "null");
    colorKinds =
      v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v as Record<string, ColorKind>).filter(([, k]) => COLOR_KINDS.includes(k)))
        : { ...DEFAULT_COLOR_KINDS };
  } catch {
    /* 저장값이 깨졌으면 지금 값 그대로 */
  }
}

/** 이 색의 구분. 정하지 않은 색은 "" (loadAliases를 한 번 부른 뒤 정확) */
export const colorKind = (color: string | undefined): ColorKind | "" => (color && colorKinds[color]) || "";

/** 색의 구분을 정함. ""이면 자동 */
export async function setColorKind(color: string, kind: ColorKind | ""): Promise<void> {
  await loadColorKinds();
  if (kind) colorKinds[color] = kind;
  else delete colorKinds[color];
  await setSetting("color_kinds", JSON.stringify(colorKinds));
}

export async function resetColorKinds(): Promise<void> {
  colorKinds = { ...DEFAULT_COLOR_KINDS };
  await setSetting("color_kinds", JSON.stringify(colorKinds));
}

/** 그 구분을 뜻하는 색. 처음 정한 색(노랑·보라)이 그대로면 그 색, 아니면 그 구분으로 정한 첫 색, 없으면 "" */
export function colorForKind(k: DealKind | ColorKind): string {
  if (!k) return "";
  const first = Object.keys(DEFAULT_COLOR_KINDS).find((c) => DEFAULT_COLOR_KINDS[c] === k && colorKinds[c] === k);
  return first ?? Object.keys(colorKinds).find((c) => colorKinds[c] === k) ?? "";
}

export function dealKind(lender: string, date: string, map?: AliasMap): DealKind {
  if (!lender.trim()) return "";
  return isDirect(lender, date, map) ? "직접" : "중개";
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
