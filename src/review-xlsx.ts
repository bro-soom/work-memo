/* 심사의뢰서 엑셀: 숨형 PC의 양식 파일을 읽어 고객 값만 바꾼 새 엑셀을 만듦 (12-28 숨형)
   - 양식의 서식·그림·수식은 그대로 두고 칸 값만 바꿈. 양식 파일 자체는 고치지 않음
   - 양식에 남아 있던 다른 고객의 글(주민번호 등)은 숨은 글자 목록에서도 지움 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { num } from "./review";
import type { Review } from "./review";
import type { BnkTable } from "./bnkrate";

type Files = Record<string, Uint8Array>;
export interface RateCol {
  /** LTV (%) */
  ltv: number;
  /** 급지 (82%만 1·2급지로 나뉨) */
  zone: string;
  /** 1~4등급 / 5~7등급 금리. 엑셀에 저장된 글자 그대로 (양식의 비교 수식과 정확히 맞게) */
  low: string;
  high: string;
}
export interface Form {
  files: Files;
  sheet: string;
  rates: RateCol[];
  /** 양식이 연결된 조견표 파일의 후보 자리 (앞의 것부터) */
  linked: string[];
  linkRels: string;
}

const text = (f: Files, name: string) => (f[name] ? strFromU8(f[name]) : "");
const unesc = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

