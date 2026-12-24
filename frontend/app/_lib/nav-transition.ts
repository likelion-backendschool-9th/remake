// 화면 이동 효과의 방향을 정한다(#390, blueprint §7.2). 모든 이동은 화면이 덮으면서 밀리는 한 가지 효과이고,
// 방향은 어느 쪽에서 들어오는지만 정한다. 움직임은 globals.css가 <html data-nav-direction>을 보고 그린다.
//
// 링크에는 방향을 적지 않는다. 화면이 실제로 바뀌는 순간에 어디서 어디로 가는지를 보고 정하므로 새 링크에도 저절로 붙는다.
// 방향 태그(Link의 transitionTypes, React의 addTransitionType)를 쓰면 안 된다: React는 태그를 다음에 끝나는 화면 갱신에 준다.
// 미리 받아 두지 않은 화면으로 갈 때는 이동보다 먼저 끝나는 갱신이 있어, 태그를 빼앗기고 효과가 빠졌다.

import { MAIN_TABS } from "@/lib/navigation";

/**
 * - forward: 더 깊은 화면으로(목록→상세, 설정→하위). 새 화면이 오른쪽에서 들어와 지금 화면을 덮는다
 * - back: 이전 화면으로(←, 완료 후 목록). 지금 화면이 오른쪽으로 빠지고 밑에 있던 화면이 드러난다
 * - tab-next, tab-prev: 상단 탭에서 오른쪽, 왼쪽 탭으로. 헤더는 그대로 두고 본문만 그쪽에서 들어온다
 */
export type NavDirection = "forward" | "back" | "tab-next" | "tab-prev";

/** 상단 탭 화면끼리면 탭 순서로 정한 방향. 하나라도 탭 화면이 아니면 null */
function tabDirection(from: string, to: string): NavDirection | null {
  const fromOrder = MAIN_TABS.findIndex((tab) => tab.href === from);
  const toOrder = MAIN_TABS.findIndex((tab) => tab.href === to);
  if (fromOrder === -1 || toOrder === -1) return null;
  return toOrder > fromOrder ? "tab-next" : "tab-prev";
}

/** 방문 기록의 한 자리: 주소(pathname)와 몇 번째 기록인지 */
export type HistoryPlace = { pathname: string; index: number };

/** 방문 기록을 오갈 때(뒤로·앞으로 가기)의 방향. 탭끼리는 눌러서 갈 때와 같게 탭 순서로, 나머지는 기록의 앞뒤로 정한다 */
export function historyDirection(from: HistoryPlace, to: HistoryPlace): NavDirection {
  return tabDirection(from.pathname, to.pathname) ?? (to.index < from.index ? "back" : "forward");
}

let plan: { pathname: string; direction: NavDirection | null } | null = null;

/** 두 주소만 봐서는 알 수 없는 방향을 이동하기 직전에 정해 둔다. null이면 효과 없이 바로 바꾼다 */
export function planDirection(href: string, direction: NavDirection | null): void {
  plan = { pathname: new URL(href, window.location.href).pathname, direction };
}

/** 이번 이동의 방향. 정해 둔 것이 있어도 그사이 다른 화면으로 갔으면 버린다 */
export function takeDirection(from: string, to: string): NavDirection | null {
  const planned = plan;
  plan = null;
  if (planned?.pathname === to) return planned.direction;
  return tabDirection(from, to) ?? "forward";
}

/** PageTransition으로 감싼 화면이 보이는지. 지나온 화면도 숨긴 채 남아 있어 보이는 것만 센다 */
const isPageShown = () =>
  [...document.querySelectorAll<HTMLElement>("[data-nav-page]")].some(
    (page) => page.offsetParent !== null,
  );

/** React가 이전 화면을 찍기 직전에 부른다(providers/nav-transition). 이번 이동의 방향을 <html>에 적는다 */
export function markDirection(from: string, to: string): void {
  const direction = takeDirection(from, to);
  const root = document.documentElement;
  if (direction && isPageShown()) root.dataset.navDirection = direction;
  else delete root.dataset.navDirection;
}

/** 새 화면이 그려진 직후에 부른다. PageTransition으로 감싸지 않은 화면(관리자 등)에 왔으면, 떠나는 화면만 밀리지 않게 지운다 */
export function confirmDirection(): void {
  if (!isPageShown()) delete document.documentElement.dataset.navDirection;
}

type Router = {
  push: (href: string) => void;
  replace: (href: string) => void;
};

export function pushForward(router: Router, href: string): void {
  planDirection(href, "forward");
  router.push(href);
}

/** 뒤로 가도 지금 화면으로 돌아오지 않게 바꿔 끼우면서 앞으로 간다(공유 완료 → 상세, 온보딩 완료 → 냉장고) */
export function replaceForward(router: Router, href: string): void {
  planDirection(href, "forward");
  router.replace(href);
}

export function pushBack(router: Router, href: string): void {
  planDirection(href, "back");
  router.push(href);
}

export function replaceBack(router: Router, href: string): void {
  planDirection(href, "back");
  router.replace(href);
}

/** 효과 없이 바로 바꾼다. 거쳐 가기만 하는 화면에 쓴다(커스텀 생성 → 레시피 홈 → 결과) */
export function replaceInstantly(router: Router, href: string): void {
  planDirection(href, null);
  router.replace(href);
}
