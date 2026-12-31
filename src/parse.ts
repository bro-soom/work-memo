/**
 * 자유롭게 쓴 고객 메모에서 정보를 자동으로 읽어 냅니다.
 * 형식이 조금 달라도 읽을 수 있는 것만 읽고, 못 읽은 칸은 비워 둡니다.
 */

export interface ParsedQuote {
  lender: string;
  rank: string;
  ltv: string;
  limit_amt: string;
  available: string;
  rate: string;
  /** 감액승인으로 다시 받은 한도 */
  reduced?: boolean;
  /** 메모에 적은 그대로 (앞의 ▣·□만 뺌)와 줄 번호 */
  raw?: string;
  line?: number;
}

export interface ParsedHistory {
  date: string; // YYYY-MM-DD
  text: string;
}

export interface Parsed {
  tag: string;
  /** 용도증빙(용증): 첫 줄 앞 표시 □ = 처리중, ▣ = 완료, 표시 없으면 대상 */
  proof: "" | "대상" | "처리중" | "완료";
  name: string;
  role: string;
  rrn: string;
  ownership: string;
  /** 접수자 = 첫 줄 끝 괄호 속 이름 (12-22 숨형). 아침 보고를 받는 사람 */
  partner: string;
  phone: string;
  carrier: string;
  nice: string;
  kcb: string;
  /** 전화 줄에 적은 등급 (예 "4등급", 덧붙였으면 마지막 것) */
  grade: string;
  /** 소개자(래퍼) = "이래퍼 팀장 소개" 줄 또는 전화 다음 줄의 이름 (12-22 숨형) */
  referrer: string;
  addr_jibun: string;
  addr_road: string;
  kb_price: string;
  area: string;
  households: string;
  /** 연차 (예 "10년차") */
  built_year: string;
  existing_loans: string;
  lender: string;
  received_at: string;
  /** 둘째·셋째 줄에 적은 담보제공자·공유자 이름 (첫 줄 사람 = 차주 = 핵심 고객) */
  providers: string[];
  quotes: ParsedQuote[];
  history: ParsedHistory[];
  checks: Record<string, { done: boolean; note: string }>;
  todo: number; // □ 남은 개수
  /** 고객 메모로 볼지: 첫 줄에 태그], (소유자), 생년월일, 거래처 괄호 중 하나라도 있거나 전화번호가 있으면 */
  isCustomer: boolean;
}

const ROLES = ["소유자", "차주", "공유자", "담보제공자", "배우자", "남편", "아내", "부인", "채무자", "연대보증인", "공동명의"];

/** 체크리스트 항목과 그 항목을 알아보는 낱말 */
export const CHECK_KEYWORDS: [string, RegExp][] = [
  ["대지권", /대지권/],
  ["별도등기", /별도\s*등기/],
  ["전입세대원", /전입/],
  ["건보", /건보|건강보험/],
  ["연금", /연금/],
  ["국세", /국세/],
  ["지방세", /지방세/],
  ["사업자·업종", /사업자|업종|\d{3}-\d{2}-\d{5}|과세|소매|도매|제조/],
  ["주택소유수", /주택\s*소유/],
];

/** 감액승인 한도가 적힌 부분: "감액승인" 또는 "감액"이라는 말이 있으면 줄 앞 표시(▣ □ 날짜 등)와 관계없이 그 뒤를 읽음.
 *  예 "▣ 감액승인 > 후순위 88%이하 5,000 / 8.86%", "감액 >>> 후순위 82% 5,700 / 8.35%" (감액등기·감액상환은 아님) */
const reducedPart = (line: string): string => line.match(/감액(?!\s*(?:등기|설정|상환)).*$/)?.[0] ?? "";

