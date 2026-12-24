import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("./nav-transition.ts", import.meta.url))],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  historyDirection,
  planDirection,
  pushForward,
  replaceBack,
  replaceInstantly,
  takeDirection,
} = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

globalThis.window = { location: { href: "http://localhost/user/setting/profile" } };

const FRIDGE = "/user/fridge/ingredients";
const RECIPES = "/user/recipe/saved-recipes";
const CART = "/user/cart/cart-items";
const SETTINGS = "/user/setting/profile";
const router = { push: () => {}, replace: () => {} };

test("상단 탭끼리는 탭 순서대로 들어오는 쪽을 정한다", () => {
  assert.equal(takeDirection(FRIDGE, RECIPES), "tab-next");
  assert.equal(takeDirection(CART, FRIDGE), "tab-prev");
});

test("나머지는 따로 정하지 않아도 앞으로 간다", () => {
  assert.equal(takeDirection(FRIDGE, SETTINGS), "forward");
  assert.equal(takeDirection(SETTINGS, FRIDGE), "forward");
});

test("router로 옮길 때 정해 둔 방향을 쓰고, 그다음 이동에는 남지 않는다", () => {
  replaceBack(router, `${FRIDGE}?sort=expiry`);
  assert.equal(takeDirection(SETTINGS, FRIDGE), "back");
  assert.equal(takeDirection(SETTINGS, FRIDGE), "forward");

  pushForward(router, SETTINGS);
  assert.equal(takeDirection(FRIDGE, SETTINGS), "forward");
});

test("거쳐 가기만 하는 화면은 효과 없이 바꾼다", () => {
  replaceInstantly(router, `${RECIPES}?customResult=1`);
  assert.equal(takeDirection("/user/recipe/custom", RECIPES), null);
});

test("정해 둔 뒤에 다른 화면으로 갔으면 정해 둔 방향을 버린다", () => {
  replaceBack(router, FRIDGE);
  assert.equal(takeDirection(FRIDGE, CART), "tab-next");
  assert.equal(takeDirection(SETTINGS, FRIDGE), "forward");
});

test("뒤로·앞으로 가기는 방문 기록의 앞뒤로 방향을 정한다", () => {
  const list = { pathname: FRIDGE, index: 3 };
  const settings = { pathname: SETTINGS, index: 4 };
  assert.equal(historyDirection(settings, list), "back");
  assert.equal(historyDirection(list, settings), "forward");

  planDirection(FRIDGE, historyDirection(settings, list));
  assert.equal(takeDirection(SETTINGS, FRIDGE), "back");
});

test("상단 탭끼리는 뒤로 가도 탭 순서를 따른다", () => {
  // 장바구니를 본 뒤 냉장고를 눌렀다가 뒤로 가면, 장바구니는 오른쪽 탭이라 오른쪽에서 들어온다
  assert.equal(
    historyDirection({ pathname: FRIDGE, index: 4 }, { pathname: CART, index: 3 }),
    "tab-next",
  );
});
