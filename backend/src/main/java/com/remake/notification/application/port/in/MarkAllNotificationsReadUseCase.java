package com.remake.notification.application.port.in;

import java.time.LocalDateTime;

/** API 44b. 알림 화면의 "전체 읽음". */
public interface MarkAllNotificationsReadUseCase {

	/**
	 * @param openedAt 목록(API 44) 첫 응답의 방문 기준 시각. 이후 도착해 화면에 없는 알림은 미읽음으로 둔다. null이면 지금까지 온 알림 모두
	 */
	void markAllNotificationsRead(Long userId, LocalDateTime openedAt);
}