/** 한도 줄 읽기: "후순위 82% 36,900 / 가용 5,100 / 8.88%", "후순위 88%이하 15,000 / 8.86%" */
function readQuote(line: string, lender: string, at?: number): ParsedQuote {
  const pcts = [...line.matchAll(/([\d.]+)\s*%/g)];
  const pct = pcts.map((m) => m[1]);
  // LTV % 없이 "후순위 5,000 / 12.20%"처럼 금액부터 쓰기도 함 → 첫 금액이 % 보다 앞이면 LTV 없음 (12-28 숨형)
  const amt = line.match(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d{4,})(?![\d.,]|\s*%)/);
  const noLtv = !!amt && (!pcts.length || (amt.index ?? 0) < (pcts[0].index ?? 0));
  return {
    lender,
    rank: line.match(/(선순위|후순위|[1-9]\s*순위)/)?.[1] ?? "",
    ltv: !noLtv && pct.length ? pct[0] + "%" : "",
    limit_amt: noLtv ? amt![1] : line.match(/%\s*(?:이하|이내|미만|까지)?\s*([\d,]+)/)?.[1] ?? "",
    available: line.match(/가용\s*([\d,]+)/)?.[1] ?? "",
    rate: pct.length > (noLtv ? 0 : 1) ? pct[pct.length - 1] + "%" : "",
    raw: line.replace(/^[▣■☑✔✅□☐]\s*/, "").trim(),
    line: at,
  };
}

export const DONE_MARKS = "▣■☑✔✅";
export const TODO_MARKS = "□☐";
/** 한도 줄 모양: "2순위 80% 4,900 …". 앞에 ▣·□ 표시가 있어도 됨 */
const QUOTE_LINE = new RegExp(`^(?:[${DONE_MARKS}${TODO_MARKS}]\\s*)?(?:선순위|후순위|[1-9]\\s*순위).*\\d\\s*%`);
/** 금융사까지 한 줄에 쓴 한도: "OK저축 : 4순위 65%이하 9,900 / 7.83%" */
/** "변경>", "조건 변경 : …%"처럼 금융사가 아닌 낱말은 금융사 묶음으로 읽지 않음 (12-28 숨형) */
const NOT_LENDER = /변경|조건|참고|메모|특이|확인|요청|결과|상태|진행|서류|주의|비고|기타|내용|문의|안내|정리|예정|완료/;
export function notLender(name: string): boolean {
  return NOT_LENDER.test(name.replace(/\s+/g, ""));
}
const INLINE_QUOTE = new RegExp(`^(?:[${DONE_MARKS}${TODO_MARKS}]\\s*)?([가-힣A-Za-z][가-힣A-Za-z0-9 ]{0,19}?)\\s*:\\s*((?:선순위|후순위|[1-9]\\s*순위).*\\d\\s*%.*)$`);

function empty(): Parsed {
  return {
    tag: "",
    proof: "",
    name: "",
    role: "",
    rrn: "",
    ownership: "",
    partner: "",
    phone: "",
    carrier: "",
    nice: "",
    kcb: "",
    grade: "",
    referrer: "",
    addr_jibun: "",
    addr_road: "",
    kb_price: "",
    area: "",
    households: "",
    built_year: "",
    existing_loans: "",
    lender: "",
    received_at: "",
    providers: [],
    quotes: [],
    history: [],
    checks: {},
    todo: 0,
    isCustomer: false,
  };
}

