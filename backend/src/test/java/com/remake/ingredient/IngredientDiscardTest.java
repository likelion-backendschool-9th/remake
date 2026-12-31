package com.remake.ingredient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.remake.global.web.LoginUserIdArgumentResolver;
import com.remake.support.IntegrationTestSupport;

// 고른 재료 한꺼번에 버리기(API 74). 기록·금액·이벤트는 하나씩 버릴 때(API 18)와 같아야 한다. 오늘은 시험용 시계의 2026-03-04이다.
class IngredientDiscardTest extends IntegrationTestSupport {

	private static final String URL = "/api/v1/user/ingredients/discard";
	private static final LocalDate TODAY = LocalDate.of(2026, 3, 4);

	@Autowired
	private PlatformTransactionManager transactionManager;

	private Long me;
	private Long other;

	@BeforeEach
	void setUpUsers() {
		me = createUser();
		other = createUser();
	}

	/** 처음 양과 남은 양을 따로 정한 재료(팩). 소비기한은 daysLeft일 뒤 */
	private Long ingredient(Long userId, String name, int daysLeft, String initial, String left, Long price) {
		Long id = createIngredient(userId, "DAIRY_EGG", name, TODAY.plusDays(daysLeft), price);
		jdbcTemplate.update("UPDATE ingredients SET amount = ?, initial_amount = ?, unit = 'PACK' WHERE id = ?",
				new BigDecimal(left), new BigDecimal(initial), id);
		return id;
	}

	private Long ingredient(Long userId, String name, int daysLeft, Long price) {
		return ingredient(userId, name, daysLeft, "4", "4", price);
	}

	private MockHttpServletRequestBuilder discard(Long userId, Long... ids) {
		return discard(userId, "{ \"ids\": " + Arrays.toString(ids) + " }");
	}

	private MockHttpServletRequestBuilder discard(Long userId, String body) {
		return post(URL).requestAttr(LoginUserIdArgumentResolver.ATTRIBUTE, userId)
				.contentType(MediaType.APPLICATION_JSON).content(body);
	}

	private List<Long> leftIds() {
		return jdbcTemplate.queryForList("SELECT id FROM ingredients ORDER BY id", Long.class);
	}

	private long count(String table) {
		return jdbcTemplate.queryForObject("SELECT count(*) FROM " + table, Long.class);
	}

	@Test
	void 고른_재료만_남은_양을_모두_버리고_기록과_금액을_재료마다_남긴다() throws Exception {
		Long milk = ingredient(me, "우유", -1, 4000L);
		// 4팩 중 1팩은 이미 썼다. 남은 3팩만 버린다
		Long cheese = ingredient(me, "치즈", -2, "4", "3", 8000L);
		Long egg = ingredient(me, "계란", 0, null);
		Long kept = ingredient(me, "버터", 5, 5000L);

		mockMvc.perform(discard(me, egg, milk, cheese)).andExpect(status().isNoContent());

		assertThat(leftIds()).containsExactly(kept);
		Map<String, Map<String, Object>> logs = jdbcTemplate.queryForList("SELECT * FROM ingredient_logs").stream()
				.collect(Collectors.toMap(log -> (String) log.get("name"), log -> log));
		assertThat(logs).containsOnlyKeys("우유", "치즈", "계란");
		assertThat(logs.values()).allSatisfy(log -> {
			assertThat(log.get("type")).isEqualTo("DISCARDED");
			assertThat(log.get("user_id")).isEqualTo(me);
			assertThat(log.get("ingredient_id")).isNull();
		});
		assertThat((BigDecimal) logs.get("우유").get("amount")).isEqualByComparingTo("4");
		assertThat(logs.get("우유").get("cost_amount")).isEqualTo(4000L);
		assertThat((BigDecimal) logs.get("치즈").get("amount")).isEqualByComparingTo("3");
		assertThat(logs.get("치즈").get("cost_amount")).isEqualTo(6000L);
		assertThat(logs.get("계란").get("cost_amount")).isNull();
	}

	@Test
	void 묶인_재료는_id_하나로_원본을_모두_버리고_이벤트는_묶음마다_한_번_보낸다() throws Exception {
		Long first = ingredient(me, "우유", -1, 4000L);
		Long cheese = ingredient(me, "치즈", -1, null);
		Long second = ingredient(me, "우유", -1, "2", "1", 2000L);
		Long otherDate = ingredient(me, "우유", 3, 4000L);

		// 같은 묶음의 id를 여러 개 보내거나 같은 id를 되풀이해도 한 번만 버린다
		mockMvc.perform(discard(me, second, first, cheese, cheese)).andExpect(status().isNoContent());

		assertThat(leftIds()).containsExactly(otherDate);
		assertThat(jdbcTemplate.queryForList("SELECT cost_amount FROM ingredient_logs WHERE name = '우유' ORDER BY id",
				Long.class)).containsExactly(4000L, 1000L);
		awaitEventWrites();
		List<String> events = jdbcTemplate.queryForList(
				"SELECT properties::text FROM events WHERE event_name = 'ingredient_discarded'", String.class);
		assertThat(events).hasSize(2).hasSize((int) count("events"));
		assertThat(events).anySatisfy(props -> assertThat(props).contains("\"cost_amount\": 5000", "\"has_price\": true",
				"\"used_ratio\": 0.83", "\"expiry_status\": \"danger\""));
		assertThat(events).anySatisfy(props -> assertThat(props).contains("\"has_price\": false")
				.doesNotContain("cost_amount"));
		assertThat(events).allSatisfy(props -> assertThat(props).doesNotContain("우유", "치즈"));
	}

