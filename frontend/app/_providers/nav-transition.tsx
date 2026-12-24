"use client";

import { Component, Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";

import {
  initHistoryTransition,
  planHistoryMove,
  settleHistoryMove,
} from "@/lib/history-transition";
import { confirmDirection, markDirection } from "@/lib/nav-transition";

/**
 * 화면이 바뀔 때마다 이동 효과(#390)의 방향을 적고, 뒤로 가기에도 효과를 건다. AppProviders에서 화면보다 뒤에 한 번 그린다.
 * 새 화면의 layout effect까지 끝나 높이가 정해진 다음에 스크롤 위치를 되돌려야 해서 children 뒤에 둔다
 */
export function NavTransition() {
  useEffect(() => initHistoryTransition(), []);

  return (
    // cacheComponents에서 usePathname은 정해지지 않은 [id] 주소를 미리 그릴 때 멈추므로 Suspense로 감싼다
    <Suspense fallback={null}>
      <DrawnPathname />
    </Suspense>
  );
}

function DrawnPathname() {
  return <PathnameChange pathname={usePathname()} />;
}

type PathnameChangeProps = { pathname: string };

/**
 * 주소가 바뀐 화면이 그려지기 직전과 직후를 알린다.
 * 훅이 아니라 class인 이유: 방향은 React가 이전 화면을 찍기 전에 적혀 있어야 하는데,
 * 그때 불리는 것은 getSnapshotBeforeUpdate뿐이고 같은 때에 도는 훅은 없다
 */
class PathnameChange extends Component<PathnameChangeProps> {
  componentDidMount() {
    settleHistoryMove(this.props.pathname);
  }

  getSnapshotBeforeUpdate({ pathname: from }: PathnameChangeProps) {
    const { pathname } = this.props;
    if (from === pathname) return null;
    planHistoryMove(pathname);
    markDirection(from, pathname);
    return null;
  }

  // React가 새 화면을 찍기 전이라, 되돌린 스크롤 위치 그대로 밀려 나온다
  componentDidUpdate({ pathname: from }: PathnameChangeProps) {
    const { pathname } = this.props;
    if (from === pathname) return;
    confirmDirection();
    settleHistoryMove(pathname);
  }

  render() {
    return null;
  }
}
