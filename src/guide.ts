/* 직접 진행 건의 한도 안내 문구 (12-22 숨형)
   BNK>

   홍길동 님 N779 K776 4등급
   후순위 88% 22,700 / 가용 7,700 / 8.86%
   예상됩니다. 안내드릴까요? */
import { colorKind, isDirect } from "./lender";
import type { AliasMap } from "./lender";
import { normLender } from "./lender";
import { parseNote } from "./parse";
import { headName } from "./report";

/** 메모에서 안내 문구 만들기. 직접 담당 금융사의 한도 줄이 없거나 중개 색 메모면 "" */
export function guideText(body: string, color: string, created: string, aliases: AliasMap): string {
  if (colorKind(color) === "중개") return "";
  const p = parseNote(body);
  if (!p.name) return "";
  const date = (p.received_at || created).slice(0, 10);
  // 감액승인 줄은 심사 뒤 결과라 뺌. 메모에 적은 순서 그대로
  const mine = p.quotes.filter((q) => q.raw && !q.reduced && isDirect(q.lender, date, aliases));
  if (!mine.length) return "";
  const lender = normLender(mine[0].lender, aliases);
  const lines = mine
    .filter((q) => normLender(q.lender, aliases) === lender)
    .sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    .map((q) => q.raw!);
  const score = [p.nice && `N${p.nice}`, p.kcb && `K${p.kcb}`, p.grade].filter(Boolean).join(" ");
  return `${headName(lender)}>\n\n${p.name} 님${score ? " " + score : ""}\n${[...new Set(lines)].join("\n")}\n예상됩니다. 안내드릴까요?`;
}

/** 심사접수 피드백 문구 (12-29 숨형)
   BNK>

   홍길동 14,000 8.83% 심사접수완료. 결과나오면 말씀드리겠습니다.
   한도 = 진행 한도(▣ 표시 우선, 감액승인은 심사 뒤라 뺌), 금리 = 그 줄의 최종 금리. 직접 담당 금융사 줄이 없으면 "" */
export function feedbackText(body: string, color: string, created: string, aliases: AliasMap): string {
  if (colorKind(color) === "중개") return "";
  const p = parseNote(body);
  if (!p.name) return "";
  const date = (p.received_at || created).slice(0, 10);
  const q = p.quotes.find((x) => !x.reduced && isDirect(x.lender, date, aliases));
  if (!q || !q.limit_amt) return "";
  const parts = [p.name, q.limit_amt, q.rate].filter(Boolean).join(" ");
  return `${headName(normLender(q.lender, aliases))}>\n\n${parts} 심사접수완료. 결과나오면 말씀드리겠습니다.`;
}
