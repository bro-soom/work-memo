// 메모 속 기표·자서 일정 읽기, 요일 고치기, 사후관리(6개월·1년·명절) 계산
// 메모 형식 (숨형):
//   자서: "18(수) 자서 1400 출" / "18일(수) 자서 1800"  (출 = 출장, 없으면 비움)
//   기표: "20 기표" / "20(월) 기표" / "20일(월) 기표"

const DOW = "일월화수목금토";

/** 줄 앞의 체크 표시·기호는 건너뛰고 "날짜(일)(요일) 자서|기표 [시각] [출]"을 찾음 */
const LINE_RE = /^([\s□▣☐■\-·*>]*)(\d{1,2})(일)?\s*(?:\(\s*([월화수목금토일])\s*\))?(\s*)(자서|기표)(?![가-힣])(.*)$/;

export interface SchedEvent {
  kind: "자서" | "기표";
  date: string; // YYYY-MM-DD
  time: string; // "14:00" 또는 ""
  trip: boolean; // 출장
  raw: string; // 메모 원래 줄
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 일(day)만 있는 날짜를 실제 날짜로. 요일이 있으면 그 요일과 맞는 달(지난달·이번 달·다음 달 중 오늘과 가까운 쪽),
 *  그 안에 없으면 지난 1년에서 요일이 맞는 날. 요일이 없으면 오늘보다 15일 넘게 지난 날은 다음 달로 봄 */
export function resolveDay(day: number, dow: string | undefined, base = new Date()): Date | null {
  if (day < 1 || day > 31) return null;
  const y = base.getFullYear();
  const m = base.getMonth();
  const cands: Date[] = [];
  for (const dm of [-1, 0, 1, 2]) {
    const d = new Date(y, m + dm, day);
    if (d.getDate() === day) cands.push(d); // 31일이 없는 달은 뺌
  }
  const t0 = new Date(y, m, base.getDate()).getTime();
  const dist = (d: Date) => Math.abs(d.getTime() - t0);
  if (dow) {
    const hit = cands.filter((d) => DOW[d.getDay()] === dow).sort((a, b) => dist(a) - dist(b));
    if (hit.length && dist(hit[0]) <= 45 * 86400000) return hit[0];
    // 가까운 달에 맞는 요일이 없으면 옛 메모에 남은 줄: 지난 1년에서 요일이 맞는 가장 가까운 날 (12-30 숨형: 새 일정으로 되살아나지 않게)
    for (let dm = -1; dm >= -12; dm--) {
      const d = new Date(y, m + dm, day);
      if (d.getDate() === day && DOW[d.getDay()] === dow) return d;
    }
  }
  const thisMonth = new Date(y, m, day);
  if (thisMonth.getDate() === day && day >= base.getDate() - 15) return thisMonth;
  const next = cands.find((d) => d.getTime() > t0);
  return next ?? null;
}

/** 메모에서 일정 줄 읽기 */
export function parseSchedule(body: string, base = new Date()): SchedEvent[] {
  const out: SchedEvent[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(LINE_RE);
    if (!m) continue;
    const day = Number(m[2]);
    const d = resolveDay(day, m[4], base);
    if (!d) continue;
    const rest = m[7];
    const tm = rest.match(/^\s*(\d{1,2}):?(\d{2})(?!\d)/);
    let time = "";
    if (tm && Number(tm[1]) < 24 && Number(tm[2]) < 60) time = `${tm[1].padStart(2, "0")}:${tm[2]}`;
    const trip = /(^|\s)출(장)?(\s|$)/.test(rest);
    out.push({ kind: m[6] as "자서" | "기표", date: ymd(d), time, trip, raw: line.trim() });
  }
  return out;
}

/** 메모 글자 고치기: 날짜 뒤 '일' 붙이고, 요일이 없거나 틀리면 맞는 요일로.
 *  prev(지난번 저장된 글)에 그대로 있던 줄은 건드리지 않음 (예전에 쓴 일정이 다른 달로 바뀌지 않게) */
export function normalizeScheduleText(body: string, prev = "", base = new Date()): string {
  const old = new Set(prev.split(/\r?\n/));
  return body
    .split(/(\r?\n)/)
    .map((line) => {
      if (old.has(line)) return line;
      const m = line.match(LINE_RE);
      if (!m) return line;
      // 요일이 틀렸을 수 있으므로 요일 없이(오늘 기준) 날짜를 정하고, 요일을 다시 씀
      const d = resolveDay(Number(m[2]), undefined, base);
      if (!d) return line;
      return `${m[1]}${Number(m[2])}일(${DOW[d.getDay()]}) ${m[6]}${m[7]}`;
    })
    .join("");
}

/** "2026-12-18 14:03:00" 같은 저장 시각 → Date (메모를 쓴 때 기준으로 일정 달을 정할 때 씀) */
export function baseOf(s: string | undefined): Date {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
}

/** 2026-12-18 → 18일(금) */
export function dayLabel(s: string): string {
  const [y, m, d] = s.split("-").map(Number);
  return `${d}일(${DOW[new Date(y, m - 1, d).getDay()]})`;
}

/** 2026-12-18 → 12.18(금) */
export function mdLabel(s: string): string {
  const [y, m, d] = s.split("-").map(Number);
  return `${m}.${d}(${DOW[new Date(y, m - 1, d).getDay()]})`;
}

export function addDays(s: string, n: number): string {
  const [y, m, d] = s.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + n));
}

export function addMonths(s: string, n: number): string {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(d, last));
  return ymd(t);
}

