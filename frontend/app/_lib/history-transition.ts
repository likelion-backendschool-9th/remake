// 뒤로 가기(←, 휴대폰·브라우저의 뒤로·앞으로)에도 화면 이동 효과를 건다(#390, blueprint §7.2).
//
// 그냥 두면 뒤로 가기에만 효과가 없다. 브라우저는 뒤로 가기를 popstate로 알리는데, React는 popstate 안에서 시작한 화면 교체를
// 스크롤 복원에 맞춰 그 자리에서 끝내느라 <ViewTransition>을 건너뛴다(react.dev ViewTransition 문서).
// 그래서 다음 순서로 바꿔 준다.
// 1. navigate(Navigation API): 도착지를 적어 두고 브라우저의 스크롤 복원을 끈다. 켜 두면 아직 보이는 이전 화면이 먼저 튄다.
// 2. popstate: Next보다 먼저 받아 멈추고, 이벤트가 끝난 뒤 다시 보낸다. 그러면 React가 보통 이동처럼 그린다.
// 3. 화면이 바뀌기 직전에 방향을 정하고, 그려지면 그 기록에서 보던 스크롤 위치로 되돌린다(providers/nav-transition이 부른다).
//
// 건드리지 않고 바로 바뀌게 두는 경우: Navigation API·View Transition이 없는 브라우저, "동작 줄이기",
// 주소(pathname)가 같은 기록 사이, 브라우저가 이미 화면을 밀어 준 뒤로 가기(아이폰 밀어서 뒤로 등. 두 번 움직이지 않게).

import { historyDirection, type HistoryPlace, planDirection } from "@/lib/nav-transition";
import { stopSmoothScrollInertia } from "@/lib/smooth-scroll";

// TypeScript 5.9의 lib.dom에 Navigation API가 없어 여기서 쓰는 것만 적는다
type NavigateEvent = Event & {
  navigationType: "push" | "replace" | "reload" | "traverse";
  canIntercept: boolean;
  hasUAVisualTransition: boolean;
  destination: { url: string; index: number; key: string };
  intercept: (options: {
    handler: () => Promise<void>;
    scroll: "manual";
    focusReset: "manual";
  }) => void;
};
type Navigation = EventTarget & {
  currentEntry: { index: number; key: string } | null;
};

/** 눌렀지만 아직 화면이 바뀌지 않은 뒤로·앞으로 가기 */
type HistoryMove = HistoryPlace & {
  key: string;
  /** 브라우저가 이미 화면을 밀어 줘서 효과 없이 바꾼다 */
  isInstant: boolean;
  /** 브라우저에 이동이 끝났다고 알린다 */
  done: () => void;
};

/**
 * 빠르게 연달아 누르면 여러 개이고 마지막 것이 도착지다.
 * 앞의 것은 지나치는 화면이지만, 이미 그리던 중이면 뒤늦게 한 번 보이므로 함께 들고 있는다
 */
const moves: HistoryMove[] = [];
/** 지금 보이는 화면의 기록. 뒤로 가는 중에는 주소(window.location)가 이보다 먼저 바뀐다 */
let shown: HistoryPlace | null = null;
/** 방문 기록(key)마다 마지막 스크롤 위치. 이 문서에서 거쳐 온 기록만 다루므로 메모리면 충분하다(새로고침한 뒤는 브라우저가 되돌린다) */
const scrollTops = new Map<string, number>();

const getNavigation = () => (window as Window & { navigation?: Navigation }).navigation;
const pathnameOf = (url: string) => new URL(url, window.location.href).pathname;
/** 그 화면으로 가는 이동. 여러 개면 나중에 누른 것 */
const findMove = (pathname: string) => moves.findLast((move) => move.pathname === pathname);

/** 먼저 누른 것부터 count개를 끝낸다 */
function finishMoves(count: number) {
  for (const move of moves.splice(0, count)) move.done();
}

/** 뒤로 가기를 눌러 주소는 바뀌었지만 아직 이전 화면이 보이는지 */
export function isLeavingPage(): boolean {
  return shown !== null && shown.pathname !== window.location.pathname;
}

