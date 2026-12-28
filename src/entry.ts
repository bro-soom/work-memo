// 창 종류에 따라 다른 화면을 엽니다: 관리 창(main) / 스티커 메모(?note=) / 목록 메모(?board=) / 진행 보드(?kanban=1)
const params = new URLSearchParams(location.search);
if (params.get("note") || params.get("board") || params.get("kanban") || params.get("peek") || params.get("menu") || params.get("spare")) {
  import("./sticky").then((m) => m.startSticky(params));
} else {
  import("./main");
}
