package com.remake.ingredient.adapter.in.web;

import java.util.List;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

/** 고른 재료 한꺼번에 버리기 요청(API 74). ids는 냉장고 목록(API 12)의 id이고, 남은 양을 모두 버리므로 수량은 받지 않는다. */
public record IngredientDiscardRequest(@NotEmpty List<@NotNull @Positive Long> ids) {
}