/** 앱이 처음 그려진 뒤 한 번 부른다(AppProviders). 돌려준 함수로 되돌린다 */
export function initHistoryTransition(): () => void {
  if (typeof document.startViewTransition !== "function") return () => {};

  const navigation = getNavigation();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const controller = new AbortController();
  const { signal } = controller;

  const rememberScroll = () => {
    // 보이는 화면과 주소가 다르면 도착할 기록에 엉뚱한 값을 적게 된다
    const entry = navigation?.currentEntry;
    if (entry && !isLeavingPage()) scrollTops.set(entry.key, window.scrollY);
  };

  const onNavigate = (raw: Event) => {
    const event = raw as NavigateEvent;
    const pathname = pathnameOf(event.destination.url);

    if (event.navigationType !== "traverse") {
      const last = moves.at(-1);
      // 도착한 화면을 그리면서 Next가 같은 주소로 부르는 replaceState는 그대로 둔다
      if (!last || last.pathname === pathname) return;
      // 지나치는 화면이 뒤늦게 그려졌다. 기록은 이미 도착지로 옮겨 와 있어, 그대로 두면 Next가 도착지의 주소를 지나치는 화면 것으로 바꾼다
      if (event.navigationType === "replace" && findMove(pathname)) event.preventDefault();
      // 다른 화면으로 갔으면 뒤로 가기는 버린다
      else finishMoves(moves.length);
      return;
    }

    // 효과를 걸지 않는다. 마지막 조건은 지금 보이는 화면으로 돌아가는 것이라 바뀔 화면이 없다
    if (
      !event.canIntercept ||
      event.hasUAVisualTransition ||
      reducedMotion.matches ||
      pathname === shown?.pathname
    ) {
      finishMoves(moves.length);
      return;
    }

    const { key, index } = event.destination;
    const drawn = new Promise<void>((done) => {
      moves.push({ pathname, index, key, isInstant: false, done });
    });
    event.intercept({ handler: () => drawn, scroll: "manual", focusReset: "manual" });
  };

  const onPopState = (event: PopStateEvent) => {
    // 아래에서 다시 보낸 이벤트는 Next가 처리하게 둔다
    if (!event.isTrusted) return;
    const move = moves.at(-1);
    // 효과를 걸지 않는 이동이다. 받아 둔 화면이 없으면 늦게 그려지기도 하므로 방향이 붙지 않게 정해 둔다
    if (!move || event.hasUAVisualTransition) {
      if (move) move.isInstant = true;
      planDirection(window.location.href, null);
      return;
    }
    event.stopImmediatePropagation();
    window.setTimeout(() => {
      // 그사이 뒤로 가기를 또 눌렀으면 마지막 것만 보낸다
      if (moves.length > 0 && moves.at(-1) !== move) return;
      window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
    }, 0);
  };

  rememberScroll();
  window.addEventListener("scroll", rememberScroll, { passive: true, signal });
  navigation?.addEventListener("navigate", onNavigate, { signal });
  // capture: Next의 popstate 처리보다 먼저 받는다
  window.addEventListener("popstate", onPopState, { capture: true, signal });
  return () => {
    controller.abort();
    finishMoves(moves.length);
  };
}

/** 화면이 바뀌기 직전에 부른다(providers/nav-transition). 뒤로 가기로 가는 화면이면 방향을 정한다 */
export function planHistoryMove(pathname: string): void {
  const move = findMove(pathname);
  if (!move || !shown) return;
  planDirection(pathname, move.isInstant ? null : historyDirection(shown, move));
}

/** 화면이 그려진 직후에 부른다(providers/nav-transition). 뒤로 가기로 온 화면이면 보던 스크롤 위치로 되돌린다 */
export function settleHistoryMove(pathname: string): void {
  const move = findMove(pathname);
  shown = { pathname, index: move?.index ?? getNavigation()?.currentEntry?.index ?? 0 };
  if (!move) return;
  finishMoves(moves.indexOf(move) + 1);
  stopSmoothScrollInertia();
  window.scrollTo({ top: scrollTops.get(move.key) ?? 0, behavior: "instant" });
}