const cellRe = (ref: string) => new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`);

function shared(f: Files): string[] {
  return [...text(f, "xl/sharedStrings.xml").matchAll(/<si\s*\/>|<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...(m[1] ?? "").replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unesc(t[1])).join(""),
  );
}
/** 칸에 보이는 값 (수식이면 저장돼 있던 결과) */
function valueOf(sheetXml: string, strings: string[], ref: string): string {
  const m = sheetXml.match(cellRe(ref));
  if (!m) return "";
  const v = m[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
  if (/ t="s"/.test(m[1])) return strings[+v] ?? "";
  return v ? unesc(v) : [...(m[2] ?? "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unesc(t[1])).join("");
}
const relsOf = (s: string) =>
  new Map([...s.matchAll(/<Relationship\s[^>]*>/g)].map((m) => [m[0].match(/\sId="([^"]*)"/)?.[1] ?? "", unesc(m[0].match(/\sTarget="([^"]*)"/)?.[1] ?? "")]));

/** 시트 이름 → 파일 자리. 이름을 안 주면 첫 시트 */
function sheetPath(f: Files, name?: string): string {
  const all = [...text(f, "xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].map((m) => m[0]);
  const tag = name === undefined ? all[0] : all.find((t) => unesc(t.match(/\sname="([^"]*)"/)?.[1] ?? "") === name);
  const target = relsOf(text(f, "xl/_rels/workbook.xml.rels")).get(tag?.match(/r:id="([^"]*)"/)?.[1] ?? "") ?? "";
  return target ? (target.startsWith("/") ? target.slice(1) : "xl/" + target) : "";
}

const COLS = ["AG", "AH", "AI", "AJ", "AK", "AL"];
/** 양식이 맞는지 볼 칸 이름 */
const LABELS: [string, string][] = [["B12", "대출신청인"], ["B15", "신청금액"], ["B18", "성명"], ["B24", "소재지주소"], ["M27", "임대차보증금"], ["B31", "대환금융기관"], ["B35", "심사참고사항"]];

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** formPath = 양식 파일 자리 (조견표를 찾는 기준) */
export function openForm(bytes: Uint8Array, formPath: string): Form {
  let files: Files;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("엑셀 양식을 열 수 없습니다. 암호가 없는 .xlsx 파일인지 확인해 주세요");
  }
  const sheet = sheetPath(files);
  const s = text(files, sheet);
  const strings = shared(files);
  const bad = LABELS.filter(([ref, label]) => valueOf(s, strings, ref).replace(/\s/g, "") !== label);
  if (bad.length) throw new Error(`BNK 심사의뢰서 양식이 아니거나 칸 자리가 바뀌었습니다 (${bad.map(([r, l]) => `${r} ${l}`).join(", ")})`);
  const rates = COLS.map((col): RateCol => {
    const head = valueOf(s, strings, col + "5");
    return { ltv: Number(head.match(/(\d+)\s*%/)?.[1]) || 0, zone: head.match(/(\d)\s*급지/)?.[1] ?? "", low: valueOf(s, strings, col + "7"), high: valueOf(s, strings, col + "11") };
  });

  // 금리표가 연결된 다른 엑셀(조견표) 자리
  const linkRels = Object.keys(files).find((k) => /^xl\/externalLinks\/_rels\/.*\.rels$/.test(k)) ?? "";
  const dir = formPath.replace(/[\\/][^\\/]*$/, "");
  const sep = formPath.includes("\\") ? "\\" : "/";
  const linked = [...relsOf(text(files, linkRels)).values()]
    .map((t) => decode(t))
    .map((t) => (/^file:\/*/i.test(t) ? t.replace(/^file:\/*/i, sep === "/" ? "/" : "") : /^(?:[A-Za-z]:|\\\\)/.test(t) ? t : `${dir}/${t}`))
    .map((t) => t.replace(/[\\/]+/g, sep));
  // 같은 폴더 기준 자리를 먼저 (양식과 함께 옮겼을 수 있음)
  linked.sort((a, b) => Number(b.startsWith(dir)) - Number(a.startsWith(dir)));
  return { files, sheet, rates, linked: [...new Set(linked)], linkRels };
}

/** 조견표 파일에서 지금 금리를 바로 읽음 (양식에 저장된 금리는 양식을 마지막으로 연 때의 것) */
export function freshRates(form: Form, bytes: Uint8Array): RateCol[] {
  const src = unzipSync(bytes, { filter: (x) => /^xl\/(?:workbook\.xml|_rels\/|sharedStrings\.xml|worksheets\/[^/]+\.xml$)/.test(x.name) });
  const strings = shared(src);
  const s = text(form.files, form.sheet);
  const cache = new Map<string, string>();
  const read = (ref: string): string => {
    const f = unesc(s.match(cellRe(ref))?.[2]?.match(/<f>([\s\S]*?)<\/f>/)?.[1] ?? "").match(/^'?\[\d+\]([^']+)'?!\$?([A-Z]+)\$?(\d+)$/);
    if (!f) throw new Error("금리표 수식을 읽지 못했습니다");
    if (!cache.has(f[1])) cache.set(f[1], text(src, sheetPath(src, f[1])));
    const v = valueOf(cache.get(f[1])!, strings, f[2] + f[3]);
    if (!(Number(v) > 0 && Number(v) < 1)) throw new Error("조견표에 금리가 없습니다");
    return v;
  };
  const cols = form.rates.map((r, i) => ({ ...r, low: read(COLS[i] + "7"), high: read(COLS[i] + "11") }));
  // 칸의 LTV는 양식 제목이 아니라 조견표를 따름: 27년 1월부터 82%의 1·2급지 구분이 없어지고 그 칸이 85%가 됨 (12-31 숨형)
  let t: BnkTable;
  try {
    t = readBnkTable(bytes);
  } catch {
    return cols;
  }
  const same = (a: string, b?: number) => b !== undefined && Math.abs(Number(a) - b) < 1e-9;
  if (t.ltv.length !== cols.length || !cols.every((c, i) => same(c.low, t.grades[0].rate[i]) && same(c.high, t.grades[4].rate[i]))) return cols;
  return cols.map((c, i) => ({ ...c, ltv: t.ltv[i], zone: t.ltv.filter((x) => x === t.ltv[i]).length > 1 ? c.zone : "" }));
}

/** BNK 조견표 엑셀에서 등급 기준 점수·LTV별 금리 읽기 (12-31). 칸 자리가 조금 바뀌어도 "구간 … LTV 74% …" 줄을 찾아 읽음.
 *  숨형이 직접 고치는 "내부조견 (배포용)" 시트만 봄 (12-31 숨형). 다른 시트에는 옛 LTV 제목이 남아 있음 */
export function readBnkTable(bytes: Uint8Array): BnkTable {
  let f: Files;
  try {
    f = unzipSync(bytes, { filter: (x) => /^xl\/(?:workbook\.xml|_rels\/|sharedStrings\.xml|worksheets\/[^/]+\.xml$)/.test(x.name) });
  } catch {
    throw new Error("조견표 엑셀을 열 수 없습니다");
  }
  const strings = shared(f);
  const names = [...text(f, "xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].map((m) => unesc(m[0].match(/\sname="([^"]*)"/)?.[1] ?? ""));
  for (const name of names.filter((n) => /배포용/.test(n))) {
    const s = text(f, sheetPath(f, name));
    const rows = [...s.matchAll(/<row [^>]*?r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)].map((m) => {
      const cells = [...m[2].matchAll(/<c r="([A-Z]+)\d+"/g)].map((c) => [c[1], valueOf(s, strings, c[1] + m[1]).trim()] as const);
      return new Map(cells.filter((c) => c[1]));
    });
    const h = rows.findIndex((r) => [...r.values()].filter((v) => /^LTV\s*[\d.]+\s*%/.test(v)).length >= 4);
    if (h < 0) continue;
    const cols = [...rows[h]].filter(([, v]) => /^LTV\s*[\d.]+\s*%/.test(v));
    const col = (label: string) => [...(rows[h + 1] ?? [])].find(([, v]) => v === label)?.[0] ?? "";
    const g = [...rows[h]].find(([, v]) => v === "구간" || v === "등급")?.[0] ?? "";
    const [n, k] = [col("NICE"), col("KCB")];
    const grades = rows
      .slice(h + 2, h + 14)
      .map((r) => ({ grade: Number(r.get(g)), nice: Number(r.get(n)), kcb: Number(r.get(k)), rate: cols.map(([c]) => Number(r.get(c))) }))
      .filter((x) => x.grade >= 1 && x.nice > 300 && x.kcb > 300);
    const month = rows.flatMap((r) => [...r.values()]).map((v) => v.match(/(\d{2})년\s*(\d{1,2})월\s*조견/)).find(Boolean);
    const ok = grades.length >= 5 && grades.every((x, i) => x.grade === i + 1 && x.rate.every((v) => v > 0 && v < 0.3) && (!i || (x.nice < grades[i - 1].nice && x.kcb < grades[i - 1].kcb)));
    if (!ok || !month) continue;
    return { month: `20${month[1]}-${month[2].padStart(2, "0")}`, ltv: cols.map(([, v]) => Number(v.match(/([\d.]+)\s*%/)![1])), grades };
  }
  throw new Error('조견표의 "내부조견 (배포용)" 시트에서 적용 달(예: 27년 1월 조견)이나 금리 표를 읽지 못했습니다');
}

/** 이 LTV가 들어가는 칸 (73.3% → 74% 칸). 82%처럼 칸이 둘이면 둘 다.
 *  조견표를 못 읽어 양식의 옛 제목(1·2급지)을 쓸 때는 85%가 88% 칸으로 잘못 가지 않게 똑같은 LTV만 */
const colsFor = (rates: RateCol[], ltv: number) => {
  if (rates.some((r) => r.zone)) return rates.filter((r) => r.ltv === ltv);
  const at = Math.min(...rates.map((r) => r.ltv).filter((x) => x >= ltv));
  return ltv > 0 ? rates.filter((r) => r.ltv === at) : [];
};
/** LTV·등급에 맞는 금리. 급지로 나뉜 옛 조견은 급지까지 맞아야 함. 없으면 "" */
export function rateFor(rates: RateCol[], ltv: number, grade: number, zone: string): string {
  if (!grade || grade > 7) return "";
  const hit = colsFor(rates, ltv);
  const r = hit.length > 1 ? hit.find((x) => x.zone === zone.replace(/\D/g, "")) : hit[0];
  return r ? (grade <= 4 ? r.low : r.high) : "";
}
export const zoneNeeded = (rates: RateCol[], ltv: number) => colsFor(rates, ltv).length > 1;

export interface FormValues extends Omit<Review, "notes" | "memoRate" | "grade"> {
  /** 0.0943처럼 엑셀에 넣을 글자 */
  rate: string;
  source: string;
  bid: string;
  zone: string;
  remark: string;
}

/** 새 엑셀 만들기. linkedPath = 실제로 있는 조견표 자리 (다른 폴더에 저장해도 연동되도록 전체 경로로 적음) */
export function fillForm(form: Form, v: FormValues, linkedPath: string): Uint8Array {
  const files: Files = { ...form.files };
  let s = text(files, form.sheet);
  const put = (ref: string, val: string | number) => {
    if (!cellRe(ref).test(s)) throw new Error(`양식에 ${ref} 칸이 없습니다`);
    s = s.replace(cellRe(ref), (_m, attrs: string) => {
      const a = attrs.replace(/ (?:t|cm|vm)="[^"]*"/g, "");
      if (val === "") return `<c r="${ref}"${a}/>`;
      return typeof val === "number" ? `<c r="${ref}"${a}><v>${val}</v></c>` : `<c r="${ref}"${a} t="inlineStr"><is><t xml:space="preserve">${xml(val)}</t></is></c>`;
    });
  };
  const n = (x: string) => num(x) || "";

  put("F12", v.name);
  put("Q12", v.rrn);
  put("F13", v.phone);
  put("Q13", v.source);
  put("H14", v.rank === "선순위" ? "■" : "□");
  put("L14", v.rank === "후순위" ? "■" : "□");
  put("V14", v.ltv ? num(v.ltv) / 100 : "");
  put("F15", n(v.amount));
  put("V15", "Y");
  const [a, b] = v.providers;
  put("F18", a?.name ?? "");
  put("T18", a?.self ? v.rrn : a?.rrn ?? "");
  put("F20", a?.self ? v.phone : a?.phone ?? "");
  put("F19", b?.name ?? "");
  // 둘째 사람이 차주면 양식 수식이 채우고, 다른 사람이면 직접 넣음
  if (b && !(b.self && b.name === v.name)) {
    put("T19", b.self ? v.rrn : b.rrn);
    put("P20", b.self ? v.phone : b.phone);
  }
  put("F21", v.relation);
  put("W21", "Y");
  put("F24", v.addr);
  put("L25", n(v.kb));
  put("U25", n(v.kbLow));
  put("S27", n(v.deposit));
  put("S28", v.bid);
  put("V28", v.zone ? (/급지/.test(v.zone) ? v.zone : `${v.zone}급지`) : "급지");
  const refis = v.refis.filter((r) => r.lender.trim() || r.principal || r.max);
  put("H31", refis.map((r) => r.lender.trim()).join(", "));
  put("H32", refis.map((r) => (r.max ? `${r.principal} (${r.max})` : r.principal)).join(", "));
  put("B36", v.remark);
  put("B41", "");
  if (v.rate) s = s.replace(cellRe("B41"), (_m, attrs: string) => `<c r="B41"${attrs}><v>${v.rate}</v></c>`);

  // 바뀐 칸을 보는 수식의 옛 결과를 비움 (엑셀이 열면서 다시 계산). 금리표 칸은 연동이 안 될 때를 위해 남김
  s = s.replace(/<c r="([A-Z]+)(\d+)"([^>]*)>([\s\S]*?)<\/c>/g, (m, col: string, _row, attrs: string, inner: string) =>
    /<f[ >]/.test(inner) && !/\[\d+\]/.test(inner) && col.length === 1 ? `<c r="${col}${_row}"${attrs.replace(/ t="[^"]*"/, "")}>${inner.replace(/<v>[\s\S]*?<\/v>/, "")}</c>` : m,
  );
  files[form.sheet] = strToU8(s);

  // 이제 아무 칸도 쓰지 않는 글자(양식에 남은 다른 고객 정보)는 지움
  const used = new Set<number>();
  for (const k of Object.keys(files)) if (/^xl\/worksheets\/[^/]+\.xml$/.test(k)) for (const m of text(files, k).matchAll(/<c [^>]*t="s"[^>]*>\s*<v>(\d+)<\/v>/g)) used.add(+m[1]);
  let i = -1;
  files["xl/sharedStrings.xml"] = strToU8(text(files, "xl/sharedStrings.xml").replace(/<si\s*\/>|<si>[\s\S]*?<\/si>/g, (m) => (used.has(++i) ? m : "<si><t></t></si>")));

  // 계산 순서 기록은 칸이 바뀌면 어긋나므로 빼고(엑셀이 다시 만듦), 열 때 전부 다시 계산하게 함
  delete files["xl/calcChain.xml"];
  const edit = (name: string, f: (t: string) => string) => {
    if (files[name]) files[name] = strToU8(f(text(files, name)));
  };
  edit("[Content_Types].xml", (t) => t.replace(/<Override[^>]*calcChain[^>]*\/>/, ""));
  edit("xl/_rels/workbook.xml.rels", (t) => t.replace(/<Relationship [^>]*calcChain[^>]*\/>/, ""));
  edit("xl/workbook.xml", (t) =>
    t.replace(/<calcPr([^>]*?)\/>/, (_m, a: string) => `<calcPr${a.replace(/ fullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"/>`),
  );
  if (linkedPath && form.linkRels) {
    const url = xml("file:///" + linkedPath.replace(/^\/+/, "").replace(/%/g, "%25").replace(/ /g, "%20").replace(/#/g, "%23"));
    edit(form.linkRels, (t) => t.replace(/(\sTarget=")[^"]*(")/g, (_m, p: string, q: string) => p + url + q));
  }
  return zipSync(files, { level: 6 });
}

