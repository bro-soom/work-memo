/* BNK 심사의뢰서(상담의뢰서)에 넣을 값을 고객 메모에서 읽기 (12-28 숨형)
   못 읽은 칸은 비워 두고 need에 넣음 → 확인 창에서 노란색. 읽는 규칙은 숨형 메모장 원본의 표기를 따름 */
import { personLine, parseHeader, parseNote } from "./parse";
import type { Parsed } from "./parse";
import { DIRECT_LENDER, normLender } from "./lender";
import type { AliasMap } from "./lender";
import { manualKeys } from "./types";
import type { Customer } from "./types";

export interface Refi {
  lender: string;
  /** 원금 (만원) */
  principal: string;
  /** 채권최고액 (만원) */
  max: string;
}
export interface Provider {
  name: string;
  rrn: string;
  phone: string;
  /** 이 사람이 차주 본인 (양식 수식이 주민번호·연락처를 채움) */
  self: boolean;
}
export interface Review {
  name: string;
  rrn: string;
  phone: string;
  rank: "선순위" | "후순위" | "";
  ltv: string;
  amount: string;
  memoRate: string;
  grade: number;
  providers: Provider[];
  relation: string;
  addr: string;
  kb: string;
  kbLow: string;
  deposit: string;
  refis: Refi[];
  /** 확인 창에 보여 줄 참고 글 */
  notes: { deposit: string; kbLow: string; refi: string; provider: string };
}

const won = (n: number) => (n ? n.toLocaleString("ko-KR") : "");
export const num = (s: string): number => Number(String(s).replace(/[^\d.]/g, "")) || 0;

/** 금액 글자 → 만원. "30,000" "300백만원" "3억 5,000" "3억5천" "9천" */
export function toMan(s: string): number {
  const t = s.replace(/[\s,]/g, "");
  const eok = t.match(/^(\d+(?:\.\d+)?)억(?:(\d+(?:\.\d+)?)(천|백만)?)?/);
  if (eok) return Math.round(+eok[1] * 10000 + (eok[2] ? +eok[2] * (eok[3] === "천" ? 1000 : eok[3] === "백만" ? 100 : 1) : 0));
  const m = t.match(/^(\d+(?:\.\d+)?)(백만|천만|천)?/);
  if (!m) return 0;
  const n = +m[1] * (m[2] === "백만" ? 100 : m[2] ? 1000 : 1);
  return Math.round(n >= 10_000_000 ? n / 10000 : n); // 원 단위로 적은 금액
}
const AMT = String.raw`(?:\d+(?:\.\d+)?\s*억(?:\s*\d[\d,]*\s*(?:천|백만)?)?|\d[\d,]*(?:\.\d+)?\s*(?:백만|천만|천)?)`;

/** 주민번호 13자리가 다 있는지 (가려져 있거나 앞자리만 있으면 false) */
export const fullRrn = (s: string) => /^\d{6}-\d{7}$/.test(s.trim());

const SPOUSE = /^(남편|아내|부인|배우자|처|와이프|신랑)$/;
const KIN = /^(모|부|모친|부친|어머니|아버지|아들|딸|자녀|형|동생|누나|언니|오빠|형제|자매|장모|장인|시모|시부|사위|며느리|지인|손자|손녀)$/;
const PHONE = /01[016789][\s-]?\d{3,4}[\s-]?\d{4}/;
const phoneText = (s: string) => (s.match(PHONE)?.[0] ?? "").replace(/[\s-]/g, "").replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
const SHARED = /공동|지분|공유|\d\s*분의\s*\d/;

/** 메모에 적은 사람마다 관계 낱말과 전화 */
function person(lines: string[], name: string): { rel: string; phone: string } {
  let rel = "";
  let phone = "";
  if (!name) return { rel, phone };
  for (const l of lines) {
    if (!l.replace(/^\[?[^\]\s]{1,20}\]\s*/, "").startsWith(name)) continue;
    for (const [, w] of l.matchAll(/\(([^)]*)\)/g))
      for (const x of w.split(/[\/,·]/).map((v) => v.trim())) if (!rel && (SPOUSE.test(x) || KIN.test(x))) rel = x;
    if (!phone) phone = phoneText(l);
  }
  return { rel, phone };
}