/** 26.12.17 / 2026.12.17 / 26-12-17 → 2026-12-17 */
export function normDate(s: string): string {
  const m = s.match(/^(\d{2}|\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
  if (!m) return "";
  const y = m[1].length === 2 ? "20" + m[1] : m[1];
  return `${y}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

/** "12/16" (연도 없는 날짜) → 연도를 붙여 YYYY-MM-DD.
 *  메모 안 앞쪽의 연도 있는 날짜를 따르고, 없으면 올해(한 달 넘게 미래면 작년) */
export function mdDate(m: number, d: number, year: number | null, base = new Date()): string {
  if (m < 1 || m > 12 || d < 1 || d > 31) return "";
  let y = year ?? base.getFullYear();
  const s = (yy: number) => `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (year === null) {
    const limit = new Date(base.getTime() + 31 * 86400000);
    if (new Date(y, m - 1, d) > limit) y--;
  }
  return s(y);
}

/** 소개자(래퍼) 이름에서 앞에 붙은 소속은 뺌: "신협 이래퍼 팀장" → "이래퍼 팀장" (같은 소개자가 둘로 나뉘지 않게) */
export function wrapperName(s: string): string {
  const t = s.trim();
  return t.match(/(?:^|\s)([가-힣]{2,4}\s*(?:팀장|과장|대리|실장|부장|차장|주임|사원|이사|대표|본부장|지점장|매니저))$/)?.[1] ?? t;
}

/** 첫 줄(머리줄): "견, 소계약확인] 홍길동 (소유자) 660321-1234567 단독소유 (김래퍼)" */
export function parseHeader(line: string, p: Parsed): void {
  let rest = line.trim();
  const tagM = rest.match(/^\[?([^\]]{1,30})\]\s*(.*)$/);
  if (tagM) {
    p.tag = tagM[1].trim();
    rest = tagM[2];
  } else {
    // "▣ 용도증빙 홍길동 (소유자) …": ] 없이 이름 앞에 쓴 용증·용도증빙도 태그로 (안 그러면 "용도증빙"을 이름으로 읽음)
    const m = rest.match(new RegExp(`^((?:[${DONE_MARKS}${TODO_MARKS}]\\s*)?(?:용도\\s*증빙|용증)(?:\\s*(?:완료|처리\\s*중))?)(?![가-힣])[\\s,.:>·-]*(.*)$`));
    if (m) {
      p.tag = m[1].trim();
      rest = m[2];
    }
  }
  if (/용도\s*증빙|용증/.test(p.tag)) {
    const done = DONE_MARKS.includes(p.tag[0]) || /완료/.test(p.tag);
    const doing = TODO_MARKS.includes(p.tag[0]) || /처리\s*중/.test(p.tag);
    p.proof = done ? "완료" : doing ? "처리중" : "대상";
    // "▣ 용도증빙 확인 필요"처럼 이름이 아닌 할 일 줄
    if (/^(완료|확인|필요|처리|처리중|서류|안내|대상|자료|제출|예정)(?![가-힣])/.test(rest)) return;
  }
  const nameM = rest.match(/^[^가-힣]*([가-힣]{2,4})(?![가-힣])/);
  if (nameM) p.name = nameM[1];

  const parens = [...rest.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim());
  for (const whole of parens) {
    // "(이래퍼 / 정담당)" = 소개자 / 진행자. 진행자는 그 금융사 담당자라 읽지 않음 (12-22 숨형, 중개 건)
    const pair = whole.split("/").map((v) => v.trim());
    const two = pair.length === 2 && pair.every((v) => /^[가-힣][가-힣A-Za-z0-9 .·]{0,19}$/.test(v)) && !pair.some((v) => ROLES.includes(v));
    const x = two ? pair[0] : whole;
    if (two && !/소개/.test(x)) p.referrer = x;
    if (ROLES.includes(x)) {
      if (!p.role) p.role = x;
    } else if (/소개/.test(x)) {
      // "(김접수 소개)": 접수자이면서 소개자
      p.referrer = x.replace(/\s*소개\s*/, "").trim();
      if (!p.partner) p.partner = p.referrer;
    } else if (/^[가-힣A-Za-z0-9 ,.·]{1,20}$/.test(x) && !/^\d+$/.test(x)) {
      p.partner = x;
    }
  }
  const rrnM = rest.match(/(\d{6})\s*-\s*([\d*]{1,7})/) ?? rest.match(/(?<!\d)(\d{6})(?!\d)/);
  if (rrnM) p.rrn = rrnM[2] ? `${rrnM[1]}-${rrnM[2]}` : rrnM[1];
  const ownM = rest.match(/(단독소유|공동소유|공동명의|단독|공동)/);
  if (ownM) p.ownership = ownM[1];
}

/** 머리줄 아래 사람 줄이면 그 이름. 이름으로 시작하고 (소유자)/(공유자) 같은 괄호나 생년월일이 있는 줄.
 *  전화번호가 있는 줄(연락처 줄)은 사람 줄로 보지 않음 */
export function personLine(line: string): string {
  const t = line.trim();
  if (!t || /01[016789][\s-]?\d{3,4}[\s-]?\d{4}/.test(t)) return "";
  const m = t.match(/^(?:\[?[^\]\s]{1,20}\]\s*)?([가-힣]{2,4})(?![가-힣])\s*(.*)$/);
  if (!m) return "";
  const rest = m[2];
  const roleM = [...rest.matchAll(/\(([^)]*)\)/g)].some((x) => ROLES.includes(x[1].trim()));
  const birth = /(?<!\d)\d{6}(?:\s*-\s*[\d*]{1,7})?(?!\d)/.test(rest);
  return roleM || (birth && /^\s*(\(|\d)/.test(rest)) ? m[1] : "";
}

