import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { isApiError } from "@/api/client";
import { expenseKeys } from "@/api/expenses";
import {
  type FridgeIngredientItem,
  ingredientKeys,
  invalidateIngredients,
} from "@/api/ingredients";
import type { ExpiryStatus } from "@/components/ExpiryLabel/ExpiryLabel";
import { SNACKBAR_VISIBLE_MS } from "@/components/Snackbar/Snackbar";
import { useIngredientsQuery } from "@/hooks/ingredients";
import { useTimedToast } from "@/hooks/useTimedToast";
import {
  COOK_FEEDBACK_QUERY_KEY,
  parseCookFeedbackRecipeId,
  submitCookFeedback,
} from "@/lib/cook-feedback";
import { addToCustomBasket } from "@/lib/custom-recipe-basket";
import { getErrorMessage, getErrorMessageByCode } from "@/lib/error-messages";
import { track, trackErrorShown } from "@/lib/events";
import { formatDDay } from "@/lib/format";
import { type CategoryCode, getCategory, getStorage, type StorageCode } from "@/lib/ingredients";
import { pushForward } from "@/lib/nav-transition";

import { useHideQuickActionFab } from "../../../../_components/QuickActionFab/hook";
import { type FridgeIngredient, STATUS_ORDER } from "../../_lib/fridge";
import type { UseKind } from "../UseIngredientSheet/UseIngredientSheet";
import { consumeIngredient, discardIngredients, fetchIngredientSummary } from "./api";

/** 커스텀 레시피(p4.1.2). 담은 재료 스낵바의 "레시피 만들기"가 이리로 간다(blueprint §4) */
const CUSTOM_RECIPE_HREF = "/user/recipe/custom";

const USE_FAILED_MESSAGE = "재료 처리에 실패했어요. 다시 시도해 주세요";
/** 고른 재료 중 이미 없는 것이 있어 아무것도 버리지 않았을 때. 목록을 다시 받으면 없는 재료만 빠지고 나머지는 고른 채로 남는다 */
const DISCARD_STALE_MESSAGE = "이미 없는 재료가 있어요. 목록을 확인하고 다시 눌러 주세요";
/** "폐기 재료 선택"을 눌렀는데 지금 목록에 소비기한이 지난 재료가 없을 때 */
const NO_EXPIRED_MESSAGE = "소비기한이 지난 재료가 없어요";

/** 위치·종류 거르기는 한 번에 하나만(domain-rules 2) */
export type PlaceFilter =
  { kind: "storage"; value: StorageCode } | { kind: "category"; value: CategoryCode };

export type FridgeSheet = "location" | "category";

/** 냉장고 화면 토스트(사용·폐기 결과, 미리보기용 식단표 결과 등) */
export type FridgeToast = { variant: "success" | "error"; message: string };

/** 서버 목록 한 건을 화면 모양으로. status·dDay는 서버 값을 그대로 쓴다(dDay는 문구로만 바꿈) */
function toFridgeIngredient(item: FridgeIngredientItem): FridgeIngredient {
  return {
    id: item.id,
    name: item.name,
    categoryCode: item.categoryCode,
    imageUrl: item.imageUrl,
    storage: item.storage,
    amount: item.amount,
    unit: item.unit,
    expiryStatus: item.status,
    dDay: formatDDay(item.dDay),
    isExpired: item.dDay < 0,
    ingredientIds: item.ingredientIds,
  };
}

/** 양이 모자라거나 재료가 없을 때만 이유를 알리고, 나머지는 피그마 문구 */
function getUseFailedMessage(error: unknown): string {
  return isApiError(error) &&
    (error.code === "INSUFFICIENT_QUANTITY" || error.code === "INGREDIENT_NOT_FOUND")
    ? getErrorMessageByCode(error.code)
    : USE_FAILED_MESSAGE;
}

function getUseSuccessMessage(name: string, kind: UseKind): string {
  return kind === "USED" ? `${name}을(를) 사용했어요` : `${name}을(를) 버렸어요`;
}

