"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

import { isLeavingPage } from "@/lib/history-transition";
import { replaceBack } from "@/lib/nav-transition";

/**
 * 앱 안에 돌아갈 화면이 있는지. history.length는 앞으로 갔다 돌아온 기록과 앱 밖의 기록(새 탭 페이지, 소셜 로그인·결제 화면)까지
 * 세므로, 그것만 보면 ←가 듣지 않거나 앱을 떠난다. Navigation API가 없는 브라우저만 그 값으로 짐작한다
 */
function canGoBack(): boolean {
  // TypeScript 5.9의 lib.dom에 Navigation API가 없어 여기서 쓰는 것만 적는다
  const { navigation } = window as Window & { navigation?: { canGoBack: boolean } };
  return navigation ? navigation.canGoBack : window.history.length > 1;
}

/**
 * 이전 화면으로 돌아가는 함수를 돌려준다.
 * 앱 안에 이전 화면이 있으면 `router.back()`(기기 뒤로 가기와 같음). 화면 이동 효과는 lib/history-transition이 건다(#390).
 * 없을 때만(주소로 바로 들어옴) fallbackHref로 `replaceBack`한다(PR #720 리뷰).
 * SubHeader ←는 이 훅을 쓰고, 고정 부모로 Link/`push`하지 않는다(기록·도착지 유지).
 */
export function useGoBack(fallbackHref: string) {
  const router = useRouter();

  return useCallback(() => {
    // 돌아가는 중에 ←를 또 눌러도, 돌아가던 화면을 fallbackHref로 바꿔 끼우지 않는다
    if (isLeavingPage() || canGoBack()) router.back();
    else replaceBack(router, fallbackHref);
  }, [router, fallbackHref]);
}