/* ---------- 세입자 보증금 ---------- */
const TENANT = String.raw`(?:현재\s*)?(?:반?전세\s*세입자|전세입자|월세\s*세입자|월세입자|세입자\s*(?:전세|월세)?\s*보증금|세입자|반?전세\s*보증금|월세\s*보증금|임대차?\s*보증금|임차\s*보증금|보증금|전세금|전세권(?:\s*설정)?(?:\s*금액)?|임차권|반전세|전세\s*임대\s*중?|전세|월세)`;
const TENANT_LINE = new RegExp(String.raw`^(?:[▣■□☐*>\-\s]*)(?:\d\.\s*)?(?:(?:기대출|담보물|기존|오피스텔|아파트)\s*)?${TENANT}\s*[:：]?\s*(${AMT})(?!\s*(?:%|년|월|일|호|층|개|채|명|순위|[.\-/]\d+[.\-/]))(.*)$`);
/** 보증금이 아닌 줄: 전세자금대출, 전세가 시세, 퇴거 자금, 사업장·사무실 임대차, 소개자 이름 "전세진" */
const NOT_TENANT = /자금\s*대출|전세\s*대출|전세가(?![가-힣])|퇴거\s*자금|사업장|사무실|소호|임대\s*사업|임대업|임차료|소개|전세진|소액\s*임차|담당/;
const TENANT_WORD = /전세(?!진)|월세|세입자|임차인|임차권/;
const NO_TENANT = /(?:세입자|임차인|전세|월세)\s*(?:없|x\b|X|무\b)/;

export function readDeposit(lines: string[]): { deposit: number; note: string; ask: boolean } {
  const got: { v: number; line: string }[] = [];
  let word = "";
  for (const raw of lines) {
    const l = raw.trim();
    if (!TENANT_WORD.test(l) && !/^(?:\d\.\s*)?(?:임대차?\s*)?보증금/.test(l)) continue;
    if (NOT_TENANT.test(l) || /^\d{2,4}[.\-/]\d/.test(l)) continue;
    const m = l.match(TENANT_LINE);
    let v = m ? toMan(m[1]) : 0;
    if (m && v >= 300) {
      // "전세 30,000 > 28,000 재계약": 바뀐 뒤 금액
      const next = m[2].match(new RegExp(String.raw`^[^>]*>+\s*(?:${TENANT}\s*)?(${AMT})`));
      if (next && toMan(next[1]) >= 300) v = toMan(next[1]);
      if (!got.some((g) => g.v === v)) got.push({ v, line: l });
    } else if (!NO_TENANT.test(l) && !word) word = l;
  }
  if (got.length === 1) return { deposit: got[0].v, note: got[0].line, ask: false };
  if (got.length) return { deposit: got[0].v, note: `금액이 여러 개: ${got.map((g) => g.line).join(" · ")}`, ask: true };
  return { deposit: 0, note: word, ask: !!word };
}

/* ---------- 대환 대출 ---------- */
/** "한국캐피탈-홍길동 12,000 /9,300 -26.02.02(대환)" = 채권최고액 / 원금. 하나만 있으면 원금으로 봄 */
export function readRefi(line: string): Refi | null {
  const l = line.trim();
  if (!/\(\s*대환|대환\s*\)|\*\s*대환\s*$/.test(l) || /대환\s*(?:하면|안|불가|금지|x)/i.test(l)) return null;
  if (/^[▣■□☐*ㆍ]/.test(l) || /^(?:선순위|후순위|\d\s*순위)/.test(l) || /%/.test(l)) return null;
  const body = l.replace(/^\d{1,2}\s*[.)]\s*/, "").replace(/\d{2,4}[.\-/]\d{1,2}[.\-/]\d{1,2}/g, " ");
  const m = body.match(new RegExp(String.raw`^([가-힣A-Za-z][가-힣A-Za-z0-9&㈜ ]*?)\s*(?:[-–]\s*[가-힣]{2,4}\s*)?(${AMT}.*)$`));
  if (!m) return null;
  const amts = [...m[2].matchAll(new RegExp(AMT, "g"))].map((x) => toMan(x[0])).filter((v) => v >= 50);
  if (!amts.length) return null;
  const [a, b] = amts;
  return b ? { lender: m[1].trim(), principal: won(Math.min(a, b)), max: won(Math.max(a, b)) } : { lender: m[1].trim(), principal: won(a), max: "" };
}

/* ---------- KB 시세 ---------- */
function readKb(lines: string[]): { kb: number; low: number; say: string } {
  let kb = 0;
  let low = 0;
  let say = "";
  for (const raw of lines) {
    const l = raw.trim();
    if (/^KB/i.test(l)) {
      const lowM = l.match(new RegExp(String.raw`(?:하한가?|KB\s*(?:시세\s*)?\(?하\)?)\s*[:：]?\s*(${AMT})`, "i"));
      if (lowM && !low) low = toMan(lowM[1]);
      const m = l.match(new RegExp(String.raw`^KB\s*(?:부동산\s*)?(?:시세\s*)?(?:일반가?|\(?일\)?)?\s*[:：]?\s*(${AMT})`, "i"));
      if (m && !kb) kb = toMan(m[1]);
    }
    if (!say && /하한가/.test(l) && !/테크/.test(l)) say = l;
  }
  return { kb, low, say };
}