/** 전체·소비기한 단계별 개수(API 11). 거르기와 상관없이 전체 기준이다 */
function useIngredientSummaryQuery(enabled: boolean) {
  return useQuery({
    queryKey: ingredientKeys.summary(),
    queryFn: () => fetchIngredientSummary(),
    enabled,
  });
}

/**
 * 사용·폐기 뒤 다시 받을 것. 상세도 다시 받게 한다: 수정 화면이 예전 수량을 보이면 사용 기록이 생겨 수량을 고칠 수 없는데도 고치려 하게 된다.
 * 폐기하면 나의 소비의 버린 식비(API 25)와 버린 식재료(API 72)가 바뀌므로 소비도 다시 받게 한다(사용은 구분하지 않고 같이)
 */
function refreshAfterConsume(queryClient: QueryClient) {
  return Promise.all([
    invalidateIngredients(queryClient),
    queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
  ]);
}

/**
 * 재료 사용·폐기(API 18). 성공하면 목록·요약·상세와 나의 소비를 다시 받는다.
 * 양이 모자라거나(INSUFFICIENT_QUANTITY) 이미 없는(INGREDIENT_NOT_FOUND) 경우도 화면 값이 낡은 것이라 똑같이 다시 받는다.
 */
function useConsumeIngredientMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: consumeIngredient,
    onSuccess: () => refreshAfterConsume(queryClient),
    onError: (error) => {
      if (
        isApiError(error) &&
        (error.code === "INSUFFICIENT_QUANTITY" || error.code === "INGREDIENT_NOT_FOUND")
      ) {
        void invalidateIngredients(queryClient);
      }
    },
  });
}

/** 고른 재료 한꺼번에 버리기(API 74). 이미 없는 재료가 섞여 있으면(INGREDIENT_NOT_FOUND) 화면 값이 낡은 것이라 다시 받는다 */
function useDiscardIngredientsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: discardIngredients,
    onSuccess: () => refreshAfterConsume(queryClient),
    onError: (error) => {
      if (isApiError(error) && error.code === "INGREDIENT_NOT_FOUND") {
        void invalidateIngredients(queryClient);
      }
    },
  });
}

export type FridgeContainerOptions = {
  /** 실제 화면(/user/fridge/ingredients)에서 켠다. 켜면 목록(API 12)·요약(API 11)을 서버에서 불러오고, 꺼 두면 아래 값(미리보기용)만 쓴다 */
  live?: boolean;
  /** 재료 목록(API 12). 없으면 불러오는 중(p2-냉장고-스켈레톤). 마크업 확인용 값은 미리보기(app/dev)에서만 넘긴다 */
  ingredients?: FridgeIngredient[];
  /** 처음부터 열어 둘 시트. 미리보기용 */
  initialSheet?: FridgeSheet | null;
  /** 처음부터 사용 시트를 열 재료 id. 미리보기용(p2-냉장고-재료 사용 여부) */
  initialUseId?: number;
  /** 사용·폐기 확인과 고른 재료 버리기를 실패로 처리한다. 미리보기용(API를 붙이기 전 실패 토스트 확인) */
  simulateUseFailure?: boolean;
  /** 처음부터 버릴 재료를 고르는 상태로 둔다. 미리보기용(p2-냉장고-빼기 선택) */
  initialSelecting?: boolean;
  /** 버릴 재료를 고르는 상태에서 처음부터 골라 둘 재료 id. 미리보기용 */
  initialSelectedIds?: number[];
  /**
   * 처음부터 띄울 토스트. 미리보기용 시각 확인만(실제 배포 경로는 MealPlanWatchHost·FlashToastHost).
   * 운영 화면에서는 넘기지 않는다.
   */
  initialToast?: FridgeToast;
  /** 처음부터 레시피 추천 시트를 열 레시피 id. 미리보기용(p2-냉장고-레시피 추천 여부) */
  initialFeedbackRecipeId?: number;
};