const phoneOf = (line: string) =>
  (line.match(/01[016789][\s-]?\d{3,4}[\s-]?\d{4}/)?.[0] ?? "").replace(/[\s-]/g, "").replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
const carrierOf = (line: string) => (line.match(/\b(SKT?|KT|LGU?\+?|LG)\b/i)?.[1] ?? line.match(/알뜰폰?/)?.[0] ?? "").toUpperCase();

/** 점수가 바뀌면 "> N769 K735"처럼 뒤에 덧붙이므로 마지막 것을 씀. 소문자·순서 반대(k741n788)도 읽음 */
const scoresOf = (line: string) => {
  const last = (re: RegExp) => [...line.matchAll(re)].pop()?.[1] ?? "";
  return {
    nice: last(/(?<![A-Za-z])[Nn]\s?(\d{3,4})(?!\d)/g) || last(/[Nn]\s?(\d{3,4})(?!\d)/g),
    kcb: last(/(?<![A-Za-z])[Kk]\s?(\d{3,4})(?!\d)/g) || last(/[Kk]\s?(\d{3,4})(?!\d)/g),
  };
};

export interface ProviderInfo {
  rrn: string;
  phone: string;
  carrier: string;
  nice: string;
  kcb: string;
}
/** 담보제공자의 주민번호·연락처·통신사·점수: 그 이름으로 시작하는 줄("담제 김영희 010-…"도)에서 읽음. 여러 명이면 값 앞에 이름을 붙임 */
export function providerInfo(body: string, provider: string): ProviderInfo {
  const names = provider.split(/[,/·]/).map((s) => s.trim()).filter(Boolean);
  const all = body.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const end = all.findIndex((l) => ROSTER_MARK.test(l));
  const lines = end >= 0 ? all.slice(0, end) : all;
  const people = names.map((name) => {
    const mine = lines
      .map((l) => l.replace(/^\[?[^\]\s]{1,20}\]\s*/, "").replace(/^(?:담제|담보\s*제공자|공담)\s*[:：]?\s+/, ""))
      .filter((l) => l.startsWith(name) && !/^[가-힣]/.test(l.slice(name.length)));
    const h = empty();
    const head = mine.find((l) => personLine(l) === name);
    if (head) parseHeader(head, h);
    const call = mine.find((l) => phoneOf(l)) ?? "";
    return { name, rrn: h.rrn, phone: phoneOf(call), carrier: call && carrierOf(call), ...scoresOf(mine.find((l) => /[NnKk]\s?\d{3,4}(?!\d)/.test(l)) ?? "") };
  });
  const join = (k: keyof ProviderInfo) =>
    people.length === 1 ? people[0][k] : people.filter((x) => x[k]).map((x) => `${x.name} ${x[k]}`).join(", ");
  return { rrn: join("rrn"), phone: join("phone"), carrier: join("carrier"), nice: join("nice"), kcb: join("kcb") };
}

/** 고객관리 엑셀에서 옮긴 칸이 시작되는 줄 (roster.ts). 여기부터는 풀어 쓴 글이라 메모 정보로 읽지 않음 */
export const ROSTER_MARK = /^\* 고객관리 엑셀(?: \||\s*$)/;

