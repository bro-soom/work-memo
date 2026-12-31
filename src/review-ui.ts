/* 심사의뢰서 확인 창 (12-28 숨형 시안): 메모에서 읽은 값을 보여 주고, 고친 뒤 고객 서류 폴더에 엑셀로 저장
   처음 누를 때만 불러오는 파일이라 프로그램 켜는 속도에는 영향 없음 */
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getSetting, setSetting } from "./db";
import type { AliasMap } from "./lender";
import { depositAsk, fullRrn, num, readReview } from "./review";
import type { Provider, Refi } from "./review";
import { fillForm, freshRates, openForm, rateFor, zoneNeeded } from "./review-xlsx";
import type { Form, RateCol } from "./review-xlsx";
import type { Customer } from "./types";

export const FORM_KEY = "review_form";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const readFile = async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("review_read", { path }));
const pct = (v: string) => `${Number((Number(v) * 100).toFixed(4))}%`;
const comma = (s: string) => (num(s) ? num(s).toLocaleString("ko-KR") : "");

/** 양식 파일 고르기. 맞는 양식일 때만 저장. 취소하면 "" */
export async function pickForm(): Promise<string> {
  const p = await openDialog({ multiple: false, title: "BNK 심사의뢰서 엑셀 양식 고르기", filters: [{ name: "엑셀", extensions: ["xlsx"] }] });
  if (!p || Array.isArray(p)) return "";
  openForm(await readFile(p), p);
  await setSetting(FORM_KEY, p);
  return p;
}

export interface ReviewOpts {
  customer: Customer;
  body: string;
  aliases: AliasMap;
  /** 고객 서류 폴더 (없으면 만들어서) */
  folder: () => Promise<string>;
  /** 지금 서류 폴더 자리. 없으면 "" */
  folderNow: string;
  /** 옛 폴더가 따로 있을 수 있어, 새로 만들기 전에 한 번 더 확인할 고객 */
  askFolder: boolean;
  toast: (msg: string, isError?: boolean) => void;
}

export async function openReview(o: ReviewOpts): Promise<void> {
  if (document.querySelector(".rv-shade")) return;
  let path = (await getSetting(FORM_KEY)) ?? "";
  let form: Form | null = null;
  if (path) {
    try {
      form = openForm(await readFile(path), path);
    } catch (e) {
      o.toast(`${e instanceof Error ? e.message : e} · 양식을 다시 골라 주세요`, true);
    }
  }
  if (!form) {
    path = await pickForm();
    if (!path) return;
    form = openForm(await readFile(path), path);
  }

  // 금리는 연결된 조견표에서 바로 읽음. 못 읽으면 양식에 저장돼 있던 금리
  let rates: RateCol[] = form.rates;
  let linked = "";
  // 설정에서 고른 BNK 조견표가 있으면 그것부터
  const own = (await getSetting("bnk_rate_file")) ?? "";
  for (const p of own ? [own, ...form.linked] : form.linked) {
    try {
      const b = await readFile(p);
      linked ||= p;
      rates = freshRates(form, b);
      linked = p;
      break;
    } catch {
      /* 다음 자리 */
    }
  }
  const fresh = rates !== form.rates;
  show(o, form, rates, fresh, linked);
}