/**
 * 냉장고 화면의 상태와 동작. 목록·요약 조회, 상태·위치·종류 거르기, 사용·폐기(API 18), 여러 재료 골라 버리기, 커스텀 재료 담기,
 * 요리 뒤 레시피 추천 시트, 화면 진입·거르기 이벤트(E19·E20)를 맡는다.
 * live가 아니면(미리보기) 넘겨받은 목록과 로컬 상태만 쓴다.
 */
export function useFridgeContainer({
  live = false,
  ingredients: initialIngredients,
  initialSheet = null,
  initialUseId,
  simulateUseFailure = false,
  initialSelecting = false,
  initialSelectedIds = [],
  initialToast,
  initialFeedbackRecipeId,
}: FridgeContainerOptions) {
  const [localIngredients, setIngredients] = useState(initialIngredients ?? []);
  // 알림 띠는 재료 목록·요약과 따로 받는다. 요약이 실패해도 띠는 기본 문구로 그린다
  const toast = useTimedToast<FridgeToast>(initialToast ?? null);
  // 커스텀 재료에 담은 뒤 스낵바. 값은 바구니에 든 재료 수
  const basketSnackbar = useTimedToast<number>(null, SNACKBAR_VISIBLE_MS);
  // 미리보기에서 담은 재료. 샘플 id가 실제 재료와 겹칠 수 있어 기기 바구니에는 쓰지 않는다
  const [previewBasket, setPreviewBasket] = useState<number[]>([]);
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<ExpiryStatus | null>(null);
  const [placeFilter, setPlaceFilter] = useState<PlaceFilter | null>(null);
  const [sheet, setSheet] = useState<FridgeSheet | null>(initialSheet);
  const [usingId, setUsingId] = useState<number | null>(initialUseId ?? null);
  // 버릴 재료를 고르는 상태("−")와 고른 재료 id
  const [isSelecting, setIsSelecting] = useState(initialSelecting);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(
    () => new Set(initialSelectedIds),
  );
  // 고르는 동안에는 빠른 사용 버튼이 재료 줄과 "재료 버리기" 위를 덮지 않게 숨긴다
  useHideQuickActionFab(isSelecting);
  // 요리를 마치고 온 레시피. 있으면 추천 시트가 열린다
  const [feedbackRecipeId, setFeedbackRecipeId] = useState<number | null>(
    initialFeedbackRecipeId ?? null,
  );

  // 서버에는 거르기를 그대로 보낸다. 요약은 거르기와 상관없이 전체 기준이라 따로 부른다
  const listQuery = useIngredientsQuery({
    enabled: live,
    filter: {
      status: statusFilter ?? undefined,
      storage: placeFilter?.kind === "storage" ? placeFilter.value : undefined,
      categoryCode: placeFilter?.kind === "category" ? placeFilter.value : undefined,
    },
  });
  const summaryQuery = useIngredientSummaryQuery(live);

  const isLoading = live
    ? listQuery.isPending || summaryQuery.isPending
    : initialIngredients === undefined;
  // 목록을 못 받았을 때만 목록 자리에 오류 안내를 둔다. 요약만 실패하면 목록은 그대로 보인다
  const loadError = live ? listQuery.error : null;
  // 요약(개수)이 없으면 개수 자리를 비워 두지 않고 회색으로 둔다("0개"·"냉장고가 비어 있어요"로 잘못 읽히지 않게).
  // 요약만 실패한 경우는 창으로 돌아올 때·재료를 바꾼 뒤·목록 "다시 시도" 때 다시 받는다
  const showSkeleton = isLoading || (live && !summaryQuery.data);
  // 거르기를 바꾼 직후 새 목록이 오기 전까지는 이전 목록이 남아 있다. 제목·목록이 어긋나 보이지 않게 목록 자리를 회색으로 둔다
  const isListStale = live && listQuery.isPlaceholderData;

  const visible: FridgeIngredient[] = live
    ? (listQuery.data?.items ?? []).map(toFridgeIngredient)
    : localIngredients.filter(
        (item) =>
          (!statusFilter || item.expiryStatus === statusFilter) &&
          (!placeFilter ||
            (placeFilter.kind === "storage"
              ? item.storage === placeFilter.value
              : item.categoryCode === placeFilter.value)),
      );
  const counts: Record<ExpiryStatus, number> =
    live && summaryQuery.data
      ? {
          DANGER: summaryQuery.data.danger,
          SOON: summaryQuery.data.soon,
          OK: summaryQuery.data.ok,
        }
      : (Object.fromEntries(
          STATUS_ORDER.map((status) => [
            status,
            localIngredients.filter((item) => item.expiryStatus === status).length,
          ]),
        ) as Record<ExpiryStatus, number>);
  const total = live ? (summaryQuery.data?.total ?? 0) : localIngredients.length;
  // 빈 목록 문구: 요약이 없으면 거르기를 걸지 않은 빈 목록을 "냉장고가 비어 있음"으로 본다
  const isFridgeEmpty = live && !summaryQuery.data ? !statusFilter && !placeFilter : total === 0;

  // E19: 냉장고를 열어 요약 숫자가 처음 오면 한 번 보낸다(개발 모드의 이중 실행에도 한 번)
  const viewedTracked = useRef(false);
  useEffect(() => {
    const summary = summaryQuery.data;
    if (!live || !summary || viewedTracked.current) return;
    viewedTracked.current = true;
    track("fridge_list_viewed", {
      total_count: summary.total,
      danger_count: summary.danger,
      soon_count: summary.soon,
      ok_count: summary.ok,
    });
  }, [live, summaryQuery.data]);

  // E20: 거르기를 걸 때마다 한 번(푸는 것은 보내지 않음)
  const selectStatus = (status: ExpiryStatus | null) => {
    setStatusFilter(status);
    // 거르기를 바꾸면 고른 재료가 목록에서 안 보일 수 있다. 보이지 않는 재료를 버리지 않게 고른 것을 푼다
    setSelectedIds(new Set());
    if (live && status)
      track("fridge_filter_applied", { filter_type: "status", filter_value: status });
  };
  const selectPlace = (filter: PlaceFilter) => {
    setPlaceFilter(filter);
    setSheet(null);
    if (live) {
      track("fridge_filter_applied", {
        filter_type: filter.kind === "storage" ? "location" : "category",
        filter_value: filter.value,
      });
    }
  };
  // 시트에서 "전체"를 고르면 그 종류(위치·종류)의 거르기만 푼다. 다른 쪽 거르기는 그대로 둔다
  const clearPlace = (kind: PlaceFilter["kind"]) => {
    setPlaceFilter((prev) => (prev?.kind === kind ? null : prev));
    setSheet(null);
  };
  // 목록 제목: 단계를 골랐으면 그 단계, 아니면 위험 재료 개수(피그마 p2-냉장고)
  const titleStatus = statusFilter ?? "DANGER";
  const titleCount = statusFilter ? visible.length : counts.DANGER;
  // 묶인 줄(#614)은 원본 id 중 어느 것으로 들어와도(알림의 ?use= 등) 그 줄을 연다
  const usingIngredient =
    (live ? visible : localIngredients).find(
      (item) =>
        item.id === usingId || (usingId !== null && !!item.ingredientIds?.includes(usingId)),
    ) ?? null;
  const consumeMutation = useConsumeIngredientMutation();

  const handleUse = (kind: UseKind, amount: number) => {
    const target = usingIngredient;
    // 다른 화면 요소(토스트)를 띄우기 전에 시트를 먼저 닫는다
    setUsingId(null);
    basketSnackbar.dismiss();
    if (!target) return;
    if (live) {
      // E25·E26(ingredient_used·ingredient_discarded)은 서버가 보낸다
      consumeMutation.mutate(
        { id: target.id, type: kind, amount },
        {
          onSuccess: () =>
            toast.show({ variant: "success", message: getUseSuccessMessage(target.name, kind) }),
          onError: (error) => {
            trackErrorShown(error);
            toast.show({ variant: "error", message: getUseFailedMessage(error) });
          },
        },
      );
      return;
    }
    if (simulateUseFailure) {
      toast.show({ variant: "error", message: USE_FAILED_MESSAGE });
      return;
    }
    // 지금은 화면 값에서 빼고, 0이 되면 지운다(서버도 0이면 재료를 지움)
    setIngredients((prev) =>
      prev.flatMap((item) => {
        if (item.id !== target.id) return [item];
        const remaining = Math.round((item.amount - amount) * 1000) / 1000;
        return remaining > 0 ? [{ ...item, amount: remaining }] : [];
      }),
    );
    toast.show({ variant: "success", message: getUseSuccessMessage(target.name, kind) });
  };

  const discardMutation = useDiscardIngredientsMutation();
  const isDiscarding = discardMutation.isPending;
  const canSelect = !isLoading && !isListStale && !loadError && visible.length > 0;
  // 그사이 다시 받은 목록에서 없어진 재료는 고른 것에서도 빠진다. 목록 자리에 오류 안내가 있으면(다시 받기 실패, 이전 값은 남아 있음)
  // 고른 재료가 보이지 않으므로 버릴 수 없게 비운다. 다시 받으면 고른 것이 돌아온다
  const selectedItems =
    isSelecting && canSelect ? visible.filter((item) => selectedIds.has(item.id)) : [];

  const toggleSelecting = () => {
    setIsSelecting((prev) => !prev);
    setSelectedIds(new Set());
  };
  const toggleSelected = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** items만 고른 상태로 바꾼다. 이미 딱 그만큼 골라 뒀으면 모두 푼다 */
  const toggleOnly = (items: readonly FridgeIngredient[]) => {
    const isSame =
      items.length === selectedItems.length && items.every((item) => selectedIds.has(item.id));
    setSelectedIds(new Set(isSame ? [] : items.map((item) => item.id)));
  };
  const toggleAll = () => toggleOnly(visible);
  const toggleExpired = () => {
    const expired = visible.filter((item) => item.isExpired);
    if (expired.length === 0) {
      toast.show({ variant: "error", message: NO_EXPIRED_MESSAGE });
      return;
    }
    toggleOnly(expired);
  };

  const finishDiscard = (discarded: readonly FridgeIngredient[]) => {
    setIsSelecting(false);
    setSelectedIds(new Set());
    toast.show({
      variant: "success",
      message:
        discarded.length === 1
          ? getUseSuccessMessage(discarded[0].name, "DISCARDED")
          : `재료 ${discarded.length}개를 버렸어요`,
    });
  };

  const discardSelected = async () => {
    const targets = selectedItems;
    if (targets.length === 0 || isDiscarding) return;
    basketSnackbar.dismiss();
    if (live) {
      // E26(ingredient_discarded)은 재료마다 서버가 보낸다.
      // mutate의 콜백은 응답 전에 다른 화면으로 가면 불리지 않는다. 떠난 화면은 숨겨진 채 상태가 남으므로(cacheComponents의 Activity)
      // 돌아왔을 때 고르는 상태가 그대로이고 결과도 알 수 없게 된다. 그래서 mutateAsync로 결과를 끝까지 받는다
      try {
        await discardMutation.mutateAsync(targets.map((item) => item.id));
        finishDiscard(targets);
      } catch (error) {
        // 실패하면 하나도 버려지지 않는다. 고른 것을 그대로 두어 바로 다시 누를 수 있게 한다
        trackErrorShown(error);
        toast.show({
          variant: "error",
          message:
            isApiError(error) && error.code === "INGREDIENT_NOT_FOUND"
              ? DISCARD_STALE_MESSAGE
              : USE_FAILED_MESSAGE,
        });
      }
      return;
    }
    if (simulateUseFailure) {
      toast.show({ variant: "error", message: USE_FAILED_MESSAGE });
      return;
    }
    setIngredients((prev) => prev.filter((item) => !selectedIds.has(item.id)));
    finishDiscard(targets);
  };

  const handleAddToCustom = () => {
    const target = usingIngredient;
    // 다른 화면 요소(스낵바)를 띄우기 전에 시트를 먼저 닫는다
    setUsingId(null);
    if (!target) return;
    let count: number;
    if (live) {
      count = addToCustomBasket(target.id).length;
    } else {
      const next = previewBasket.includes(target.id)
        ? previewBasket
        : [...previewBasket, target.id];
      setPreviewBasket(next);
      count = next.length;
    }
    // 토스트와 겹치지 않게 토스트는 내린다
    toast.dismiss();
    basketSnackbar.show(count);
  };

  const goToCustomRecipe = () => {
    basketSnackbar.dismiss();
    pushForward(router, CUSTOM_RECIPE_HREF);
  };

  const retry = () => {
    void listQuery.refetch();
    void summaryQuery.refetch();
  };

  const submitFeedback = (recipeId: number, recommended: boolean) => {
    setFeedbackRecipeId(null);
    if (live) submitCookFeedback(recipeId, recommended);
  };

  const storageLabel =
    placeFilter?.kind === "storage" ? getStorage(placeFilter.value).label : "재료 위치";
  const categoryLabel =
    placeFilter?.kind === "category" ? getCategory(placeFilter.value).name : "재료 종류";

  return {
    live,
    isLoading,
    showSkeleton,
    isListStale,
    /** 목록 조회 실패 문구. 없으면 null */
    loadErrorMessage: loadError ? getErrorMessage(loadError) : null,
    isRetrying: listQuery.isFetching,
    retry,
    visible,
    counts,
    total,
    isFridgeEmpty,
    titleStatus,
    titleCount,
    statusFilter,
    selectStatus,
    placeFilter,
    selectPlace,
    clearPlace,
    storageLabel,
    categoryLabel,
    sheet,
    openSheet: setSheet,
    closeSheet: () => setSheet(null),
    usingIngredient,
    openUseSheet: setUsingId,
    closeUseSheet: () => setUsingId(null),
    handleUse,
    isSelecting,
    toggleSelecting,
    /** 목록이 비었으면 고를 것이 없어 "−"를 끈다. 고르는 중에는 빠져나올 수 있게 켜 둔다 */
    isSelectToggleDisabled: isDiscarding || (!isSelecting && !isLoading && visible.length === 0),
    isSelectDisabled: isDiscarding || !canSelect,
    isSelected: (id: number) => selectedIds.has(id),
    toggleSelected,
    toggleAll,
    toggleExpired,
    isDiscarding,
    /** 하나라도 골랐으면 "재료 버리기" 영역을 띄운다. 버리는 동안에는 목록이 먼저 바뀌어도 남겨 둔다 */
    isDiscardBarShown: isSelecting && (selectedItems.length > 0 || isDiscarding),
    discardSelected,
    handleAddToCustom,
    feedbackRecipeId,
    /** 주소에서 읽은 추천 시트 레시피 id. 상태 setter라 렌더마다 같은 함수다(CookFeedbackFromUrl의 effect 의존성) */
    setFeedbackRecipeId,
    closeFeedback: () => setFeedbackRecipeId(null),
    submitFeedback,
    toast,
    basketSnackbar,
    goToCustomRecipe,
  };
}

/**
 * 요리 차감 뒤 냉장고 주소(?cookFeedbackRecipeId=)에서 레시피 id를 읽어 추천 시트를 연다.
 * 연 뒤에는 주소에서 그 값을 빼서(화면 이동 없이 주소만 바꿈) 새로 고침·다시 들어올 때 또 뜨지 않게 한다.
 * 같은 레시피를 다시 요리하고 오면 주소 값이 다시 생기므로 또 열린다.
 */
export function useCookFeedbackFromUrl(onFound: (recipeId: number) => void) {
  const searchParams = useSearchParams();
  const recipeId = parseCookFeedbackRecipeId(searchParams.get(COOK_FEEDBACK_QUERY_KEY));

  useEffect(() => {
    if (recipeId === null) return;
    onFound(recipeId);
    const url = new URL(window.location.href);
    url.searchParams.delete(COOK_FEEDBACK_QUERY_KEY);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [recipeId, onFound]);
}
