package com.remake.ingredient.application.port.in;

import java.util.List;

/** 냉장고 목록에서 고른 재료 여러 개를 한꺼번에 버린다(API 74). 목록 한 줄은 같은 묶음의 원본 여러 개일 수 있어 묶음 단위로 버린다(#614). */
public interface DiscardIngredientsUseCase {

	/**
	 * 고른 재료마다 묶음에 남은 양을 모두 버리고 원본 행을 지운다. ids에는 묶음의 원본 id 중 아무거나 하나만 있으면 된다.
	 * 기록·버린 금액(원본 행별)과 ingredient_discarded 이벤트(묶음마다 한 번)는 하나씩 버릴 때(API 18)와 같다.
	 * 하나라도 없거나 다른 사용자의 재료면 INGREDIENT_NOT_FOUND이고 아무것도 버리지 않는다.
	 */
	void discardIngredients(Long userId, List<Long> ingredientIds);
}