function show(o: ReviewOpts, form: Form, rates: RateCol[], fresh: boolean, linked: string): void {
  const r = readReview(o.body, o.customer, o.aliases);
  const provs: Provider[] = [0, 1].map((i) => r.providers[i] ?? { name: "", rrn: "", phone: "", self: false });
  const askDeposit = depositAsk(o.body);
  let rank = r.rank;
  /** 금리: 표 = 금리표, 메모 = 메모에 적은 금리, 직접 = 손으로 */
  let rateBy: "표" | "메모" | "직접" = "표";
  let refis: Refi[] = r.refis.map((x) => ({ ...x }));

  const inp = (k: string, v: string, cls = "") => `<input class="in ${cls}" data-k="${k}" value="${esc(v)}" autocomplete="off" />`;
  const man = `<span class="g">만원</span>`;
  const row = (l1: string, h1: string, l2: string, h2: string) => `<div class="rv-r"><span class="l">${l1}</span><div class="v">${h1}</div><span class="l">${l2}</span><div class="v">${h2}</div></div>`;
  const prov = (i: number) =>
    row(`성명 ${i + 1}`, inp(`p${i}name`, provs[i].name), "주민등록번호", `${inp(`p${i}rrn`, provs[i].rrn)}<span class="g" data-self="${i}">차주와 같음</span>`);

  const shade = document.createElement("div");
  shade.className = "rv-shade";
  shade.innerHTML = `<div class="rv" role="dialog" aria-modal="true" aria-label="심사의뢰서 확인">
    <div class="rv-h"><h2>심사의뢰서 확인</h2><span class="muted">${esc(r.name)} · BNK캐피탈</span><span class="grow"></span><span data-left></span><button class="x" data-close aria-label="닫기">×</button></div>
    <div class="rv-b">
      <section><h3>신청인 정보</h3>
        ${row("대출신청인", inp("name", r.name), "주민등록번호", inp("rrn", r.rrn))}
        ${row("휴대폰번호", inp("phone", r.phone), "유입경로", inp("source", ""))}
        ${row("대출 구분", `<span class="sg" data-rank><button data-v="선순위">선순위</button><button data-v="후순위">후순위</button></span>`, "LTV", inp("ltv", r.ltv) + `<span class="g">%</span>`)}
        ${row("신청 금액", inp("amount", r.amount, "n") + man, "본인인증", `<b>Y</b><span class="g">고정</span>`)}
        ${row("금리", `<span class="sg" data-rate><button data-v="표"></button><button data-v="메모" ${r.memoRate ? "" : "hidden"}>메모 ${esc(r.memoRate)}%</button><button data-v="직접">직접</button></span><input class="in rate" data-k="rate" aria-label="금리 직접 입력" placeholder="%" />`, "", `<span class="g" data-rate-why></span>`)}
      </section>
      <section><h3>담보 제공자</h3>${prov(0)}${prov(1)}
        ${row("연락처", `${inp("p0phone", provs[0].phone)}${inp("p1phone", provs[1].phone)}`, "차주와 관계", `${inp("relation", r.relation)}<span class="g">본인인증 <b class="ink">Y</b></span>`)}
        ${r.notes.provider ? `<p class="rv-warn">${esc(r.notes.provider)}</p>` : ""}
      </section>
      <section><h3>물건지 정보</h3>
        <div class="rv-r one"><span class="l">소재지 주소</span><div class="v">${inp("addr", r.addr)}</div></div>
        ${row("KB 일반가", inp("kb", r.kb, "n") + man, "KB 하한가", inp("kbLow", r.kbLow, "n") + man)}
        ${r.notes.kbLow ? `<p class="rv-note" title="${esc(r.notes.kbLow)}">메모: ${esc(r.notes.kbLow)}</p>` : ""}
        ${row("임대차", `<span data-lease></span>`, "임대차보증금", inp("deposit", r.deposit, "n") + man)}
        ${r.notes.deposit ? `<p class="rv-note" title="${esc(r.notes.deposit)}">메모: ${esc(r.notes.deposit)}</p>` : ""}
        ${row("낙찰가율", inp("bid", ""), "급지", inp("zone", ""))}
      </section>
      <section><h3>대환처 정보 <span class="g">메모에서 (대환)이 붙은 대출</span></h3><div data-refis></div>
        ${r.notes.refi ? `<p class="rv-warn">${esc(r.notes.refi)}</p>` : ""}
        <button class="mini" data-add>+ 대환 추가</button></section>
      <section><h3>심사참고사항</h3><textarea class="in" data-k="remark" rows="3" spellcheck="false"></textarea></section>
    </div>
    <div class="rv-f"><div class="path">저장 위치: ${esc(o.folderNow || (o.askFolder ? "연결된 폴더 없음 (저장하면 새로 만듭니다)" : "새 서류 폴더를 만들어 저장"))}<br>${linked ? "" : `<span class="late">연결된 조견표 파일을 찾지 못해 양식에 저장된 금리를 씁니다</span>`}</div>
      <button class="b" data-close>취소</button><button class="b p" data-save>저장하고 엑셀 열기</button></div>
  </div>`;
  const q = <T extends HTMLElement>(s: string) => shade.querySelector<T>(s)!;
  const field = (k: string) => q<HTMLInputElement>(`[data-k="${k}"]`);
  const val = (k: string) => field(k).value.trim();
  const save = q<HTMLButtonElement>("[data-save]");

  const isSelf = (i: number) => !!val(`p${i}name`) && val(`p${i}name`) === val("name");
  const tableRate = () => rateFor(rates, num(val("ltv")), r.grade, val("zone"));
  /** 엑셀에 넣을 금리 (0.0943 꼴) */
  const rate = (): string => {
    if (rateBy === "표") return tableRate();
    const v = num(rateBy === "메모" ? r.memoRate : val("rate"));
    if (!v) return "";
    // 금리표에 같은 금리가 있으면 그 글자 그대로 (양식의 가산금리 찾기가 맞도록)
    const same = rates.flatMap((x) => [x.low, x.high]).find((x) => Math.abs(Number(x) * 100 - v) < 1e-6);
    return same ?? String(Number((v / 100).toFixed(8)));
  };

  const drawRefis = () => {
    q("[data-refis]").innerHTML = refis.length
      ? `<table><thead><tr><th>금융기관</th><th>원금 (만원)</th><th>채권최고액 (만원)</th><th></th></tr></thead><tbody>${refis
          .map(
            (x, i) =>
              `<tr><td><input class="in" data-rf="${i}.lender" value="${esc(x.lender)}" aria-label="금융기관" /></td><td><input class="in n" data-rf="${i}.principal" value="${esc(x.principal)}" aria-label="원금" /></td><td><input class="in n" data-rf="${i}.max" value="${esc(x.max)}" aria-label="채권최고액" /></td><td><button class="x" data-rdel="${i}" title="이 대출 빼기">×</button></td></tr>`,
          )
          .join("")}</tbody></table>`
      : `<p class="g">대환 없음</p>`;
  };

  let armed = false;
  const check = () => {
    const need = new Set<string>();
    for (const k of ["name", "phone", "ltv", "amount", "addr"]) if (!val(k)) need.add(k);
    if (!fullRrn(val("rrn"))) need.add("rrn");
    for (const i of [0, 1]) {
      const self = isSelf(i);
      field(`p${i}rrn`).hidden = self;
      q(`[data-self="${i}"]`).hidden = !self;
      // 차주 본인의 연락처는 신청인 칸과 같으므로 숨김
      field(`p${i}phone`).hidden = self || (i === 1 && !val("p1name"));
      if (val(`p${i}name`) && !self) {
        if (!fullRrn(val(`p${i}rrn`))) need.add(`p${i}rrn`);
        if (!val(`p${i}phone`)) need.add(`p${i}phone`);
        if (!val("relation")) need.add("relation");
      }
    }
    if (!val("kb") && !val("kbLow")) need.add("kb");
    if (r.notes.kbLow && !val("kbLow")) need.add("kbLow");
    if (askDeposit && !touched.has("deposit")) need.add("deposit");
    const t = tableRate();
    const zone = zoneNeeded(rates, num(val("ltv")));
    if (rateBy === "표" && !t && zone && !val("zone")) need.add("zone");
    if (rateBy === "직접" && !val("rate")) need.add("rate");

    shade.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => el.classList.toggle("need", need.has(el.dataset.k!)));
    let n = need.size;
    q("[data-rank]").classList.toggle("need", !rank);
    if (!rank) n++;
    q("[data-rate]").classList.toggle("need", rateBy === "표" && !t);
    if (rateBy === "표" && !t && !need.has("zone")) n++;
    shade.querySelectorAll<HTMLInputElement>("[data-rf]").forEach((el) => {
      const bad = !el.value.trim();
      el.classList.toggle("need", bad);
      if (bad) n++;
    });

    const lease = num(val("deposit")) > 0;
    q("[data-lease]").innerHTML = lease ? `<span class="g">□ 무</span> <b>■ 유</b>` : `<b>■ 무</b> <span class="g">□ 유</span>`;
    shade.querySelectorAll<HTMLButtonElement>("[data-rank] button").forEach((b) => b.classList.toggle("on", b.dataset.v === rank));
    shade.querySelectorAll<HTMLButtonElement>("[data-rate] button").forEach((b) => b.classList.toggle("on", b.dataset.v === rateBy));
    q(`[data-rate] [data-v="표"]`).textContent = t ? `금리표 ${pct(t)}` : "금리표 -";
    field("rate").hidden = rateBy !== "직접";
    q("[data-rate-why]").textContent = t
      ? `금리표: LTV ${num(val("ltv"))}% · ${r.grade}등급${fresh ? "" : " (양식에 저장된 금리)"}`
      : !r.grade
        ? "메모에 등급이 없습니다"
        : zone
          ? "급지(1·2)를 적으면 금리가 정해집니다"
          : `금리표에 LTV ${num(val("ltv")) || "-"}% 칸이 없습니다`;
    q("[data-left]").className = n ? "rv-left" : "g";
    q("[data-left]").textContent = n ? `확인할 칸 ${n}개` : "빠진 칸 없음";
    armed = false;
    save.textContent = "저장하고 엑셀 열기";
    return n;
  };
  const touched = new Set<string>();

  const close = () => {
    document.removeEventListener("keydown", keys, true);
    shade.remove();
  };
  // 이 창이 떠 있는 동안 Esc·단축키가 뒤의 고객 화면에서 먹지 않게 (마우스·키보드 뒤로 가기는 main.ts goBack이 이 창을 닫음)
  const keys = (e: KeyboardEvent) => {
    if (!shade.isConnected) return close();
    if (e.key === "BrowserBack" || (e.altKey && e.key === "ArrowLeft")) return;
    e.stopImmediatePropagation();
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      const all = [...shade.querySelectorAll<HTMLElement>("input, button, textarea")].filter((x) => x.offsetParent);
      const at = all.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? all.length - 1 : -1) : at < 0 || at === all.length - 1 ? 0 : -1;
      if (to >= 0) {
        e.preventDefault();
        all[to].focus();
      }
    }
  };

  shade.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.k) touched.add(el.dataset.k);
    if (el.dataset.rf) {
      const [i, k] = el.dataset.rf.split(".");
      refis[+i][k as keyof Refi] = el.value.trim();
    }
    check();
  });
  // 금액은 칸을 나갈 때 1,234 꼴로
  shade.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.classList.contains("n")) return;
    el.value = comma(el.value);
    if (el.dataset.rf) {
      const [i, k] = el.dataset.rf.split(".");
      refis[+i][k as keyof Refi] = el.value;
    }
  });
  shade.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.close !== undefined) return close();
    if (b.parentElement?.dataset.rank !== undefined) {
      rank = b.dataset.v as typeof rank;
      return void check();
    }
    if (b.parentElement?.dataset.rate !== undefined) {
      rateBy = b.dataset.v as typeof rateBy;
      check();
      if (rateBy === "직접") field("rate").focus();
      return;
    }
    if (b.dataset.add !== undefined || b.dataset.rdel !== undefined) {
      if (b.dataset.rdel !== undefined) refis.splice(+b.dataset.rdel, 1);
      else refis.push({ lender: "", principal: "", max: "" });
      drawRefis();
      check();
      return;
    }
    if (b !== save) return;
    if (!armed) {
      const n = check();
      if (n || o.askFolder) {
        armed = true;
        save.textContent = `${[n ? `확인할 칸 ${n}개` : "", o.askFolder ? "폴더 새로 만듦" : ""].filter(Boolean).join(", ")} · 한 번 더 누르면 저장`;
        return;
      }
    }
    save.disabled = true;
    try {
      const people = [0, 1]
        .filter((i) => val(`p${i}name`))
        .map((i): Provider => ({ name: val(`p${i}name`), rrn: val(`p${i}rrn`), phone: val(`p${i}phone`), self: isSelf(i) }));
      const bytes = fillForm(
        form,
        {
          name: val("name"), rrn: val("rrn"), phone: val("phone"), source: val("source"), rank, ltv: val("ltv"), amount: val("amount"), rate: rate(),
          providers: people, relation: val("relation"), addr: val("addr"), kb: val("kb"), kbLow: val("kbLow"), deposit: val("deposit"),
          bid: val("bid"), zone: val("zone"), refis, remark: field("remark").value.trim(),
        },
        linked,
      );
      const dir = await o.folder();
      const saved = await invoke<string>("review_save", { dir, name: `${val("name") || "이름없음"} BNK캐피탈 심사요청서.xlsx`, bytes: Array.from(bytes) });
      close();
      o.toast(`저장했습니다: ${saved.replace(/^.*[\\/]/, "")}`);
      await invoke("open_folder", { path: saved });
    } catch (err) {
      save.disabled = false;
      o.toast(err instanceof Error ? err.message : String(err), true);
    }
  });

  drawRefis();
  check();
  document.addEventListener("keydown", keys, true);
  document.body.append(shade);
  save.focus();
}
