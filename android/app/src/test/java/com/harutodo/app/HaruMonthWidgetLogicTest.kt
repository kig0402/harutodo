import com.harutodo.app.ForecastTask
import com.harutodo.app.HaruForecastWidgetLogic
import com.harutodo.app.HaruMonthTextWidgetProvider
import com.harutodo.app.HaruMonthWidgetLogic
import com.harutodo.app.HaruMonthWidgetProvider
import com.harutodo.app.MonthAgendaItem
import com.harutodo.app.MonthCell
import com.harutodo.app.MonthEvent
import com.harutodo.app.MonthState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class HaruMonthWidgetLogicTest {

    private val today = "2026-12-28" // 월요일

    private fun task(
        id: String,
        date: String,
        time: String = "",
        title: String = id,
        starred: Boolean = false,
        priority: String = "",
        category: String = "personal"
    ) = ForecastTask(id, date, time, title, starred, priority, category)

    private fun event(
        date: String,
        title: String,
        time: String = "종일",
        allDay: Boolean = true,
        holiday: Boolean = false
    ) = MonthEvent(date, time, title, allDay, holiday)

    private fun cellOf(cells: List<MonthCell>, dateKey: String): MonthCell =
        cells.first { it.dateKey == dateKey }

    @Test
    fun december2026GridIs42CellsSundayFirst() {
        val cells = HaruMonthWidgetLogic.buildGrid("2026-12", today, today, emptyList(), emptyList())
        assertEquals(42, cells.size)
        assertEquals(6, HaruMonthWidgetLogic.WEEK_COUNT)
        // 2026-12-01(화) → 앞뒤 포함 2026-11-29(일) 시작, 2027-01-09(토) 끝
        assertEquals("2026-11-29", cells.first().dateKey)
        assertEquals(Calendar.SUNDAY, cells.first().weekday)
        assertEquals("2027-01-09", cells.last().dateKey)
        assertEquals(Calendar.SATURDAY, cells.last().weekday)
        // 각 주 일요일은 인덱스 0,7,14,21,28,35
        assertEquals(Calendar.SUNDAY, cells[7].weekday)
        assertEquals(Calendar.SUNDAY, cells[35].weekday)
        assertEquals(31, cells.count { it.inMonth })
        assertEquals("2026-12-01", cells[2].dateKey)
        assertEquals("2026-12-31", cells[32].dateKey)
        assertEquals("2027-01-01", cells[33].dateKey)
        // 42칸 중 이번 달 밖은 흐리게 표시할 대상
        assertEquals(11, cells.count { !it.inMonth })
        // 오늘·선택 표시
        val todayCell = cellOf(cells, "2026-12-28")
        assertTrue(todayCell.isToday)
        assertTrue(todayCell.isSelected)
        assertEquals(2, HaruMonthWidgetLogic.cellHighlight(todayCell))
    }

    @Test
    fun january2027AndLeapFebruary2028() {
        val jan = HaruMonthWidgetLogic.buildGrid("2027-01", today, "2027-01-01", emptyList(), emptyList())
        assertEquals(42, jan.size)
        // 2027-01-01(금) → 2026-12-27(일) 시작, 2027-02-06(토) 끝
        assertEquals("2026-12-27", jan.first().dateKey)
        assertEquals("2027-02-06", jan.last().dateKey)
        assertEquals("2027-01-01", jan[5].dateKey)
        assertEquals("2027-01-31", jan[35].dateKey)
        assertEquals(31, jan.count { it.inMonth })
        // 이전 달/다음 달 칸
        assertFalse(cellOf(jan, "2026-12-31").inMonth)
        assertFalse(cellOf(jan, "2027-02-01").inMonth)
        assertTrue(cellOf(jan, "2027-01-01").isSelected)
        assertFalse(cellOf(jan, "2027-01-01").isToday)

        val feb2028 = HaruMonthWidgetLogic.buildGrid("2028-02", "2028-02-10", "2028-02-29", emptyList(), emptyList())
        assertEquals(42, feb2028.size)
        // 2028-02-01(화) → 2028-01-30(일) 시작, 2028-03-11(토) 끝, 윤년 29일
        assertEquals("2028-01-30", feb2028.first().dateKey)
        assertEquals("2028-03-11", feb2028.last().dateKey)
        assertEquals(29, feb2028.count { it.inMonth })
        assertTrue(cellOf(feb2028, "2028-02-29").inMonth)
        assertTrue(cellOf(feb2028, "2028-02-29").isSelected)
        assertEquals("2028-03-01", feb2028[31].dateKey)
        assertEquals("2028-03-02", feb2028[32].dateKey)

        // 평년 2월은 28일
        val feb2027 = HaruMonthWidgetLogic.buildGrid("2027-02", today, "2027-02-01", emptyList(), emptyList())
        assertEquals(28, feb2027.count { it.inMonth })
        assertFalse(feb2027.any { it.dateKey == "2027-02-29" })
    }

    @Test
    fun monthShiftHandlesYearBoundaries() {
        assertEquals("2027-01", HaruMonthWidgetLogic.shiftMonth("2026-12", 1))
        assertEquals("2026-11", HaruMonthWidgetLogic.shiftMonth("2026-12", -1))
        assertEquals("2025-12", HaruMonthWidgetLogic.shiftMonth("2026-01", -1))
        assertEquals("2028-02", HaruMonthWidgetLogic.shiftMonth("2027-12", 2))
        assertEquals("2026-12", HaruMonthWidgetLogic.shiftMonth("2026-12", 0))
        // 여러 달 이동
        assertEquals("2027-06", HaruMonthWidgetLogic.shiftMonth("2026-12", 6))
        assertEquals("2026-06", HaruMonthWidgetLogic.shiftMonth("2026-12", -6))
        // 형식이 깨진 값은 오늘 달 기준으로 안전 처리
        assertEquals(
            HaruMonthWidgetLogic.shiftMonth(HaruMonthWidgetLogic.ymOf(HaruForecastWidgetLogic.todayKey()), 1),
            HaruMonthWidgetLogic.shiftMonth("bad", 1)
        )
    }

    @Test
    fun monthNavigationAndSelection() {
        val base = HaruMonthWidgetLogic.resolveState(today, null, null)
        assertEquals("2026-12", base.ym)
        assertEquals("2026-12-28", base.selectedDate)
        assertTrue(base.changed)

        // ▶ 다음 달: 2027-01-01 선택
        val next = HaruMonthWidgetLogic.navigateMonth(today, base, 1)
        assertEquals("2027-01", next.ym)
        assertEquals("2027-01-01", next.selectedDate)
        // ◀ 이전 달: 2026-11-01 선택
        val prev = HaruMonthWidgetLogic.navigateMonth(today, base, -1)
        assertEquals("2026-11", prev.ym)
        assertEquals("2026-11-01", prev.selectedDate)
        // 현재 달로 돌아오면 오늘 선택
        val back = HaruMonthWidgetLogic.navigateMonth(today, prev, 1)
        assertEquals("2026-12", back.ym)
        assertEquals(today, back.selectedDate)
        // 연 경계: 2026-12 → 2027-01, 2027-01 → 2026-12
        val janState = MonthState("2027-01", "2027-01-15", false)
        val decState = HaruMonthWidgetLogic.navigateMonth(today, janState, -1)
        assertEquals("2026-12", decState.ym)
        assertEquals(today, decState.selectedDate)

        // 날짜 칸 선택: 같은 달 안
        val picked = HaruMonthWidgetLogic.selectDate(base, "2026-12-31")
        assertEquals("2026-12", picked.ym)
        assertEquals("2026-12-31", picked.selectedDate)
        assertTrue(picked.changed)
        // 이미 선택된 날짜를 다시 누르면 changed=false
        assertFalse(HaruMonthWidgetLogic.selectDate(picked, "2026-12-31").changed)
        // 이웃 달 칸을 누르면 그 달로 이동
        val nextMonthCell = HaruMonthWidgetLogic.selectDate(base, "2027-01-09")
        assertEquals("2027-01", nextMonthCell.ym)
        assertEquals("2027-01-09", nextMonthCell.selectedDate)
        // 잘못된 날짜는 무시
        assertEquals(picked, HaruMonthWidgetLogic.selectDate(picked, "2026-02-30"))
        assertEquals(picked, HaruMonthWidgetLogic.selectDate(picked, null))

        // 오늘 달·오늘로 복귀
        val todayState = HaruMonthWidgetLogic.todayState(today)
        assertEquals("2026-12", todayState.ym)
        assertEquals(today, todayState.selectedDate)
    }

    @Test
    fun resolveStateRecoversFromStaleOrBrokenPrefs() {
        // 저장값 없음 → 이번 달·오늘
        val fresh = HaruMonthWidgetLogic.resolveState(today, null, null)
        assertEquals("2026-12", fresh.ym)
        assertEquals(today, fresh.selectedDate)
        // 정상 저장값 유지
        val keep = HaruMonthWidgetLogic.resolveState(today, "2026-12", "2026-12-31")
        assertEquals("2026-12", keep.ym)
        assertEquals("2026-12-31", keep.selectedDate)
        assertFalse(keep.changed)
        // 선택 날짜가 표시 월 밖이면 이번 달이면 오늘, 아니면 1일로 보정
        val mismatchThis = HaruMonthWidgetLogic.resolveState(today, "2026-12", "2026-11-05")
        assertEquals("2026-12", mismatchThis.ym)
        assertEquals(today, mismatchThis.selectedDate)
        assertTrue(mismatchThis.changed)
        val mismatchOther = HaruMonthWidgetLogic.resolveState(today, "2027-01", "2026-11-05")
        assertEquals("2027-01", mismatchOther.ym)
        assertEquals("2027-01-01", mismatchOther.selectedDate)
        assertTrue(mismatchOther.changed)
        // ym만 깨짐 → 이번 달·오늘
        val badYm = HaruMonthWidgetLogic.resolveState(today, "2026-99", "2027-01-05")
        assertEquals("2026-12", badYm.ym)
        assertEquals(today, badYm.selectedDate)
        // 선택 날짜만 깨짐 → 그 달 1일
        val badSel = HaruMonthWidgetLogic.resolveState(today, "2027-01", "not-a-date")
        assertEquals("2027-01", badSel.ym)
        assertEquals("2027-01-01", badSel.selectedDate)
        // 자정이 지나 오늘이 바뀌어도 선택한 절대 날짜는 유지된다
        val afterMidnight = HaruMonthWidgetLogic.resolveState("2026-12-29", "2026-12", "2026-12-31")
        assertEquals("2026-12", afterMidnight.ym)
        assertEquals("2026-12-31", afterMidnight.selectedDate)
        assertFalse(afterMidnight.changed)
    }

    @Test
    fun titlesAndSelectionBar() {
        assertEquals("2026년 12월", HaruMonthWidgetLogic.monthTitle("2026-12"))
        assertEquals("2027년 1월", HaruMonthWidgetLogic.monthTitle("2027-01"))
        assertEquals("12/31 (목) · 3개", HaruMonthWidgetLogic.selectionTitle("2026-12-31", 3))
        assertEquals("1/1 (금) · 0개", HaruMonthWidgetLogic.selectionTitle("2027-01-01", 0))
        assertEquals("12/28 (월) · 1개", HaruMonthWidgetLogic.selectionTitle("2026-12-28", 1))
        assertEquals("일", HaruMonthWidgetLogic.weekdayLabel(Calendar.SUNDAY))
        assertEquals("토", HaruMonthWidgetLogic.weekdayLabel(Calendar.SATURDAY))
    }

    @Test
    fun gridCountsAndCellStyles() {
        val tasks = listOf(
            task("t1", "2026-12-31", "09:00", "연말 정산"),
            task("t2", "2026-12-31", "", "장보기"),
            task("t3", "2026-12-28", "08:00", "오늘 일"),
            task("t4", "2027-01-05", "", "다음 달 일")
        )
        val events = listOf(
            event("2026-12-25", "성탄절", holiday = true),
            event("2026-12-31", "저녁 약속", "18:00", allDay = false),
            event("2027-01-05", "다음 달 일정", "10:00", allDay = false)
        )
        val cells = HaruMonthWidgetLogic.buildGrid("2026-12", today, "2026-12-31", tasks, events)
        val dec31 = cellOf(cells, "2026-12-31")
        assertEquals(2, dec31.taskCount)
        assertEquals(1, dec31.eventCount)
        val dec25 = cellOf(cells, "2026-12-25")
        assertEquals(0, dec25.taskCount)
        assertEquals(1, dec25.eventCount)
        val dec30 = cellOf(cells, "2026-12-30")
        assertEquals(0, dec30.taskCount + dec30.eventCount)
        // 이웃 달 칸에도 점 개수가 들어간다
        val jan5 = cellOf(cells, "2027-01-05")
        assertFalse(jan5.inMonth)
        assertEquals(1, jan5.taskCount)
        assertEquals(1, jan5.eventCount)

        // 색 분류: 선택 > 오늘 > 이웃 달 > 주말 > 평일
        assertEquals(2, HaruMonthWidgetLogic.cellHighlight(cellOf(cells, "2026-12-31")))
        assertEquals(1, HaruMonthWidgetLogic.cellHighlight(cellOf(cells, "2026-12-28")))
        assertEquals(0, HaruMonthWidgetLogic.cellHighlight(cellOf(cells, "2026-12-30")))
        assertEquals("accent", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-12-31")))
        assertEquals("accent", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-12-28")))
        assertEquals("otherMonth", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-11-29")))
        assertEquals("saturday", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-12-26")))
        assertEquals("sunday", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-12-27")))
        assertEquals("normal", HaruMonthWidgetLogic.cellTextKind(cellOf(cells, "2026-12-30")))

        assertEquals(3, HaruMonthWidgetLogic.countForDate("2026-12-31", tasks, events))
        assertEquals(0, HaruMonthWidgetLogic.countForDate("2026-12-30", tasks, events))
    }

    @Test
    fun itemsForDateOrdersEventsThenTasksByTime() {
        val tasks = listOf(
            task("t1", "2026-12-31", "09:00", "연말 정산", starred = true, priority = "high", category = "work"),
            task("t2", "2026-12-31", "", "장보기"),
            task("t3", "2026-12-30", "10:00", "다른 날")
        )
        val events = listOf(
            event("2026-12-31", "연말 휴무", "종일", allDay = true),
            event("2026-12-31", "저녁 약속", "18:00", allDay = false),
            event("2026-12-31", "아침 회의", "08:00", allDay = false),
            event("2026-12-30", "다른 날 일정", "09:00", allDay = false)
        )
        val items: List<MonthAgendaItem> = HaruMonthWidgetLogic.itemsForDate("2026-12-31", tasks, events)
        assertEquals(5, items.size)
        // 종일 일정 → 시간순 일정 → 시간순 할 일(시간 없는 할 일은 맨 뒤)
        assertEquals(listOf("연말 휴무", "아침 회의", "저녁 약속"), items.take(3).map { it.title })
        assertEquals(listOf("event", "event", "event", "task", "task"), items.map { it.kind })
        assertEquals("종일", items[0].displayTime)
        assertTrue(items[0].allDayForTest())
        assertEquals("08:00", items[1].displayTime)
        assertEquals("★ ❗ 연말 정산", items[3].title)
        assertEquals("t1", items[3].taskId)
        assertEquals("work", items[3].category)
        assertEquals("09:00", items[3].displayTime)
        assertEquals("장보기", items[4].title)
        assertEquals("", items[4].displayTime)
        assertEquals("t2", items[4].taskId)
        // 다른 날은 섞이지 않는다
        val other = HaruMonthWidgetLogic.itemsForDate("2026-12-30", tasks, events)
        assertEquals(listOf("다른 날 일정", "다른 날"), other.map { it.title })
        assertTrue(HaruMonthWidgetLogic.itemsForDate("2026-12-29", tasks, events).isEmpty())
    }

    private fun MonthAgendaItem.allDayForTest(): Boolean = kind == "event" && displayTime == "종일"

    @Test
    fun parseMonthPayloadFromAgendaJson() {
        val raw = """
            {
              "todayStr": "2026-12-28",
              "forecastTasks": [
                {"id":"f1","date":"2026-12-31","time":"09:00","title":"연말 정산","starred":true,"priority":"high","category":"work"},
                {"id":"pastInForecast","date":"2026-12-20","time":"","title":"무시되어야 함"},
                {"id":"dup","date":"2027-01-02","time":"","title":"중복1"}
              ],
              "monthTasks": [
                {"id":"p1","date":"2026-12-20","time":"10:00","title":"지난 미완료","starred":false,"priority":"","category":"personal"},
                {"id":"dup","date":"2026-12-21","time":"","title":"중복2"},
                {"id":"futureInMonth","date":"2027-01-02","time":"","title":"무시되어야 함2"}
              ],
              "monthEvents": [
                {"date":"2026-12-25","time":"종일","title":"성탄절","allDay":true,"holiday":true},
                {"date":"2026-12-31","time":"18:00","title":"저녁 약속","allDay":false,"holiday":false},
                {"date":"bad-date","time":"","title":"무시","allDay":false,"holiday":false}
              ]
            }
        """.trimIndent()
        val tasks = HaruMonthWidgetLogic.parseMonthTasks(raw, today)
        assertEquals(3, tasks.size)
        assertEquals(listOf("f1", "dup", "p1"), tasks.map { it.id })
        val f1 = tasks.first { it.id == "f1" }
        assertEquals("2026-12-31", f1.date)
        assertEquals("09:00", f1.time)
        assertEquals("연말 정산", f1.title)
        assertTrue(f1.starred)
        assertEquals("high", f1.priority)
        assertEquals("work", f1.category)
        // 중복 id는 forecastTasks 쪽을 우선 유지
        assertEquals("중복1", tasks.first { it.id == "dup" }.title)
        // forecastTasks의 과거 항목·monthTasks의 오늘 이후 항목은 제외
        assertFalse(tasks.any { it.id == "pastInForecast" || it.id == "futureInMonth" })

        val events = HaruMonthWidgetLogic.parseMonthEvents(raw)
        assertEquals(2, events.size)
        val holiday = events.first { it.date == "2026-12-25" }
        assertEquals("성탄절", holiday.title)
        assertTrue(holiday.allDay)
        assertTrue(holiday.holiday)
        assertEquals("종일", holiday.time)
        val dinner = events.first { it.date == "2026-12-31" }
        assertEquals("18:00", dinner.time)
        assertFalse(dinner.allDay)
        assertFalse(dinner.holiday)

        // 비어 있거나 깨진 JSON은 빈 목록
        assertTrue(HaruMonthWidgetLogic.parseMonthTasks(null, today).isEmpty())
        assertTrue(HaruMonthWidgetLogic.parseMonthTasks("{broken", today).isEmpty())
        assertTrue(HaruMonthWidgetLogic.parseMonthEvents("").isEmpty())
        assertTrue(HaruMonthWidgetLogic.parseMonthEvents("[1,2,3]").isEmpty())
    }

    @Test
    fun plusButtonUsesSelectedDateFromMonthState() {
        // 월간 위젯의 + 버튼 날짜 = 현재 상태의 selectedDate (유효성 검증 포함)
        val state = HaruMonthWidgetLogic.resolveState(today, null, null)
        assertTrue(HaruForecastWidgetLogic.isValidDateKey(state.selectedDate))
        val picked = HaruMonthWidgetLogic.selectDate(state, "2026-12-31")
        assertEquals("2026-12-31", picked.selectedDate)
        val nextMonth = HaruMonthWidgetLogic.navigateMonth(today, picked, 1)
        assertEquals("2027-01-01", nextMonth.selectedDate)
        assertTrue(HaruForecastWidgetLogic.isValidDateKey(nextMonth.selectedDate))
        // 같은 날짜라도 예정 위젯과 월간 위젯의 + PendingIntent data URI는 달라야 한다
        val forecastUri = HaruForecastWidgetLogic.quickAddUriKey("forecast", 12, picked.selectedDate)
        val monthUri = HaruForecastWidgetLogic.quickAddUriKey("month", 12, nextMonth.selectedDate)
        assertNotEquals(forecastUri.substringBeforeLast("/"), monthUri.substringBeforeLast("/"))
        assertEquals("2026-12-31", forecastUri.substringAfterLast("/"))
        assertEquals("2027-01-01", monthUri.substringAfterLast("/"))
    }

    // -----------------------------------------------------------------
    // 미니 텍스트 칩 ('하루 월간 캘린더 (미니텍스트)' 위젯)
    // -----------------------------------------------------------------

    @Test
    fun chipsForDateZeroAndOneItem() {
        val tasks = listOf(task("t1", "2026-12-25", "08:00", "선물 준비"))
        val events = listOf(event("2026-12-25", "성탄절", holiday = true))

        // 0개: 칩 없음, +N 없음
        val none = HaruMonthWidgetLogic.chipsForDate("2026-12-29", tasks, events)
        assertTrue(none.chips.isEmpty())
        assertEquals(0, none.moreCount)
        assertEquals("", HaruMonthWidgetLogic.moreLabel(none.moreCount))

        // 1개: 일정 칩 1개, '+N' 없음
        val one = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-25", emptyList(), listOf(event("2026-12-25", "성탄절", holiday = true))
        )
        assertEquals(1, one.chips.size)
        assertEquals("event", one.chips[0].kind)
        assertEquals("성탄절", one.chips[0].title)
        assertEquals(0, one.moreCount)
        assertEquals("", HaruMonthWidgetLogic.moreLabel(one.moreCount))

        // 1개: 할 일 칩 1개
        val oneTask = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-26", listOf(task("t2", "2026-12-26", "10:00", "메일 정리")), emptyList()
        )
        assertEquals(1, oneTask.chips.size)
        assertEquals("task", oneTask.chips[0].kind)
        assertEquals("메일 정리", oneTask.chips[0].title)
        assertEquals(0, oneTask.moreCount)
    }

    @Test
    fun chipsForDateTwoItemsEventsThenTasksByTime() {
        // 일정 1 + 할 일 1: 일정이 항상 먼저, 할 일은 시간순
        val events = listOf(event("2026-12-28", "아침 회의", "08:00", allDay = false))
        val tasks = listOf(
            task("t1", "2026-12-28", "09:00", "메일 정리"),
            task("t2", "2026-12-30", "07:30", "이른 할 일"),
            task("t3", "2026-12-29", "08:00", "다른 날")
        )
        val two = HaruMonthWidgetLogic.chipsForDate("2026-12-28", tasks, events)
        assertEquals(2, two.chips.size)
        assertEquals("event", two.chips[0].kind)
        assertEquals("아침 회의", two.chips[0].title)
        assertEquals("task", two.chips[1].kind)
        assertEquals("메일 정리", two.chips[1].title)
        assertEquals(0, two.moreCount)
        assertEquals(1, HaruMonthWidgetLogic.chipsForDate("2026-12-29", tasks, events).chips.size)
        // 할 일 1개 + 일정 1개: 할 일의 시간이 일정보다 빨라도 일정이 먼저
        val lateEvent = listOf(event("2026-12-30", "저녁 약속", "20:00", allDay = false))
        val mixedOrder = HaruMonthWidgetLogic.chipsForDate("2026-12-30", tasks, lateEvent)
        assertEquals(listOf("event", "task"), mixedOrder.chips.map { it.kind })
        assertEquals(listOf("저녁 약속", "이른 할 일"), mixedOrder.chips.map { it.title })
        assertEquals(0, mixedOrder.moreCount)

        // 할 일만 2개: 시간순, 시간 없는 할 일은 맨 뒤
        val tasksOnly = listOf(
            task("t4", "2026-12-27", "", "장보기"),
            task("t5", "2026-12-27", "09:00", "울산자동차학원"),
            task("t6", "2026-12-27", "14:00", "아이패드 수리")
        )
        val twoTasks = HaruMonthWidgetLogic.chipsForDate("2026-12-27", tasksOnly, emptyList())
        assertEquals(listOf("울산자동차학원", "아이패드 수리"), twoTasks.chips.map { it.title })
        assertEquals(listOf("task", "task"), twoTasks.chips.map { it.kind })
        assertEquals(1, twoTasks.moreCount)
        assertEquals("+1", HaruMonthWidgetLogic.moreLabel(twoTasks.moreCount))
    }

    @Test
    fun chipsForDateFourMixedItemsShowsTwoChipsAndPlusTwo() {
        val events = listOf(
            event("2026-12-31", "저녁 약속", "18:00", allDay = false),
            event("2026-12-31", "연말 휴무", "종일", allDay = true)
        )
        val tasks = listOf(
            task("t1", "2026-12-31", "09:00", "연말 정산", starred = true, priority = "high", category = "work"),
            task("t2", "2026-12-31", "14:00", "메일 정리"),
            task("t3", "2026-12-30", "09:00", "다른 날 일")
        )
        // 총 4개: 종일 일정 → 18:00 일정 → 09:00 할 일 → 14:00 할 일
        // 칩 2개(종일 일정, 18:00 일정) + '+2'
        val four = HaruMonthWidgetLogic.chipsForDate("2026-12-31", tasks, events)
        assertEquals(2, four.chips.size)
        assertEquals("event", four.chips[0].kind)
        assertEquals("연말 휴무", four.chips[0].title)
        assertEquals("event", four.chips[1].kind)
        assertEquals("저녁 약속", four.chips[1].title)
        assertEquals(2, four.moreCount)
        assertEquals("+2", HaruMonthWidgetLogic.moreLabel(four.moreCount))
        assertEquals(4, HaruMonthWidgetLogic.countForDate("2026-12-31", tasks, events))

        // 일정 1개 + 할 일 2개 = 3개: 일정 칩 + 첫 할 일 칩 + '+1'
        val three = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-31",
            listOf(
                task("t4", "2026-12-31", "14:00", "메일 정리"),
                task("t5", "2026-12-31", "09:00", "연말 정산")
            ),
            listOf(event("2026-12-31", "연말 휴무", holiday = true))
        )
        assertEquals(listOf("event", "task"), three.chips.map { it.kind })
        assertEquals(listOf("연말 휴무", "연말 정산"), three.chips.map { it.title })
        assertEquals(1, three.moreCount)
        assertEquals("+1", HaruMonthWidgetLogic.moreLabel(three.moreCount))

        // 이웃 달 칸(2027-01-05)도 같은 규칙으로 칩을 계산한다
        val nextMonthTasks = listOf(task("n1", "2027-01-05", "10:00", "아이패드 수리"))
        val nextMonthEvents = listOf(event("2027-01-05", "치과 예약", "15:00", allDay = false))
        val nextMonth = HaruMonthWidgetLogic.chipsForDate("2027-01-05", nextMonthTasks, nextMonthEvents)
        assertEquals(listOf("event", "task"), nextMonth.chips.map { it.kind })
        assertEquals(listOf("치과 예약", "아이패드 수리"), nextMonth.chips.map { it.title })
        assertEquals(0, nextMonth.moreCount)
    }

    @Test
    fun chipTitleStripsTimeAndNormalizesWhitespace() {
        // 시간/접두사 제거, 실제 제목만
        assertEquals("연말 정산", HaruMonthWidgetLogic.chipTitle("09:00 연말 정산"))
        assertEquals("메일 정리", HaruMonthWidgetLogic.chipTitle("[09:00] 메일 정리"))
        assertEquals("휴무", HaruMonthWidgetLogic.chipTitle("[종일] 휴무"))
        assertEquals("울산자동차학원", HaruMonthWidgetLogic.chipTitle("울산자동차학원"))
        assertEquals("아이패드 수리", HaruMonthWidgetLogic.chipTitle("  아이패드   수리  "))
        // 여러 줄은 첫 줄만
        assertEquals("메일 정리", HaruMonthWidgetLogic.chipTitle("메일 정리\n둘째 줄은 표시하지 않음"))
        // 시간 형식이 아닌 숫자 시작 제목은 그대로
        assertEquals("3시 회의", HaruMonthWidgetLogic.chipTitle("3시 회의"))
        assertEquals("", HaruMonthWidgetLogic.chipTitle("   "))

        // 제목이 비어 있으면 기본 문구로 채운다
        val blankEvent = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-31", emptyList(), listOf(event("2026-12-31", "  "))
        )
        assertEquals("일정", blankEvent.chips[0].title)
        val blankTask = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-31", listOf(task("t1", "2026-12-31", "", " ")), emptyList()
        )
        assertEquals("할 일", blankTask.chips[0].title)

        // 할 일 제목에 ★/❗ 같은 목록 접두사는 칩에 붙이지 않는다 (실제 제목만)
        val starred = HaruMonthWidgetLogic.chipsForDate(
            "2026-12-31",
            listOf(task("t1", "2026-12-31", "09:00", "연말 정산", starred = true, priority = "high")),
            emptyList()
        )
        assertEquals("연말 정산", starred.chips[0].title)
    }

    // -----------------------------------------------------------------
    // 상단 년월 제목 탭 → 오늘 복귀 (점 위젯 · 미니텍스트 위젯)
    // -----------------------------------------------------------------

    @Test
    fun titleTodayCommandReturnsFromAnyMonthForDotWidget() {
        val todayAction = HaruMonthWidgetProvider.ACTION_MONTH_TODAY
        val navAction = HaruMonthWidgetProvider.ACTION_MONTH_NAV
        val selectAction = HaruMonthWidgetProvider.ACTION_MONTH_SELECT_DAY

        // 같은 달 안에서 다른 날짜를 골라 둔 상태
        val picked = MonthState("2026-12", "2026-12-31", true)
        val pickedBack = HaruMonthWidgetLogic.applyCommand(
            today, picked, todayAction, navAction, todayAction
        )
        assertEquals("2026-12", pickedBack.ym)
        assertEquals(today, pickedBack.selectedDate)

        // ◀/▶ 로 여러 달 이동한 뒤 제목 탭 → 이번 달·오늘로 복귀
        val next1 = HaruMonthWidgetLogic.applyCommand(today, picked, navAction, navAction, todayAction, delta = 1)
        assertEquals("2027-01", next1.ym)
        val next2 = HaruMonthWidgetLogic.applyCommand(today, next1, navAction, navAction, todayAction, delta = 1)
        assertEquals("2027-02", next2.ym)
        assertEquals("2027-02-01", next2.selectedDate)
        val backFromNext = HaruMonthWidgetLogic.applyCommand(today, next2, todayAction, navAction, todayAction)
        assertEquals("2026-12", backFromNext.ym)
        assertEquals(today, backFromNext.selectedDate)

        val prev = HaruMonthWidgetLogic.applyCommand(today, picked, navAction, navAction, todayAction, delta = -14)
        assertEquals("2025-10", prev.ym)
        val backFromPrev = HaruMonthWidgetLogic.applyCommand(today, prev, todayAction, navAction, todayAction)
        assertEquals("2026-12", backFromPrev.ym)
        assertEquals(today, backFromPrev.selectedDate)

        // 이웃 달 칸을 탭해 그 달로 넘어간 뒤에도 제목 탭으로 복귀
        val neighbor = HaruMonthWidgetLogic.applyCommand(
            today, picked, selectAction, navAction, todayAction, dateKey = "2027-01-09"
        )
        assertEquals("2027-01", neighbor.ym)
        val backFromNeighbor = HaruMonthWidgetLogic.applyCommand(today, neighbor, todayAction, navAction, todayAction)
        assertEquals("2026-12", backFromNeighbor.ym)
        assertEquals(today, backFromNeighbor.selectedDate)

        // 이미 이번 달·오늘을 보고 있을 때 제목을 눌러도 오류 없이 같은 상태로 유지
        val alreadyToday = HaruMonthWidgetLogic.applyCommand(today, backFromNeighbor, todayAction, navAction, todayAction)
        assertEquals("2026-12", alreadyToday.ym)
        assertEquals(today, alreadyToday.selectedDate)
        val resolved = HaruMonthWidgetLogic.resolveState(today, alreadyToday.ym, alreadyToday.selectedDate)
        assertEquals("2026-12", resolved.ym)
        assertEquals(today, resolved.selectedDate)
        assertFalse(resolved.changed)

        // 잘못된/모르는 액션은 날짜 선택으로 처리되고, 날짜가 없으면 상태 유지
        assertEquals(alreadyToday, HaruMonthWidgetLogic.applyCommand(today, alreadyToday, "unknown", navAction, todayAction))
    }

    @Test
    fun titleTodayCommandReturnsFromAnyMonthForMiniTextWidget() {
        val todayAction = HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_TODAY
        val navAction = HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_NAV
        val selectAction = HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_SELECT_DAY

        val base = HaruMonthWidgetLogic.resolveState(today, null, null)
        assertEquals("2026-12", base.ym)

        val next = HaruMonthWidgetLogic.applyCommand(today, base, navAction, navAction, todayAction, delta = 1)
        assertEquals("2027-01", next.ym)
        assertEquals("2027-01-01", next.selectedDate)
        val next3 = HaruMonthWidgetLogic.applyCommand(today, next, navAction, navAction, todayAction, delta = 3)
        assertEquals("2027-04", next3.ym)
        val back = HaruMonthWidgetLogic.applyCommand(today, next3, todayAction, navAction, todayAction)
        assertEquals("2026-12", back.ym)
        assertEquals(today, back.selectedDate)

        val prev = HaruMonthWidgetLogic.applyCommand(today, base, navAction, navAction, todayAction, delta = -1)
        assertEquals("2026-11", prev.ym)
        assertEquals("2026-11-01", prev.selectedDate)
        val backFromPrev = HaruMonthWidgetLogic.applyCommand(today, prev, todayAction, navAction, todayAction)
        assertEquals("2026-12", backFromPrev.ym)
        assertEquals(today, backFromPrev.selectedDate)

        val selected = HaruMonthWidgetLogic.applyCommand(
            today, base, selectAction, navAction, todayAction, dateKey = "2026-12-31"
        )
        assertEquals("2026-12-31", selected.selectedDate)
        val backFromSelection = HaruMonthWidgetLogic.applyCommand(today, selected, todayAction, navAction, todayAction)
        assertEquals(today, backFromSelection.selectedDate)

        // 두 위젯의 액션 이름은 서로 겹치지 않는다
        assertNotEquals(HaruMonthWidgetProvider.ACTION_MONTH_TODAY, HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_TODAY)
        assertNotEquals(HaruMonthWidgetProvider.ACTION_MONTH_NAV, HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_NAV)
    }

    @Test
    fun titleTodayCommandHandlesYearAndMonthBoundaries() {
        // 1월 1일에 12월을 보다가 제목 탭 → 새 해 1월 1일
        val newYear = "2027-01-01"
        val decState = MonthState("2026-12", "2026-12-15", false)
        val toNewYear = HaruMonthWidgetLogic.applyCommand(
            newYear, decState, HaruMonthWidgetProvider.ACTION_MONTH_TODAY,
            HaruMonthWidgetProvider.ACTION_MONTH_NAV, HaruMonthWidgetProvider.ACTION_MONTH_TODAY
        )
        assertEquals("2027-01", toNewYear.ym)
        assertEquals(newYear, toNewYear.selectedDate)

        // 말일(12/31)에 1월을 보다가 제목 탭 → 12월 31일
        val yearEnd = "2026-12-31"
        val janState = MonthState("2027-01", "2027-01-20", false)
        val toYearEnd = HaruMonthWidgetLogic.applyCommand(
            yearEnd, janState, HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_TODAY,
            HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_NAV, HaruMonthTextWidgetProvider.ACTION_MONTH_TEXT_TODAY
        )
        assertEquals("2026-12", toYearEnd.ym)
        assertEquals(yearEnd, toYearEnd.selectedDate)

        // 윤년 2/29
        val leap = "2028-02-29"
        val jan2028 = MonthState("2028-01", "2028-01-01", false)
        val toLeap = HaruMonthWidgetLogic.applyCommand(
            leap, jan2028, HaruMonthWidgetProvider.ACTION_MONTH_TODAY,
            HaruMonthWidgetProvider.ACTION_MONTH_NAV, HaruMonthWidgetProvider.ACTION_MONTH_TODAY
        )
        assertEquals("2028-02", toLeap.ym)
        assertEquals(leap, toLeap.selectedDate)
    }
}
