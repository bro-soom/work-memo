/* 피드백 복사 문구 (12-22 숨형 한도 안내 → 12-29 숨형: 신조결과·심사접수·심사결과·기표완료, 설정에서 바꿔 쓰기)
   한도 줄이 있는 메모면 직접·중개·자건 모두 만듦(12-29 숨형). {금융사}는 그 한도 줄의 금융사.
   문구 안의 {이름표}는 메모에서 읽은 값으로 바뀜 (설정 → 피드백 문구) */
import type { AliasMap } from "./lender";
import { normLender } from "./lender";
import { parseNote } from "./parse";
import { headName } from "./report";
import { getSetting, setSetting } from "./db";

export type FeedbackKey = "credit" | "submit" | "approve" | "funded";

export const FEEDBACKS: { key: FeedbackKey; label: string; tpl: string }[] = [
  { key: "credit", label: "신조결과", tpl: "{금융사}>\n\n{고객} 님 {점수}\n{한도줄}\n예상됩니다. 안내드릴까요?" },
  { key: "submit", label: "심사접수", tpl: "{금융사}>\n\n{고객} 님 {한도} 심사접수완료. 결과나오면 말씀드리겠습니다." },
  { key: "approve", label: "심사결과", tpl: "{금융사}>\n\n{고객} 님 {한도} 승인. 자서서류 안내 및 자서일정 조율 할까요?" },
  { key: "funded", label: "기표완료", tpl: "{금융사}>\n\n{고객} 님 {한도} 기표완료. 감사합니다." },
];

/** 설정 화면 안내용: 쓸 수 있는 이름표 */
export const FEEDBACK_TAGS: [string, string][] = [
  ["{금융사}", "한도 줄의 금융사 (예: BNK)"],
  ["{고객}", "차주(담보제공자). 담보제공자가 없으면 차주만"],
  ["{차주}", "차주 이름"],
  ["{담보제공자}", "담보제공자 이름"],
  ["{점수}", "N779 K776 4등급"],
  ["{한도}", "진행 한도 줄 그대로 예) 후순위 74%이하 5,000 / 7.4% (▣ 표시 우선. 심사결과·기표완료는 감액승인이 있으면 그 줄)"],
  ["{금액}", "그 한도 줄의 금액만 예) 5,000"],
  ["{금리}", "그 한도 줄의 최종 금리 ({한도}에 이미 들어 있으면 비움)"],
  ["{한도줄}", "메모에 적은 한도 줄 그대로 (여러 줄)"],
];

const SET_KEY = "feedback_tpl";

/** 설정에 저장한 문구 (없으면 기본 문구) */
export async function loadFeedbacks(): Promise<Record<FeedbackKey, string>> {
  let saved: Partial<Record<FeedbackKey, string>> = {};
  try {
    saved = JSON.parse((await getSetting(SET_KEY)) || "{}");
  } catch {
    /* 깨졌으면 기본 문구 */
  }
  return Object.fromEntries(FEEDBACKS.map((f) => [f.key, saved[f.key]?.trim() ? saved[f.key]! : f.tpl])) as Record<FeedbackKey, string>;
}

export async function saveFeedbacks(v: Partial<Record<FeedbackKey, string>>): Promise<void> {
  // 기본 문구와 같은 것은 저장하지 않음 → 나중에 기본 문구를 고치면 따라감
  const out = Object.fromEntries(FEEDBACKS.filter((f) => v[f.key] && v[f.key]!.trim() !== f.tpl).map((f) => [f.key, v[f.key]]));
  await setSetting(SET_KEY, JSON.stringify(out));
}

const NAME_KEY = "feedback_names";

