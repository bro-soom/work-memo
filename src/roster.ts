/* 고객관리 엑셀 옮기기 (숨형 12-24): 엑셀을 메모장 형식(.txt)으로 바꾼 파일을 '메모장 가져오기'로 읽을 때 쓰는 규칙.
 * - 고객 글 맨 아래 "* 고객관리 엑셀 | 접수일 25.08.19 | …" 줄부터가 엑셀 칸 내용, 그 아래가 특이사항
 * - 이미 프로그램에 있는 고객은 메모·고객 정보를 건드리지 않고 고객 화면 '특이사항' 칸에만 덧붙임
 * - 엑셀에는 전화번호가 거의 없어 이름으로 찾음. 접수일·접수자·담보제공자·번호 중 하나라도 맞으면 자동으로 고르고,
 *   이름만 같으면 숨형이 고를 때까지 넣지 않음 (동명이인에게 잘못 붙지 않게) */
import { getDb } from "./db";
import { ROSTER_MARK, normDate } from "./parse";
import type { Parsed } from "./parse";
import type { Customer } from "./types";

const DIVIDER = /^\s*ㅡ{5,}\s*$/;

export interface Roster {
  /** 엑셀 칸 아닌 메모 부분 (머리줄·셀 메모) */
  memo: string;
  /** "* 고객관리 엑셀" 줄부터 끝까지 */
  info: string;
  /** 특이사항·비고만 */
  remark: string;
  /** 엑셀 칸 이름 → 값 */
  cell: (name: string) => string;
}

export function readRoster(text: string): Roster | null {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => ROSTER_MARK.test(l));
  if (at < 0) return null;
  let end = at;
  while (end > 0 && (!lines[end - 1].trim() || DIVIDER.test(lines[end - 1]))) end--;
  const cells = lines[at].split(" | ").slice(1);
  return {
    memo: lines.slice(0, end).join("\n"),
    info: lines.slice(at).join("\n"),
    remark: lines
      .slice(at + 1)
      .join("\n")
      .replace(/^\* 특이사항 : /, "")
      .trim(),
    cell: (name) => cells.find((c) => c.startsWith(name + " "))?.slice(name.length + 1).trim() ?? "",
  };
}

/** 엑셀 날짜 칸 → YYYY-MM-DD */
export const cellDate = (r: Roster, name: string): string => normDate(r.cell(name));

const NOT_LENDER = /^-?$|컷오프|안\s*함|불가|미달|과다|상담|피드백/;
const NOT_FUNDED = /진행\s*(?:안|못|x(?![a-z])|불가|요청|피드백|의사)|컷오프|거래처에서|바이바이|취소/i;
/** '기표금융사'가 적혀 있고 진행 못 했다는 말이 없으면 기표한 고객 */
export const isFunded = (r: Roster): boolean => !NOT_LENDER.test(r.cell("기표금융사")) && !NOT_FUNDED.test(r.remark);
/** 특이사항에 적힌 마지막 기표일 ("25.03.06 기표"), 없으면 "" */
export const remarkFunded = (r: Roster): string =>
  [...r.remark.matchAll(/(?<!\d)(\d{2}\.\d{1,2}\.\d{1,2})\s*기표(?!\s*예정)/g)].map((m) => normDate(m[1])).sort().pop() ?? "";

/** 새 고객에게만 넣는 '메모 밖 정보' */
export function rosterFields(r: Roster): Partial<Customer> {
  return {
    relation: r.cell("구분").replace(/\?$/, ""),
    reaction: Number(r.cell("반응도")) || 0,
    ch_sms: r.cell("문자") ? 1 : 0,
    ch_kakao: r.cell("카톡") ? 1 : 0,
    last_contact: cellDate(r, "마지막 연락"),
  };
}

/* ---------- 이미 있는 고객 찾기 ---------- */

type Row = Pick<Customer, "id" | "name" | "provider" | "phone" | "rrn" | "partner" | "wrapper" | "received_at" | "remark"> & { notes: string };
export interface Candidate {
  id: number;
  label: string;
  /** 이름 말고 맞는 것 (예: 접수일, 접수자) */
  same: string[];
}
export interface Match {
  list: Candidate[];
  /** 자동으로 고른 고객 (없으면 숨형이 골라야 함) */
  auto: number | null;
}