/** 명절 (설·추석은 한국천문연구원 계산 기준 양력 날짜) */
const LUNAR: Record<number, [string, string]> = {
  2026: ["2026-02-17", "2026-09-25"],
  2027: ["2027-02-07", "2027-09-15"],
  2028: ["2028-01-27", "2028-10-03"],
  2029: ["2029-02-13", "2029-09-22"],
  2030: ["2030-02-03", "2030-09-12"],
  2031: ["2031-01-23", "2031-10-01"],
};

export type HolidayKind = "새해" | "설" | "추석";

/** 오늘부터 앞으로 days일 안에 있는 명절 (가까운 것 하나) */
export function upcomingHoliday(todayStr: string, days = 14): { kind: HolidayKind; date: string } | null {
  const y = Number(todayStr.slice(0, 4));
  const list: { kind: HolidayKind; date: string }[] = [];
  for (const yy of [y, y + 1]) {
    list.push({ kind: "새해", date: `${yy}-01-01` });
    if (LUNAR[yy]) list.push({ kind: "설", date: LUNAR[yy][0] }, { kind: "추석", date: LUNAR[yy][1] });
  }
  const end = addDays(todayStr, days);
  return list.filter((h) => h.date >= todayStr && h.date <= end).sort((a, b) => (a.date < b.date ? -1 : 1))[0] ?? null;
}

/** 사후관리 문구. {이름} → 고객 이름.
 *  인사만 하지 않고, 고객이 답장할 이유(이자 줄이기·추가 자금·조건 점검)를 앞에 둠 */
export const AFTER_MSGS: Record<string, string[]> = {
  "6개월": [
    "{이름} 대표님, 대출 진행해 드린 지 딱 6개월 됐습니다. 그사이 금리가 꽤 움직여서, 지금 조건이면 이자를 더 줄일 수 있는지 제가 무료로 한번 봐드릴게요. 편하실 때 \"네\"만 보내 주세요.",
    "{이름} 대표님, 6개월 동안 연체 없이 잘 내셨으면 신용점수가 올랐을 수 있어요. 점수가 오르면 금리 낮추는 방법이 생기기도 합니다. 5분이면 확인되니 궁금하시면 연락 주세요.",
    "{이름} 대표님, 대출 6개월 차 점검 연락드려요. 혹시 사업 자금이 더 필요하시거나 다른 대출 이자가 부담되시면, 지금 조건으로 정리할 수 있는지 미리 봐드릴게요.",
    "{이름} 대표님, 요즘 2금융권 금리가 내려간 곳들이 있어서 생각나 연락드렸어요. 대표님 조건도 지금 기준으로 다시 맞춰 볼 수 있습니다. 필요하시면 말씀만 주세요.",
  ],
  "1년": [
    "{이름} 대표님, 대출 받으신 지 1년 됐습니다. 1년이 지나면 갈아타기 조건이 좋아지는 경우가 많아요. 지금 이자에서 얼마나 줄일 수 있는지 제가 먼저 계산해 드릴까요?",
    "{이름} 대표님, 1년 동안 잘 써 주셔서 감사합니다. 그사이 집값과 신용점수가 바뀌었으면 한도나 금리가 달라졌을 수 있어요. 무료로 다시 봐드리니 편하실 때 연락 주세요.",
    "{이름} 대표님, 1년 차 점검 연락드려요. 중도상환수수료 부담이 줄어드는 시점이라 지금이 조건 바꾸기 좋은 때일 수 있습니다. 궁금하시면 \"확인\"이라고만 보내 주세요.",
    "{이름} 대표님, 작년 이맘때 진행했던 대출 기억나시죠? 요즘 비슷한 조건 고객님들이 이자를 꽤 줄이셨어요. 대표님도 해당되는지 5분이면 확인해 드립니다.",
  ],
  새해: [
    "대표님, 올 한 해 정말 감사했습니다. 새해에는 이자 부담은 줄고 사업은 더 잘되시길 바랍니다. 연초에 조건 한번 점검해 드릴 테니 필요하시면 편하게 연락 주세요.",
    "대표님, 새해 복 많이 받으세요! 새해에 새로 바뀌는 대출 조건들이 있어서 대표님께 유리한 게 있으면 먼저 알려 드릴게요. 올해도 잘 부탁드립니다.",
    "대표님, 한 해 마무리 잘하고 계신가요? 연초에는 금융사들이 한도를 새로 열어서 조건이 좋아지는 경우가 많아요. 자금 계획 있으시면 미리 말씀 주세요. 새해 복 많이 받으세요!",
  ],
  설: [
    "대표님, 설 명절 따뜻하게 보내세요. 명절 지나고 자금 필요하시거나 이자 부담 줄이고 싶으시면 언제든 연락 주세요. 제가 먼저 조건 봐드릴게요.",
    "대표님, 새해 복 많이 받으세요! 명절에 가족분들 중 대출 고민 있으신 분 계시면 편하게 제 번호 전해 주세요. 꼼꼼히 봐드리겠습니다.",
    "대표님, 설 연휴 푹 쉬시고 건강하게 보내세요. 연휴 끝나고 금리 점검이 필요하시면 \"확인\"만 보내 주세요. 바로 봐드립니다.",
  ],
  추석: [
    "대표님, 풍성한 한가위 보내세요. 추석 지나면 연말까지 자금 일정이 바빠지실 텐데, 필요하신 거 있으면 미리 말씀 주세요. 조건 좋은 곳으로 먼저 찾아 드릴게요.",
    "대표님, 즐거운 추석 보내세요! 명절에 주변에서 대출 이야기 나오면 제 번호 편하게 전해 주세요. 소개해 주신 분은 더 신경 써서 봐드리겠습니다.",
    "대표님, 한가위 잘 보내세요. 요즘 금리가 바뀐 곳이 있어서 대표님 조건도 다시 맞춰 볼 수 있어요. 연휴 끝나고 편하실 때 연락 주세요.",
  ],
};
