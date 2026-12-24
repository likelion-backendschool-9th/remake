"use client";

import type { ReactNode } from "react";
import { ViewTransition } from "react";

import styles from "./pageTransition.module.css";

type PageTransitionProps = {
  children: ReactNode;
};

/**
 * 화면 하나를 종이 한 장처럼 묶어, 이동할 때 통째로 밀리게 한다(#390). 움직임은 globals.css "화면 이동 효과"가 정한다.
 * 각 `page.tsx`에서 감싼다 — layout·`/user/template`은 같은 영역 안 이동에서
 * remount되지 않아 enter/exit가 빠진다. page가 바뀌며 ViewTransition이 마운트/언마운트돼야 한다.
 * 요소 하나로 묶지 않으면 헤더·본문·하단 버튼이 따로따로 잡혀 제각각 움직인다.
 * data-nav-page: 양쪽 다 이걸로 감싼 화면일 때만 효과를 건다(lib/nav-transition).
 */
export function PageTransition({ children }: PageTransitionProps) {
  return (
    <ViewTransition enter="nav-page" exit="nav-page nav-page-out" default="none">
      <div className={styles.page} data-nav-page>
        {children}
      </div>
    </ViewTransition>
  );
}