const digits = (s: string) => s.replace(/\D/g, "");

export async function rosterRows(): Promise<Row[]> {
  const rows = await getDb().select<Row[]>("SELECT id, name, provider, phone, rrn, partner, wrapper, received_at, remark, '' AS notes FROM customers ORDER BY id DESC");
  const by = new Map(rows.map((r) => [r.id, r]));
  for (const n of await getDb().select<{ customer_id: number; body: string }[]>("SELECT customer_id, body FROM notes WHERE customer_id IS NOT NULL")) {
    const r = by.get(n.customer_id);
    if (r) r.notes += n.body + "\n";
  }
  return rows;
}

export function matchRoster(r: Roster, p: Parsed, rows: Row[]): Match {
  const provider = r.cell("담보제공자").match(/^[가-힣]+/)?.[0] ?? p.providers[0] ?? "";
  const received = r.cell("접수일");
  const day = cellDate(r, "접수일");
  const partners = r.cell("접수자").split(/\s*\/\s*/).map((v) => v.split(" ")[0]).filter((v) => v.length > 1); // "전접수 25.4월 / 최접수 25.10월"
  const wrapper = r.cell("소개자");
  const phones = [...r.memo.matchAll(/01[016789][\s-]?\d{3,4}[\s-]?\d{4}/g)].map((m) => digits(m[0]));
  const rrns = [...r.memo.matchAll(/\d{6}-\d{7}/g)].map((m) => m[0]);
  const found: (Candidate & { score: number; sameName: boolean })[] = [];
  for (const c of rows) {
    const sameName = c.name === p.name;
    const phone = digits(c.phone).length >= 10 && phones.includes(digits(c.phone));
    const rrn = /^\d{6}-\d{7}$/.test(c.rrn) && rrns.includes(c.rrn);
    // 주상담자(가족) 이름으로 넣어 둔 고객: 차주와 담보제공자가 서로 바뀌어 있음
    const swapped = !!c.provider && (c.provider === p.name || (!!provider && c.name === provider));
    if (!sameName && !phone && !rrn && !swapped) continue;
    // 식별번호 13자리가 둘 다 있는데 다르면 동명이인
    if (sameName && !phone && !rrn && rrns.length && /^\d{6}-\d{7}$/.test(c.rrn)) continue;
    const same: string[] = [];
    if (phone) same.push("전화");
    if (rrn) same.push("식별번호");
    if (day && (c.received_at === day || c.notes.includes(received))) same.push("접수일");
    if (provider && (sameName ? c.provider === provider || c.notes.includes(provider) : swapped && c.name === provider && c.provider === p.name)) same.push("담보제공자");
    if (partners.some((v) => c.partner === v || c.notes.includes(`(${v}`))) same.push("접수자");
    if (wrapper.length > 1 && (c.wrapper.includes(wrapper) || c.notes.includes(wrapper))) same.push("소개자");
    const tail = digits(c.phone).slice(-4);
    const label = [c.name + (c.provider ? `, ${c.provider}` : ""), tail && `☎${tail}`, c.received_at && `접수 ${c.received_at.slice(2).replace(/-/g, ".")}`, c.partner].filter(Boolean).join(" · ");
    const score = same.reduce((s, k) => s + (k === "전화" || k === "식별번호" ? 10 : k === "접수일" || k === "담보제공자" ? 3 : 1), 0);
    found.push({ id: c.id, label, same, score, sameName });
  }
  found.sort((a, b) => b.score - a.score || Number(b.sameName) - Number(a.sameName) || b.id - a.id);
  const [a, b] = found;
  // 이름이 다른 고객은 번호나 접수일·담보제공자까지 맞아야 자동
  const sure = !!a && a.score >= (a.sameName ? 1 : 3) && (!b || b.score < a.score);
  return { list: found.map(({ id, label, same }) => ({ id, label, same })), auto: sure ? a.id : null };
}
