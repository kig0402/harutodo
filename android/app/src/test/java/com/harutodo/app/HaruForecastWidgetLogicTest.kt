import com.harutodo.app.ForecastTask
import com.harutodo.app.HaruForecastWidgetLogic
import com.harutodo.app.MonthEvent
import com.harutodo.app.HaruForecastWidgetLogic.SLOT_LATER
import com.harutodo.app.HaruForecastWidgetLogic.SLOT_TODAY
import com.harutodo.app.HaruForecastWidgetLogic.SELECTION_LATER
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class HaruForecastWidgetLogicTest {

    private val today = "2026-12-28" // 월요일

    private fun cal(y: Int, m: Int, d: Int): Calendar = Calendar.getInstance().apply {
        set(y, m - 1, d, 12, 0, 0)
        set(Calendar.MILLISECOND, 0)
    }

    private fun task(
        id: String,
        date: String,
        time: String = "",
        title: String = id,
        starred: Boolean = false,
        priority: String = "",
        category: String = "personal"
    ) = ForecastTask(id, date, time, title, starred, priority, category)

    // 오늘 12/28(월) 기준 내일 12/29, D+2 12/30(수), D+3 12/31(목), D+4 1/1(금), D+5 1/2(토), 이후 1/3~
    private val tasks = listOf(
        task("t1", "2026-12-28", "09:00", "오늘 회의 준비", starred = true, priority = "high", category = "work"),
        task("t2", "2026-12-28", "14:00", "오늘 장보기"),
        task("t3", "2026-12-29", "08:30", "내일 병원"),
        task("t4", "2026-12-31", "", "연말 정산", category = "work"),
        task("t5", "2027-01-05", "10:00", "내년 계획"),
        task("t6", "2027-03-01", "", "아주 먼 일"),
        task("past", "2026-12-27", "10:00", "어제 못한 일"),
        task("d6", "2027-01-03", "09:00", "D+6 경계")
    )

    @Test
    fun todayKeyFromCalendar() {
        assertEquals("2026-12-28", HaruForecastWidgetLogic.todayKey(cal(2026, 12, 28)))
        assertEquals("2027-01-01", HaruForecastWidgetLogic.addDays("2026-12-31", 1))
        assertEquals("2026-12-28", HaruForecastWidgetLogic.addDays("2027-01-01", -4))
    }

    @Test
    fun slotLabelsMatchForecastStrip() {
        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, SLOT_TODAY)
        assertEquals(7, slots.size)
        assertEquals(listOf("오늘", "내일", "수 30", "목 31", "금 1", "토 2", "이후"), slots.map { it.label })
        // 요일 번호: 일=1 ... 토=7
        assertEquals(listOf(2, 3, 4, 5, 6, 7, 0), slots.map { it.weekday })
        // 날짜키
        assertEquals("2026-12-28", slots[0].dateKey)
        assertEquals("2027-01-02", slots[5].dateKey)
        assertEquals("", slots[6].dateKey)
        // 오늘 슬롯만 active
        assertEquals(listOf(true, false, false, false, false, false, false), slots.map { it.active })
    }

    @Test
    fun slotCountsMatchDateFilters() {
        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, SLOT_TODAY)
        // 오늘 2, 내일 1, 수 0, 목 1, 금 0, 토 0, 이후(1/3~) 3 (1/3, 1/5, 3/1). 과거(12/27)는 어느 칸에도 없음
        assertEquals(listOf(2, 1, 0, 1, 0, 0, 3), slots.map { it.count })
        assertEquals(2 + 1 + 1 + 3, slots.sumOf { it.count })
        // 빈 데이터
        val empty = HaruForecastWidgetLogic.buildSlots(today, emptyList(), SLOT_LATER)
        assertEquals(listOf(0, 0, 0, 0, 0, 0, 0), empty.map { it.count })
        assertEquals(SLOT_LATER, empty.indexOfFirst { it.active })
    }

    @Test
    fun activeSlotHighlight() {
        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, 3)
        assertEquals(3, slots.indexOfFirst { it.active })
        assertEquals(1, slots.count { it.active })
    }

    @Test
    fun detailTitles() {
        assertEquals("오늘 · 12/28 (월)", HaruForecastWidgetLogic.detailTitle(today, 0))
        assertEquals("내일 · 12/29 (화)", HaruForecastWidgetLogic.detailTitle(today, 1))
        assertEquals("모레 · 12/30 (수)", HaruForecastWidgetLogic.detailTitle(today, 2))
        assertEquals("12/31 (목)", HaruForecastWidgetLogic.detailTitle(today, 3))
        assertEquals("1/1 (금)", HaruForecastWidgetLogic.detailTitle(today, 4))
        assertEquals("1/2 (토)", HaruForecastWidgetLogic.detailTitle(today, 5))
        assertEquals("이후 예정된 일정·할 일", HaruForecastWidgetLogic.detailTitle(today, 6))
    }

    @Test
    fun tasksForSlotFiltersAndSorts() {
        val todayTasks = HaruForecastWidgetLogic.tasksForSlot(today, 0, tasks)
        assertEquals(listOf("t1", "t2"), todayTasks.map { it.id })

        val tomorrow = HaruForecastWidgetLogic.tasksForSlot(today, 1, tasks)
        assertEquals(listOf("t3"), tomorrow.map { it.id })

        val emptyDay = HaruForecastWidgetLogic.tasksForSlot(today, 2, tasks)
        assertTrue(emptyDay.isEmpty())

        // 시간 없는 할 일은 맨 뒤
        val unsorted = listOf(
            task("a", "2026-12-28", "", "시간 없음"),
            task("b", "2026-12-28", "18:00", "저녁"),
            task("c", "2026-12-28", "07:30", "아침")
        )
        assertEquals(listOf("c", "b", "a"), HaruForecastWidgetLogic.tasksForSlot(today, 0, unsorted).map { it.id })

        // 이후: 날짜순 → 시간순, 기준은 today+6 = 2027-01-03
        val later = HaruForecastWidgetLogic.tasksForSlot(today, SLOT_LATER, tasks)
        assertEquals(listOf("d6", "t5", "t6"), later.map { it.id })
        // 과거 할 일은 어떤 슬롯에도 나오지 않는다
        for (slot in 0 until 7) {
            assertFalse(HaruForecastWidgetLogic.tasksForSlot(today, slot, tasks).any { it.id == "past" })
        }
    }

    @Test
    fun d5D6Boundary() {
        // today+5(1/2)는 5번 칸, today+6(1/3)은 5번이 아니라 이후 칸
        val boundary = listOf(task("d5", "2027-01-02"), task("d6", "2027-01-03"))
        val slots = HaruForecastWidgetLogic.buildSlots(today, boundary, SLOT_TODAY)
        assertEquals(1, slots[5].count)
        assertEquals(1, slots[6].count)
        assertEquals(listOf("d5"), HaruForecastWidgetLogic.tasksForSlot(today, 5, boundary).map { it.id })
        assertEquals(listOf("d6"), HaruForecastWidgetLogic.tasksForSlot(today, 6, boundary).map { it.id })
    }

    @Test
    fun slotSelectionKeyAndNormalization() {
        assertEquals("2026-12-28", HaruForecastWidgetLogic.slotDateKey(today, 0))
        assertEquals("2026-12-29", HaruForecastWidgetLogic.slotDateKey(today, 1))
        assertEquals("2027-01-02", HaruForecastWidgetLogic.slotDateKey(today, 5))
        assertEquals(SELECTION_LATER, HaruForecastWidgetLogic.slotDateKey(today, 6))

        // 선택 없음 → 오늘(0), changed=false
        val fresh = HaruForecastWidgetLogic.resolveSelection(today, null)
        assertEquals(0, fresh.slot)
        assertEquals(today, fresh.selectionKey)
        assertFalse(fresh.changed)

        // 오늘·D+2·D+5·이후 선택
        assertEquals(0, HaruForecastWidgetLogic.resolveSelection(today, "2026-12-28").slot)
        assertEquals(3, HaruForecastWidgetLogic.resolveSelection(today, "2026-12-31").slot)
        assertFalse(HaruForecastWidgetLogic.resolveSelection(today, "2026-12-31").changed)
        assertEquals(5, HaruForecastWidgetLogic.resolveSelection(today, "2027-01-02").slot)
        val later = HaruForecastWidgetLogic.resolveSelection(today, SELECTION_LATER)
        assertEquals(6, later.slot)
        assertFalse(later.changed)
        // D+6 이상 저장돼 있으면 이후로 정규화
        val normalizedLater = HaruForecastWidgetLogic.resolveSelection(today, "2027-01-03")
        assertEquals(6, normalizedLater.slot)
        assertEquals(SELECTION_LATER, normalizedLater.selectionKey)
        assertTrue(normalizedLater.changed)
    }

    @Test
    fun midnightBoundaryKeepsPickedDateOrResetsToToday() {
        // 12/28에 "수 30"을 골랐고 자정이 지나 12/29가 되면 → 같은 날짜(12/30)가 '내일' 칸(1번)으로 이동
        val afterOneDay = HaruForecastWidgetLogic.resolveSelection("2026-12-29", "2026-12-30")
        assertEquals(1, afterOneDay.slot)
        assertEquals("2026-12-30", afterOneDay.selectionKey)
        assertFalse(afterOneDay.changed)

        // 12/28에 "토 2"를 골랐고 12/31이 되면 → offset=2 → 2번 칸, 라벨은 "토 2" 그대로
        val mid = HaruForecastWidgetLogic.resolveSelection("2026-12-31", "2027-01-02")
        assertEquals(2, mid.slot)
        val labels = HaruForecastWidgetLogic.buildSlots("2026-12-31", emptyList(), mid.slot)
        assertEquals("토 2", labels[mid.slot].label)

        // 12/28에 "오늘"을 골랐고 자정이 지나 12/29가 되면 → 지난 날짜이므로 새 오늘(0번)로 리셋 + 저장키 갱신
        val rolled = HaruForecastWidgetLogic.resolveSelection("2026-12-29", "2026-12-28")
        assertEquals(0, rolled.slot)
        assertEquals("2026-12-29", rolled.selectionKey)
        assertTrue(rolled.changed)

        // 저장된 날짜가 오늘 기준 D+5를 넘어가면(예: 기기 시계가 뒤로 감김) → 이후(6)로 정규화
        val farLater = HaruForecastWidgetLogic.resolveSelection("2026-12-28", "2027-01-07")
        assertEquals(6, farLater.slot)
        assertEquals(SELECTION_LATER, farLater.selectionKey)
        assertTrue(farLater.changed)

        // 선택 후 날짜가 바뀌어도 '오늘' 슬롯은 항상 그날 날짜다
        val nextDaySlots = HaruForecastWidgetLogic.buildSlots("2026-12-29", emptyList(), 0)
        assertEquals("오늘", nextDaySlots[0].label)
        assertEquals("2026-12-29", nextDaySlots[0].dateKey)
        assertEquals(listOf("오늘", "내일", "목 31", "금 1", "토 2", "일 3", "이후"), nextDaySlots.map { it.label })
    }

    @Test
    fun yearBoundaryLabels() {
        // 2026-12-30(수) 기준: 내일 12/31(목), D+2 1/1(금) → "모레 · 1/1 (금)"
        val slots = HaruForecastWidgetLogic.buildSlots("2026-12-30", emptyList(), 0)
        assertEquals(listOf("오늘", "내일", "금 1", "토 2", "일 3", "월 4", "이후"), slots.map { it.label })
        assertEquals("모레 · 1/1 (금)", HaruForecastWidgetLogic.detailTitle("2026-12-30", 2))
        assertEquals("1/4 (월)", HaruForecastWidgetLogic.detailTitle("2026-12-30", 5))
    }

    @Test
    fun rowDateLabelAndTitlePrefix() {
        // '이후' 슬롯 행은 날짜(MM/dd), 날짜별 슬롯 행은 표시하지 않음
        assertEquals("01/05", HaruForecastWidgetLogic.rowDateLabel(task("x", "2027-01-05"), SLOT_LATER))
        assertEquals("03/01", HaruForecastWidgetLogic.rowDateLabel(task("x", "2027-03-01"), SLOT_LATER))
        assertEquals("", HaruForecastWidgetLogic.rowDateLabel(task("x", "2027-01-05"), 0))
        assertEquals("", HaruForecastWidgetLogic.rowDateLabel(task("x", "2027-01-05"), 5))

        assertEquals("★ ❗ ", HaruForecastWidgetLogic.titlePrefix(task("x", today, starred = true, priority = "high")))
        assertEquals("★ ", HaruForecastWidgetLogic.titlePrefix(task("x", today, starred = true)))
        assertEquals("❗ ", HaruForecastWidgetLogic.titlePrefix(task("x", today, priority = "high")))
        assertEquals("", HaruForecastWidgetLogic.titlePrefix(task("x", today, priority = "medium")))
    }

    @Test
    fun quickAddDateFollowsSelectedSlot() {
        // 오늘·내일·목 31(D+3)·D+5·이후(D+6)
        assertEquals("2026-12-28", HaruForecastWidgetLogic.quickAddDate(today, SLOT_TODAY))
        assertEquals("2026-12-29", HaruForecastWidgetLogic.quickAddDate(today, 1))
        assertEquals("2026-12-31", HaruForecastWidgetLogic.quickAddDate(today, 3))
        assertEquals("2027-01-02", HaruForecastWidgetLogic.quickAddDate(today, 5))
        assertEquals("2027-01-03", HaruForecastWidgetLogic.quickAddDate(today, SLOT_LATER))
        // 날짜 칸 슬롯은 slotDateKey와 같은 절대 날짜
        for (slot in 0..5) {
            assertEquals(HaruForecastWidgetLogic.slotDateKey(today, slot), HaruForecastWidgetLogic.quickAddDate(today, slot))
        }
        // 연말 경계: 12/31 + 6일 = 1/6
        assertEquals("2027-01-06", HaruForecastWidgetLogic.quickAddDate("2026-12-31", SLOT_LATER))
        // 범위를 벗어난 슬롯도 안전하게 클램프
        assertEquals("2026-12-28", HaruForecastWidgetLogic.quickAddDate(today, -3))
        assertEquals("2027-01-03", HaruForecastWidgetLogic.quickAddDate(today, 99))
    }

    @Test
    fun quickAddUriKeyDiffersByWidgetDateAndKind() {
        val a = HaruForecastWidgetLogic.quickAddUriKey("forecast", 7, "2026-12-31")
        val b = HaruForecastWidgetLogic.quickAddUriKey("forecast", 7, "2027-01-03")
        val c = HaruForecastWidgetLogic.quickAddUriKey("forecast", 8, "2026-12-31")
        val d = HaruForecastWidgetLogic.quickAddUriKey("month", 7, "2026-12-31")
        assertEquals(4, setOf(a, b, c, d).size)
        assertNotEquals(a, b)
        assertNotEquals(a, c)
        assertNotEquals(a, d)
        assertTrue(a.contains("/7/"))
        assertTrue(a.endsWith("2026-12-31"))
        // 같은 위젯·날짜는 다른 슬롯 선택이 같은 날짜를 가리킬 때도 같은 URI
        assertEquals(a, HaruForecastWidgetLogic.quickAddUriKey("forecast", 7, "2026-12-31"))
    }

    @Test
    fun selectionResolvesQuickAddDateAfterSlotClick() {
        // 목 31(슬롯 3) 선택 → 빠른 추가 날짜 2026-12-31
        val sel = HaruForecastWidgetLogic.resolveSelection(today, "2026-12-31")
        assertEquals(3, sel.slot)
        assertEquals("2026-12-31", HaruForecastWidgetLogic.quickAddDate(today, sel.slot))
        // 이후(6) 선택 → 빠른 추가 날짜 D+6 = 2027-01-03
        val later = HaruForecastWidgetLogic.resolveSelection(today, SELECTION_LATER)
        assertEquals(6, later.slot)
        assertEquals("2027-01-03", HaruForecastWidgetLogic.quickAddDate(today, later.slot))
        // 자정이 지나 12/29가 되면 선택한 12/31은 슬롯 2 → 빠른 추가 날짜는 그대로 12/31
        val nextDay = HaruForecastWidgetLogic.resolveSelection("2026-12-29", "2026-12-31")
        assertEquals(2, nextDay.slot)
        assertEquals("2026-12-31", HaruForecastWidgetLogic.quickAddDate("2026-12-29", nextDay.slot))
    }

    @Test
    fun isValidDateKeyIsStrict() {
        assertTrue(HaruForecastWidgetLogic.isValidDateKey("2026-12-31"))
        assertTrue(HaruForecastWidgetLogic.isValidDateKey("2028-02-29")) // 윤년
        assertFalse(HaruForecastWidgetLogic.isValidDateKey("2026-02-29"))
        assertFalse(HaruForecastWidgetLogic.isValidDateKey("2026-13-01"))
        assertFalse(HaruForecastWidgetLogic.isValidDateKey("2026-1-5"))
        assertFalse(HaruForecastWidgetLogic.isValidDateKey(""))
        assertFalse(HaruForecastWidgetLogic.isValidDateKey(null))
    }

    // -----------------------------------------------------------------
    // 일정(monthEvents) + 할 일 혼합
    // -----------------------------------------------------------------

    private fun event(
        date: String,
        title: String,
        time: String = "",
        allDay: Boolean = false,
        holiday: Boolean = false
    ) = MonthEvent(date, if (allDay) "종일" else time, title, allDay, holiday)

    private val events = listOf(
        event("2026-12-28", "오늘 일정", "10:00"),
        event("2026-12-29", "내일 일정", allDay = true),
        event("2026-12-31", "저녁 약속", "18:00"),
        event("2027-01-04", "병원", "09:00"),
        event("2027-01-10", "모임", allDay = true),
        event("2026-12-20", "지난 일정", "11:00")
    )

    @Test
    fun slotCountsIncludeEvents() {
        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, SLOT_TODAY, events)
        // 할 일 [2,1,0,1,0,0,3] + 일정 [1,1,0,1,0,0,2]. 과거(12/20) 일정은 어느 칸에도 없다
        assertEquals(listOf(3, 2, 0, 2, 0, 0, 5), slots.map { it.count })
        assertEquals(3 + 2 + 2 + 5, slots.sumOf { it.count })
        // 일정만 있는 슬롯(내일)도 개수에 포함된다
        val tomorrow = HaruForecastWidgetLogic.buildSlots(today, emptyList(), SLOT_TODAY, events)
        assertEquals(1, tomorrow[0].count)
        assertEquals(1, tomorrow[1].count)
    }

    @Test
    fun eventsForDateIncludesHolidayAndPrefersRegularEvent() {
        // 공휴일은 HaruMonthWidget 과 같이 포함되되 일반 일정 뒤에 표시
        val mixed = HaruForecastWidgetLogic.eventsForDate(
            "2026-12-25",
            listOf(
                event("2026-12-25", "성탄절", allDay = true, holiday = true),
                event("2026-12-25", "아침 교회", "08:00")
            )
        )
        assertEquals(listOf("아침 교회", "성탄절"), mixed.map { it.title })
        assertEquals(listOf(false, true), mixed.map { it.holiday })

        // 같은 이름(공휴일 이름을 포함)의 일반 일정이 있으면 공휴일 항목은 중복으로 넣지 않는다
        val deduped = HaruForecastWidgetLogic.eventsForDate(
            "2026-12-25",
            listOf(
                event("2026-12-25", "성탄절", allDay = true, holiday = true),
                event("2026-12-25", "성탄절 가족 식사", "12:00")
            )
        )
        assertEquals(listOf("성탄절 가족 식사"), deduped.map { it.title })

        // 똑같은 일정이 두 번 들어와도 한 번만
        val dup = HaruForecastWidgetLogic.eventsForDate(
            "2026-12-31",
            listOf(
                event("2026-12-31", "저녁 약속", "18:00"),
                event("2026-12-31", "저녁 약속", "18:00")
            )
        )
        assertEquals(1, dup.size)

        // 공휴일만 있는 날도 일정으로 포함된다
        val holidayOnly = HaruForecastWidgetLogic.eventsForDate(
            "2027-01-01", listOf(event("2027-01-01", "신정", allDay = true, holiday = true))
        )
        assertEquals(1, holidayOnly.size)
        assertEquals("종일", holidayOnly[0].time)
        assertTrue(holidayOnly[0].holiday)
    }

    @Test
    fun itemsForSlotOrdersEventsThenTasks() {
        val dayEvents = listOf(
            event("2026-12-28", "임시공휴일", allDay = true, holiday = true),
            event("2026-12-28", "오전 회의", "09:00"),
            event("2026-12-28", "종일 행사", allDay = true)
        )
        val items = HaruForecastWidgetLogic.itemsForSlot(today, SLOT_TODAY, tasks, dayEvents)
        // 일반 일정(종일 → 09:00) → 공휴일 → 할 일(09:00 → 14:00)
        assertEquals(
            listOf("종일 행사", "오전 회의", "임시공휴일", "오늘 회의 준비", "오늘 장보기"),
            items.map { it.title }
        )
        assertEquals(listOf("event", "event", "event", "task", "task"), items.map { it.kind })
        assertEquals(listOf("종일", "09:00", "종일", "09:00", "14:00"), items.map { it.time })
        assertEquals(listOf(false, false, true, false, false), items.map { it.holiday })
        // 할 일만 ★/❗ 접두가 붙는다
        assertEquals("★ ❗ 오늘 회의 준비", HaruForecastWidgetLogic.displayTitle(items[3]))
        assertEquals("임시공휴일", HaruForecastWidgetLogic.displayTitle(items[2]))
        // 일정은 1탭 완료용 taskId 가 없다
        assertEquals("", items[0].taskId)
        assertEquals("t1", items[3].taskId)
        assertEquals("work", items[3].category)
    }

    @Test
    fun eventOnlyAndEmptyDay() {
        val eventOnly = listOf(event("2026-12-30", "치과 예약", "15:00"))
        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, 2, eventOnly)
        assertEquals(1, slots[2].count)
        val items = HaruForecastWidgetLogic.itemsForSlot(today, 2, tasks, eventOnly)
        assertEquals(1, items.size)
        assertEquals("event", items[0].kind)
        assertEquals("15:00", items[0].time)
        assertEquals("", HaruForecastWidgetLogic.rowDateLabel(items[0].date, 2))

        // 빈 날: 할 일도 일정도 없음
        val emptySlots = HaruForecastWidgetLogic.buildSlots(today, tasks, 4, eventOnly)
        assertEquals(0, emptySlots[4].count)
        assertTrue(HaruForecastWidgetLogic.itemsForSlot(today, 4, tasks, eventOnly).isEmpty())
    }

    @Test
    fun laterSlotIncludesEventsAndTasksByDate() {
        val laterEvents = listOf(
            event("2027-01-05", "오후 일정", "15:00"),
            event("2027-01-05", "종일 일정", allDay = true),
            event("2027-01-03", "D+6 일정", "08:00"),
            event("2027-01-02", "D+5 일정", "08:00")
        )
        val items = HaruForecastWidgetLogic.itemsForSlot(today, SLOT_LATER, tasks, laterEvents)
        // D+5(1/2)는 5번 칸 전용이므로 이후에는 안 들어온다
        assertEquals(
            listOf(
                "2027-01-03|event|D+6 일정",
                "2027-01-03|task|D+6 경계",
                "2027-01-05|event|종일 일정",
                "2027-01-05|event|오후 일정",
                "2027-01-05|task|내년 계획",
                "2027-03-01|task|아주 먼 일"
            ),
            items.map { "${it.date}|${it.kind}|${it.title}" }
        )
        // 이후 슬롯 행에는 날짜(MM/dd)를 붙인다
        assertEquals("01/03", HaruForecastWidgetLogic.rowDateLabel(items[0].date, SLOT_LATER))
        assertEquals("01/05", HaruForecastWidgetLogic.rowDateLabel(items[2].date, SLOT_LATER))
        assertEquals("03/01", HaruForecastWidgetLogic.rowDateLabel(items[5].date, SLOT_LATER))

        val slots = HaruForecastWidgetLogic.buildSlots(today, tasks, SLOT_LATER, laterEvents)
        // 이후: 할 일 3(d6,t5,t6) + 일정 3(1/3, 1/5 2건)
        assertEquals(6, slots[6].count)
        // D+5 슬롯에는 1/2 일정이 따로 들어간다
        assertEquals(1, slots[5].count)
    }
}
