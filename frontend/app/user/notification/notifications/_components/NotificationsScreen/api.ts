import { api, unwrap } from "@/api/client";
import { PAGE_SIZE } from "@/api/paging";
import type { components } from "@/api/schema";

// 알림 화면(NotificationsScreen)만 보내는 요청

export type NotificationPageData = components["schemas"]["NotificationPageResponse"];

/** 알림 목록 한 페이지(API 44). openedAt은 첫 응답 값을 그대로 보내 같은 방문의 범위를 유지한다 */
export async function fetchNotificationPage(
  { page, openedAt }: { page: number; openedAt?: string },
  signal?: AbortSignal,
): Promise<NotificationPageData> {
  return unwrap(
    await api.GET("/api/v1/user/notifications", {
      params: { query: { page, size: PAGE_SIZE, openedAt } },
      signal,
    }),
  );
}

/** 알림 읽음 처리(API PATCH /user/notifications/{id}/read) */
export async function markNotificationRead(notificationId: number) {
  return unwrap(
    await api.PATCH("/api/v1/user/notifications/{notificationId}/read", {
      params: { path: { notificationId } },
    }),
  );
}

/** 알림 전체 읽음 처리(API 44b). 목록 첫 응답의 openedAt을 보내, 화면을 연 뒤 도착한 알림은 안 읽음으로 남긴다 */
export async function markAllNotificationsRead(openedAt?: string) {
  return unwrap(
    await api.PATCH("/api/v1/user/notifications/read-all", {
      params: { query: { openedAt } },
    }),
  );
}