/** base = 이 메모를 적은 때 (연도 없는 "12/16"의 연도를 정할 때 씀. 옛 메모가 아니면 지금) */
export function parseNote(body: string, base = new Date()): Parsed {
  const p = empty();
  const lines = body.replace(/\r/g, "").split("\n");
  const roster = lines.findIndex((l) => ROSTER_MARK.test(l));
  if (roster >= 0) lines.length = roster;
  const firstIdx = lines.findIndex((l) => l.trim());
  if (firstIdx < 0) return p;
  parseHeader(lines[firstIdx], p);
  // 바로 아래 줄들: 담보제공자·공유자 (예 "김영희 (소유자) 660321-2****** 공동소유")
  let startIdx = firstIdx + 1;
  for (let j = firstIdx + 1; j < lines.length; j++) {
    const who = personLine(lines[j]);
    if (!who) break;
    if (who !== p.name && !p.providers.includes(who)) p.providers.push(who);
    startIdx = j + 1;
  }
  if (lines.length === firstIdx + 1) p.isCustomer = !!p.name && !!(p.tag || p.role || p.rrn || p.partner || p.referrer);

  const picked: ParsedQuote[] = []; // ▣ 표시한 최종 한도
  let lender = ""; // 지금 읽고 있는 "금융사>" 묶음
  let lastLender = ""; // 마지막으로 나온 금융사 (빈 줄 뒤에 적은 감액승인 줄에 붙임)
  let seenLender = false;
  let afterKb = false;
  let lastYear: number | null = null; // 메모에서 마지막으로 본 연도 (연도 없는 날짜에 붙임)
  let phoneIdx = -1; // 전화 줄 위치 (바로 다음 줄이 소개자)
  let ownPhone = false; // 고객 이름으로 시작하는 전화 줄에서 읽었는지
  let loose: string[] = []; // 전화 줄 밖에 적은 NICE·KCB 점수
  const loans: string[] = [];
  const checkHits: Record<string, { done: boolean[]; notes: string[] }> = {};

  for (let i = startIdx; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) {
      lender = "";
      continue;
    }
    if (/^[ㅡ\-─—=_@■]{5,}$/.test(line)) continue;

    // 감액승인: 그 금융사의 실제 진행 한도이므로 처음 한도보다 앞에 둠
    const red = reducedPart(line);
    if (red && lastLender) {
      const l = lender || lastLender;
      const q: ParsedQuote = { ...readQuote(red, l, i), reduced: true };
      if (!q.limit_amt) {
        // LTV 없이 금액만: "감액승인 > 5,000 / 8.86%"
        q.limit_amt = red.match(/^감액\s*(?:승인)?[\s>:]*(?:선순위|후순위)?\s*(\d[\d,]{2,})(?![\d,.\-/년]|\s*%)/)?.[1] ?? "";
        if (q.limit_amt) {
          q.rate ||= q.ltv;
          q.ltv = "";
        }
      }
      if (q.limit_amt) {
        const at = p.quotes.findIndex((x) => x.lender === l);
        p.quotes.splice(at < 0 ? p.quotes.length : at, 0, q);
        // □·▣ 줄과 날짜 줄은 아래에서 할 일·이력으로도 그대로 셈
        if (!DONE_MARKS.includes(line[0]) && !TODO_MARKS.includes(line[0]) && !/^\d/.test(line)) continue;
      }
    }

    // "▣ 2순위 80% 4,900 / 9.05%": 금융사 묶음 안에서는 표시가 있어도 할 일이 아니라 한도. ▣ = 진행하는 최종 한도 (12-22 숨형)
    if (lender && !red && QUOTE_LINE.test(line)) {
      const q = readQuote(line, lender, i);
      if (DONE_MARKS.includes(line[0])) picked.push(q);
      p.quotes.push(q);
      continue;
    }

    // 한 줄에 금융사와 한도를 같이 쓴 줄: "□ OK저축 : 4순위 65%이하 9,900 / 7.83%"
    const oneM = red ? null : line.match(INLINE_QUOTE);
    const one = oneM && !notLender(oneM[1]) ? oneM : null;
    if (one) {
      lender = lastLender = one[1].trim();
      seenLender = true;
      if (!p.lender) p.lender = lender;
      const q = readQuote(one[2], lender, i);
      if (DONE_MARKS.includes(line[0])) picked.push(q);
      p.quotes.push(q);
      continue;
    }

    // 전화 줄이 아닌 곳에 따로 쓴 신용점수: "□ 화물실사업자 / N755 k691" (전화 줄에 점수가 있으면 그것이 먼저)
    const nk = line.match(/(?<![A-Za-z])[Nn]\s?(\d{3})(?!\d)[\s/,]*[Kk]\s?(\d{3})(?!\d)/);
    if (nk && !/01[016789][\s-]?\d{3,4}[\s-]?\d{4}/.test(line)) loose = [nk[1], nk[2]];

    // 체크리스트 줄
    const mark = line[0];
    if (DONE_MARKS.includes(mark) || TODO_MARKS.includes(mark)) {
      const done = DONE_MARKS.includes(mark);
      const text = line.slice(1).trim();
      if (!done) p.todo++;
      // "□ 이래퍼 팀장 소개": 표시가 있어도 '소개'로 끝나면 소개자 ("소개비 입금", "소개자 확인" 같은 할 일은 아님)
      const intro = text.match(/^([가-힣][가-힣A-Za-z ·]{0,19}?)\s*소개$/);
      if (intro && !p.referrer) p.referrer = intro[1].trim();
      for (const [item, re] of CHECK_KEYWORDS) {
        if (re.test(text)) {
          checkHits[item] ??= { done: [], notes: [] };
          checkHits[item].done.push(done);
          checkHits[item].notes.push(text);
        }
      }
      continue;
    }

    // 날짜로 시작하는 줄 = 접수 이력
    const dateM = line.match(/^(\d{2,4}[.\-/]\d{1,2}[.\-/]\d{1,2})\s*(.*)$/);
    const mdM = !dateM ? line.match(/^(\d{1,2})\/(\d{1,2})(?![\d/]|\s*층)\s*(.*)$/) : null;
    const date: string = dateM ? normDate(dateM[1]) : mdM ? mdDate(+mdM[1], +mdM[2], lastYear, base) : "";
    if (date && (dateM || (mdM && /\S/.test(mdM[3])))) {
      if (dateM) lastYear = +date.slice(0, 4);
      const rest = dateM ? dateM[2] : mdM![3];
      const text = rest.replace(/\s*>\s*$/, "").trim();
      p.history.push({ date, text });
      if (/접수/.test(text) && date > p.received_at) p.received_at = date;
      continue;
    }

    // 금융사 묶음 시작: "BNK캐피탈>". 뒤에 설명을 붙인 "BNK캐피탈>하한가적용"이나 상품을 붙인 "iM캐피탈 (아파트론)>"은 바로 아래가 한도 줄일 때만
    const lenderHit =
      line.match(/^([가-힣A-Za-z0-9 ]{1,20})\s*>\s*$/) ??
      (QUOTE_LINE.test((lines[i + 1] ?? "").trim()) ? line.match(/^([가-힣A-Za-z0-9 ]{1,20})\s*(?:\([^)]*\)\s*)?>[^>%]*$/) : null);
    const lenderM = lenderHit && !notLender(lenderHit[1]) ? lenderHit : null;
    if (lenderM && /^기존?\s*대출$/.test(lenderM[1].trim())) {
      // "기대출>" 묶음은 한도가 아니라 기존 대출
      lender = "";
      continue;
    }
    if (lenderM) {
      lender = lastLender = lenderM[1].trim();
      seenLender = true;
      if (!p.lender) p.lender = lender; // 첫 한도의 금융사 (진행 금융사는 lender.ts pickLender에서 정함)
      continue;
    }

    // 한도 줄: "후순위 82% 36,900 / 가용 5,100 / 8.88%"
    if (lender && /\d\s*%/.test(line)) {
      p.quotes.push(readQuote(line, lender, i));
      continue;
    }

    // 전화 / 통신사 / 신용점수
    const phoneM = line.match(/01[016789][\s-]?\d{3,4}[\s-]?\d{4}/);
    // 다른 사람(사위·배우자) 전화가 먼저 나와도 고객 이름으로 시작하는 줄의 전화를 씀
    const own = !!p.name && line.startsWith(p.name);
    if (phoneM && !p.addr_jibun) phoneIdx = i;
    if (phoneM && (!p.phone || (own && !ownPhone && !p.addr_jibun))) {
      ownPhone = own;
      p.phone = phoneOf(line);
      p.carrier = carrierOf(line);
      Object.assign(p, scoresOf(line));
      p.grade = ([...line.matchAll(/(\d{1,2}\s?등급)/g)].pop()?.[1] ?? "").replace(/\s/g, "");
      phoneIdx = i;
      continue;
    }

    // 전화 바로 다음 줄에 이름만 쓴 줄 = 소개자 (예: "이래퍼 팀장")
    if (i === phoneIdx + 1 && !p.referrer && /^[가-힣][가-힣A-Za-z ·]{0,19}$/.test(line) && !/소개/.test(line)) {
      p.referrer = line;
      continue;
    }

    // 소개자
    if (/소개/.test(line) && !p.referrer) {
      p.referrer = line.replace(/^[*\-·\s]+/, "").replace(/\s*소개.*$/, "").trim();
      continue;
    }

    // KB 시세 / 면적 / 세대수
    if (/^KB/i.test(line)) {
      p.kb_price = line.match(/^KB\S*\s*([\d,]+)/i)?.[1] ?? "";
      p.area = line.match(/([\d.]+)\s*(㎡|m2|평)/)?.[0]?.replace(/\s/g, "") ?? "";
      p.households = line.match(/([\d,]+)\s*세대/)?.[1] ?? "";
      afterKb = true;
      // 바로 아래 줄 "3/15층 1,100세대 아파트 (10년차)"
      const next = (lines[i + 1] ?? "").trim();
      if (/세대|년차|\d+\s*\/\s*\d+\s*층/.test(next) && !/^[가-힣A-Za-z][가-힣A-Za-z0-9]*\s+[\d,]{3,}\s*(\/|$)/.test(next)) {
        if (!p.households) p.households = next.match(/([\d,]+)\s*세대/)?.[1] ?? "";
        p.built_year = next.match(/(\d{1,2})\s*년차/)?.[0]?.replace(/\s/g, "") ?? "";
        i++;
      }
      continue;
    }

    // 주소
    if (!p.addr_jibun && /(특별시|광역시|특별자치|[가-힣]+도\s|[가-힣]+시\s)/.test(line) && /(구|군|시|읍|면|동)\s/.test(line)) {
      p.addr_jibun = line;
      const next = (lines[i + 1] ?? "").trim();
      if (/[가-힣0-9]+(로|길)\s*\d+/.test(next)) {
        p.addr_road = next;
        i++;
      }
      continue;
    }
    if (p.addr_jibun && !p.addr_road && /^[가-힣0-9]+(로|길)\s*\d+/.test(line)) {
      p.addr_road = line;
      continue;
    }

    // 기존 대출: KB줄 뒤, 금융사 묶음 앞에서 "금융사 금액" 모양
    if (afterKb && !seenLender && /^[가-힣A-Za-z][가-힣A-Za-z0-9]*\s+[\d,]{3,}/.test(line)) {
      loans.push(line);
      continue;
    }
  }

  p.referrer = wrapperName(p.referrer);
  if (loose.length && !p.nice && !p.kcb) [p.nice, p.kcb] = loose;
  p.existing_loans = loans.join("\n");
  p.isCustomer = !!p.name && !!(p.tag || p.role || p.rrn || p.partner || p.referrer || p.phone);
  for (const [item, h] of Object.entries(checkHits)) {
    p.checks[item] = { done: h.done.every(Boolean), note: h.notes.join(" / ") };
  }
  // ▣ 한도를 맨 앞으로 (맨 앞 = 진행금액). 같은 금융사의 감액승인 금액이 있으면 그것이 더 나중에 정해진 금액이라 먼저
  if (picked.length) {
    const cut = p.quotes.filter((q) => q.reduced && picked.some((x) => x.lender === q.lender));
    p.quotes = [...cut, ...picked, ...p.quotes.filter((q) => !cut.includes(q) && !picked.includes(q))];
  }
  return p;
}

/** 메모 첫 줄 (목록에 보여 줄 제목) */
export function firstLine(body: string): string {
  return (body.replace(/\r/g, "").split("\n").find((l) => l.trim()) ?? "").trim();
}