export function readReview(body: string, c: Customer, aliases: AliasMap): Review {
  const p: Parsed = parseNote(body);
  const lines = body.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const first = lines.findIndex(Boolean);
  const mine = manualKeys(c);

  // BNK 한도 가운데 맨 앞 (▣ 표시·감액승인이 먼저 오도록 parseNote가 정리해 둠)
  const q = p.quotes.find((x) => normLender(x.lender, aliases) === DIRECT_LENDER);
  const rank = !q?.rank ? "" : /^(선순위|1)/.test(q.rank) ? "선순위" : "후순위";

  // 담보제공자: 첫 줄 아래 사람 줄. 차주도 소유자(공동 소유)면 차주를 뒤에 붙임
  const name = c.name || p.name;
  const borrower = person(lines, name);
  const others: (Provider & { rel: string })[] = [];
  for (let i = first + 1; first >= 0 && i < lines.length; i++) {
    const who = personLine(lines[i]);
    if (!who) break;
    if (who === name || /\((?:연대보증인|채무자)\)/.test(lines[i])) continue;
    const h = parseNote("");
    parseHeader(lines[i], h);
    others.push({ name: who, rrn: h.rrn, self: false, ...person(lines, who) });
  }
  if (mine.has("provider") || !others.length) {
    const names = (c.provider || "").split(/[,/·]/).map((s) => s.trim()).filter((s) => s && s !== name);
    if (names.length || mine.has("provider")) {
      const old = others.splice(0);
      for (const n of names) others.push(old.find((o) => o.name === n) ?? { name: n, rrn: "", self: false, ...person(lines, n) });
    }
  }
  // 고객 화면에서 직접 고친 담보제공자 정보 (한 명일 때만: 여러 명이면 누구 것인지 모름)
  if (others.length === 1) {
    if (mine.has("provider_rrn") && c.provider_rrn) others[0].rrn = c.provider_rrn;
    if (mine.has("provider_phone") && c.provider_phone) others[0].phone = c.provider_phone;
  }
  const coOwner = others.length > 0 && first >= 0 && (SHARED.test(lines[first]) || /\((?:소유자|공유자|공동명의)\)/.test(lines[first]));
  const providers: Provider[] = others.slice(0, 2).map(({ rel: _r, ...x }) => x);
  if (coOwner && providers.length < 2) providers.push({ name, rrn: "", phone: "", self: true });
  const lost = others.slice(providers.filter((x) => !x.self).length).map((x) => x.name);
  if (coOwner && !providers.some((x) => x.self)) lost.push(name);

  const rel0 = others[0]?.rel ?? "";
  const relation = !others.length ? "" : SPOUSE.test(rel0) || SPOUSE.test(borrower.rel) ? "부부" : rel0;

  const cut = lines.findIndex((l, i) => i > first && /^[가-힣A-Za-z0-9 ()]{1,24}>/.test(l) && !/대출\s*>/.test(l));
  const upper = cut < 0 ? lines : lines.slice(0, cut);
  const refis = upper.map(readRefi).filter((x): x is Refi => !!x);
  const dep = readDeposit(lines);
  const kb = readKb(lines);
  const stay = lines.find((l) => /전입\s*세대/.test(l) && /[:：]/.test(l)) ?? "";

  return {
    name,
    rrn: c.rrn || p.rrn,
    phone: c.phone || p.phone,
    rank,
    ltv: q?.ltv.replace("%", "") ?? "",
    amount: mine.has("deal_amt") && num(c.deal_amt) ? won(num(c.deal_amt)) : won(num(q?.limit_amt ?? "")),
    memoRate: q?.rate.replace("%", "") ?? "",
    grade: Number(p.grade.replace(/\D/g, "")) || 0,
    providers,
    relation,
    // "서울 강남구 역삼동 1-2"처럼 '시'를 빼고 쓴 주소도 찾음
    addr: c.addr_jibun || p.addr_jibun || (lines.find((l) => /^[가-힣]+\s+(?:[가-힣]+(?:시|구|군)\s+)+[가-힣0-9]+(?:동|읍|면|리|가)\s.*\d/.test(l)) ?? ""),
    kb: won(mine.has("kb_price") ? toMan(c.kb_price) : kb.kb),
    kbLow: won(kb.low),
    deposit: won(dep.deposit),
    refis,
    notes: {
      deposit: dep.note || (stay ? stay.replace(/^[▣■□☐]\s*/, "") : ""),
      kbLow: !kb.low && kb.say ? kb.say.replace(/^[*▣■□☐\s]+/, "") : "",
      refi: !refis.length && num(q?.available ?? "") ? "메모에 가용 금액은 있는데 (대환) 표시한 대출이 없습니다" : "",
      provider: lost.length ? `양식에는 두 명까지 들어갑니다. 빠진 사람: ${lost.join(", ")}` : "",
    },
  };
}

/** 세입자 이야기가 있는데 보증금을 못 읽었거나 여러 개인지 */
export const depositAsk = (body: string): boolean => readDeposit(body.replace(/\r/g, "").split("\n")).ask;