/** 단추 이름 (12-29 숨형: 설정에서 바꿈). 비우면 기본 이름 */
export async function loadFeedbackNames(): Promise<Record<FeedbackKey, string>> {
  let saved: Partial<Record<FeedbackKey, string>> = {};
  try {
    saved = JSON.parse((await getSetting(NAME_KEY)) || "{}");
  } catch {
    /* 깨졌으면 기본 이름 */
  }
  return Object.fromEntries(FEEDBACKS.map((f) => [f.key, saved[f.key]?.trim() || f.label])) as Record<FeedbackKey, string>;
}

export async function saveFeedbackNames(v: Partial<Record<FeedbackKey, string>>): Promise<void> {
  const out = Object.fromEntries(FEEDBACKS.filter((f) => v[f.key]?.trim() && v[f.key]!.trim() !== f.label).map((f) => [f.key, v[f.key]!.trim()]));
  await setSetting(NAME_KEY, JSON.stringify(out));
}

/** 한도 줄에서 앞에 붙은 ▣·□, "감액승인 >", "OK저축 :" 같은 머리를 떼고 "후순위 74%이하 5,000 / 7.4%"만 */
export function limitLine(raw: string): string {
  const t = raw.trim();
  const at = t.search(/(?:선순위|후순위|[1-9]\s*순위)/);
  return (at >= 0 ? t.slice(at) : t.replace(/^[▣■☑✔✅□☐]\s*/, "").replace(/^.*?감액(?:승인)?\s*>+\s*/, "")).trim();
}

/** 메모 하나에서 문구 넷을 한 번에 만듦. 만들 수 없는 것은 "" */
export function feedbackTexts(body: string, _color: string, _created: string, aliases: AliasMap, tpls: Record<FeedbackKey, string>): Record<FeedbackKey, string> {
  const none = { credit: "", submit: "", approve: "", funded: "" };
  const p = parseNote(body);
  if (!p.name) return none;
  // 12-29 숨형: 중개·자건 메모도 메모에 적힌 한도로 만듦 (금융사도 그 한도 줄의 금융사)
  const mine = p.quotes.filter((q) => q.raw);
  // 심사 전 문구(신조결과·심사접수)는 감액승인 줄을 뺌. p.quotes는 감액승인·▣ 표시가 앞에 오도록 정리돼 있음
  const before = mine.filter((q) => !q.reduced);
  if (!before.length && !mine.length) return none;
  const first = before[0] ?? mine[0];
  const lender = normLender(first.lender, aliases);
  const lines = before
    .filter((q) => normLender(q.lender, aliases) === lender)
    .sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    .map((q) => q.raw!);
  const providers = p.providers.filter((x) => x && x !== p.name);
  const base: Record<string, string> = {
    금융사: headName(lender),
    고객: providers.length ? `${p.name}(${providers.join(", ")})` : p.name,
    차주: p.name,
    담보제공자: providers.join(", "),
    점수: [p.nice && `N${p.nice}`, p.kcb && `K${p.kcb}`, p.grade].filter(Boolean).join(" "),
    한도줄: [...new Set(lines)].join("\n"),
  };
  const fill = (tpl: string, q: (typeof mine)[number] | undefined) => {
    if (!q) return "";
    // 12-31 숨형: 한도 = 금액만이 아니라 메모에 쓴 한도 줄 그대로 ("후순위 74%이하 5,000 / 7.4%")
    const line = limitLine(q.raw ?? "") || q.limit_amt;
    const v: Record<string, string> = { ...base, 한도: line, 금액: q.limit_amt, 금리: q.rate && line.includes(q.rate) ? "" : q.rate };
    return (
      tpl
        .replace(/\{([^{}]+)\}/g, (all, k: string) => (k in v ? v[k] : all))
        // 비어 있는 값 때문에 생긴 겹친 띄어쓰기·줄 끝 띄어쓰기 정리
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .trim()
    );
  };
  return {
    credit: lines.length ? fill(tpls.credit, before[0]) : "",
    submit: fill(tpls.submit, before[0]),
    approve: fill(tpls.approve, mine[0]),
    funded: fill(tpls.funded, mine[0]),
  };
}