	@Test
	void 하나라도_없으면_404이고_아무것도_버리지_않는다() throws Exception {
		Long milk = ingredient(me, "우유", -1, 4000L);
		Long theirs = ingredient(other, "우유", -1, 4000L);

		for (Long missing : List.of(theirs, 999_999L)) {
			mockMvc.perform(discard(me, milk, missing))
					.andExpect(status().isNotFound())
					.andExpect(jsonPath("$.code").value("INGREDIENT_NOT_FOUND"));
		}
		mockMvc.perform(discard(me, 999_999L)).andExpect(status().isNotFound());

		assertThat(leftIds()).containsExactly(milk, theirs);
		assertThat(count("ingredient_logs")).isZero();
		awaitEventWrites();
		assertThat(count("events")).isZero();
	}

	@ParameterizedTest
	@ValueSource(strings = { "{}", "{ \"ids\": [] }", "{ \"ids\": [null] }", "{ \"ids\": [0] }" })
	void 고른_재료가_없거나_id가_잘못되면_INVALID_INPUT이다(String body) throws Exception {
		mockMvc.perform(discard(me, body))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("INVALID_INPUT"));
	}

	@Test
	void 로그인_정보가_없으면_401이다() throws Exception {
		mockMvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content("{ \"ids\": [1] }"))
				.andExpect(status().isUnauthorized());
	}

	@Test
	void 겹치는_재료를_동시에_버려도_한쪽만_성공하고_기록이_두_번_남지_않는다() throws Exception {
		for (int round = 0; round < 10; round++) {
			jdbcTemplate.update("DELETE FROM ingredient_logs");
			jdbcTemplate.update("DELETE FROM ingredients");
			// 두 묶음의 원본 id가 섞여 있어, 묶음마다 차례로 잠그면 서로 기다리다 멈출 수 있는 순서다
			Long milk = ingredient(me, "우유", -1, null);
			Long cheese = ingredient(me, "치즈", -1, null);
			Long cheeseLater = ingredient(me, "치즈", -1, null);
			Long milkLater = ingredient(me, "우유", -1, null);

			List<Integer> statuses = concurrently(discard(me, milk, cheese), discard(me, cheeseLater, milkLater));

			assertThat(statuses).containsExactlyInAnyOrder(204, 404);
			assertThat(count("ingredients")).isZero();
			assertThat(count("ingredient_logs")).isEqualTo(4);
		}
	}

	@Test
	void 임박_알림_배치가_같은_재료의_알림을_넣는_중이어도_교착_없이_버린다() throws Exception {
		// 배치는 한 트랜잭션에서 소비기한 순으로 알림을 넣고, 넣은 재료 행을 끝날 때까지 잡는다(외래 키 확인).
		// 등록한 순서와 소비기한 순서가 반대인 재료를 버리는 중에 배치가 다음 재료로 넘어가는 상황을 그대로 만든다
		Long later = ingredient(me, "우유", 3, null);
		Long sooner = ingredient(me, "치즈", 0, null);
		ExecutorService pool = Executors.newSingleThreadExecutor();
		try {
			Future<Integer> discarding = new TransactionTemplate(transactionManager).execute(batch -> {
				insertExpirySoon(sooner);
				Future<Integer> request = pool
						.submit(() -> mockMvc.perform(discard(me, later, sooner)).andReturn().getResponse().getStatus());
				awaitLockWait();
				insertExpirySoon(later);
				return request;
			});

			assertThat(discarding.get(10, TimeUnit.SECONDS)).isEqualTo(204);
			assertThat(leftIds()).isEmpty();
			assertThat(count("notifications")).isEqualTo(2);
		} finally {
			pool.shutdownNow();
		}
	}

	private void insertExpirySoon(Long ingredientId) {
		jdbcTemplate.update("INSERT INTO notifications (user_id, type, ingredient_id, message, created_at) "
				+ "VALUES (?, 'EXPIRY_SOON', ?, '임박', now())", me, ingredientId);
	}

	/** 다른 트랜잭션이 잠금을 기다리기 시작할 때까지 기다린다 */
	private void awaitLockWait() {
		long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
		while (jdbcTemplate.queryForObject("SELECT count(*) FROM pg_locks WHERE NOT granted", Long.class) == 0) {
			assertThat(System.nanoTime()).as("버리기 요청이 잠금을 기다리지 않음").isLessThan(deadline);
			Thread.onSpinWait();
		}
	}

	private List<Integer> concurrently(MockHttpServletRequestBuilder... requests) throws Exception {
		ExecutorService pool = Executors.newFixedThreadPool(requests.length);
		CyclicBarrier start = new CyclicBarrier(requests.length);
		try {
			List<Future<Integer>> futures = new ArrayList<>();
			for (MockHttpServletRequestBuilder request : requests) {
				futures.add(pool.submit(() -> {
					start.await();
					return mockMvc.perform(request).andReturn().getResponse().getStatus();
				}));
			}
			List<Integer> statuses = new ArrayList<>();
			for (Future<Integer> future : futures) {
				statuses.add(future.get());
			}
			return statuses;
		} finally {
			pool.shutdownNow();
		}
	}
}
