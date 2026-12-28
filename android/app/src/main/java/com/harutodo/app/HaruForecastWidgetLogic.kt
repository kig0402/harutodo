package com.harutodo.app

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * '하루 예정 일자별' 위젯의 순수 계산 로직 (Android 의존 없음).
 *
 * 7칸 일자 스트립:
 *   0 = 오늘 (D+0)   1 = 내일 (D+1)   2~5 = D+2 ~ D+5 (요일 + 일)
 *   6 = 이후 (D+6 이후 미완료 할 일)
 *
 * 선택 상태는 슬롯 번호가 아니라 절대 날짜키(yyyy-MM-dd) 또는 "future" 로 저장한다.
 * 자정이 지나 날짜가 바뀌면 저장된 날짜키를 새 오늘 기준으로 다시 해석하므로
 *   - 고른 날짜가 아직 다가오는 날이면 같은 날짜가 새 위치(슬롯)의 칸으로 따라가고,
 *   - 고른 날짜가 지나갔으면 오늘(0번)로 안전하게 리셋된다.
 */
data class ForecastTask(
    val id: String,
    val date: String,
    val time: String,
    val title: String,
    val starred: Boolean,
    val priority: String,
    val category: String
)

/**
 * '하루 예정 일자별' 위젯 목록의 한 행. 일정("event")과 할 일("task")을 함께 담는다.
 * - title 은 원제목이다. 할 일의 ★/❗ 접두는 표시할 때 [HaruForecastWidgetLogic.displayTitle] 로 붙인다.
 * - time 은 표시용 시간("종일" | "HH:mm" | "").
 */
data class ForecastItem(
    val kind: String, // "event" | "task"
    val date: String,
    val time: String,
    val title: String,
    val starred: Boolean,
    val priority: String,
    val category: String,
    val taskId: String,
    val holiday: Boolean
)

data class ForecastSlotSelection(
    val slot: Int,
    val selectionKey: String,
    val changed: Boolean
)

data class ForecastSlotInfo(
    val slot: Int,
    val label: String,
    val count: Int,
    val dateKey: String,
    val weekday: Int,
    val active: Boolean
)

object HaruForecastWidgetLogic {

    const val SLOT_COUNT = 7
    const val SLOT_TODAY = 0
    const val SLOT_TOMORROW = 1
    const val SLOT_LAST_DAY = 5
    const val SLOT_LATER = 6
    const val SELECTION_LATER = "future"

    private const val DATE_PATTERN = "yyyy-MM-dd"
    private val WD_LABELS = arrayOf("일", "월", "화", "수", "목", "금", "토")

    private fun formatter(): SimpleDateFormat = SimpleDateFormat(DATE_PATTERN, Locale.US)

    fun dayKey(cal: Calendar): String = formatter().format(cal.time)

    fun todayKey(now: Calendar = Calendar.getInstance()): String = dayKey(now)

    fun parseDayKey(key: String): Calendar? {
        if (key.length != 10) return null
        return try {
            val parsed = formatter().parse(key) ?: return null
            val c = Calendar.getInstance()
            c.time = parsed
            c.set(Calendar.HOUR_OF_DAY, 0)
            c.set(Calendar.MINUTE, 0)
            c.set(Calendar.SECOND, 0)
            c.set(Calendar.MILLISECOND, 0)
            c
        } catch (_: Exception) {
            null
        }
    }

    fun addDays(key: String, days: Int): String {
        val c = parseDayKey(key) ?: return key
        val moved = (c.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, days) }
        return dayKey(moved)
    }

    private val DATE_KEY_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    /** yyyy-MM-dd 형식이면서 실제 달력에 존재하는 날짜인지 확인한다. */
    fun isValidDateKey(key: String?): Boolean {
        if (key == null || !DATE_KEY_REGEX.matches(key)) return false
        val cal = parseDayKey(key) ?: return false
        return dayKey(cal) == key
    }

    /**
     * '하루 예정 일자별' 위젯의 + 버튼이 빠른 추가 창에 넘길 기본 날짜(yyyy-MM-dd).
     * 0~5번 칸(오늘·내일·D+2~D+5)은 그 칸의 날짜, 6번 칸(이후)은 D+6(오늘+6일)을 쓴다.
     */
    fun quickAddDate(todayKey: String, slot: Int): String = addDays(todayKey, slot.coerceIn(0, SLOT_LATER))

    /** 위젯 + 버튼 PendingIntent의 data URI. 슬롯·날짜가 바뀌면 서로 다른 PendingIntent가 되게 한다. */
    fun quickAddUriKey(widgetKind: String, appWidgetId: Int, dateKey: String): String =
        "harutodo://widget/$widgetKind/$appWidgetId/quick-add/$dateKey"

    /** target - today (일). 둘 다 자정 기준으로 맞춰 계산한다. */
    fun dayOffset(todayKey: String, targetKey: String): Int? {
        val a = parseDayKey(todayKey) ?: return null
        val b = parseDayKey(targetKey) ?: return null
        val diff = b.timeInMillis - a.timeInMillis
        return Math.round(diff / 86400000.0).toInt()
    }

    /** 슬롯을 탭했을 때 저장할 선택 키. 0~5는 그날의 날짜키, 6은 "future". */
    fun slotDateKey(todayKey: String, slot: Int): String {
        if (slot >= SLOT_LATER) return SELECTION_LATER
        return addDays(todayKey, slot.coerceAtLeast(0))
    }

    /** 저장된 선택 키를 지금 시각 기준 슬롯으로 해석한다. 자정 경계 처리 포함. */
    fun resolveSelection(todayKey: String, storedSelection: String?): ForecastSlotSelection {
        val stored = storedSelection?.trim().orEmpty()
        if (stored.isEmpty()) return ForecastSlotSelection(SLOT_TODAY, todayKey, false)
        if (stored == SELECTION_LATER) return ForecastSlotSelection(SLOT_LATER, SELECTION_LATER, false)
        val offset = dayOffset(todayKey, stored)
            ?: return ForecastSlotSelection(SLOT_TODAY, todayKey, true)
        return when {
            offset < 0 -> ForecastSlotSelection(SLOT_TODAY, todayKey, true)
            offset == 0 -> ForecastSlotSelection(SLOT_TODAY, stored, false)
            offset <= SLOT_LAST_DAY -> ForecastSlotSelection(offset, stored, false)
            else -> ForecastSlotSelection(SLOT_LATER, SELECTION_LATER, true)
        }
    }

    /**
     * 7칸 스트립의 라벨·개수·선택 상태.
     * 개수 = 해당 슬롯의 미완료 할 일 수 + 일정 수(공휴일 포함, 표시 목록과 같은 중복 제거 규칙).
     */
    fun buildSlots(
        todayKey: String,
        tasks: List<ForecastTask>,
        selectedSlot: Int,
        events: List<MonthEvent> = emptyList()
    ): List<ForecastSlotInfo> {
        val out = ArrayList<ForecastSlotInfo>(SLOT_COUNT)
        val laterStart = addDays(todayKey, SLOT_LATER)
        for (slot in 0 until SLOT_COUNT) {
            if (slot == SLOT_LATER) {
                val eventCount = events.filter { it.date.isNotEmpty() && it.date >= laterStart }
                    .map { it.date }
                    .distinct()
                    .sumOf { eventsForDate(it, events).size }
                val count = tasks.count { it.date.isNotEmpty() && it.date >= laterStart } + eventCount
                out.add(ForecastSlotInfo(slot, "이후", count, "", 0, selectedSlot == slot))
                continue
            }
            val dk = addDays(todayKey, slot)
            val cal = parseDayKey(dk)
            val dow = cal?.get(Calendar.DAY_OF_WEEK) ?: 0
            val label = when (slot) {
                SLOT_TODAY -> "오늘"
                SLOT_TOMORROW -> "내일"
                else -> {
                    val wd = WD_LABELS.getOrElse(dow - 1) { "" }
                    "$wd ${cal?.get(Calendar.DAY_OF_MONTH) ?: 0}"
                }
            }
            val count = tasks.count { it.date == dk } + eventsForDate(dk, events).size
            out.add(ForecastSlotInfo(slot, label, count, dk, dow, selectedSlot == slot))
        }
        return out
    }

    /** 목록 위 헤더 줄: "오늘 · 12/28 (월)", "모레 · 12/30 (수)", "이후 예정된 일정·할 일" 등. */
    fun detailTitle(todayKey: String, slot: Int): String {
        if (slot >= SLOT_LATER) return "이후 예정된 일정·할 일"
        val dk = addDays(todayKey, slot.coerceAtLeast(0))
        val cal = parseDayKey(dk) ?: return dk
        val md = "${cal.get(Calendar.MONTH) + 1}/${cal.get(Calendar.DAY_OF_MONTH)}"
        val wd = WD_LABELS.getOrElse(cal.get(Calendar.DAY_OF_WEEK) - 1) { "" }
        val prefix = when (slot) {
            SLOT_TODAY -> "오늘"
            SLOT_TOMORROW -> "내일"
            2 -> "모레"
            else -> ""
        }
        return if (prefix.isEmpty()) "$md ($wd)" else "$prefix · $md ($wd)"
    }

    /** 선택한 슬롯에 표시할 할 일 목록 (날짜 → 시간 → 제목 순). */
    fun tasksForSlot(todayKey: String, slot: Int, tasks: List<ForecastTask>): List<ForecastTask> {
        val timeOrder = compareBy<ForecastTask>({ if (it.time.isBlank()) "99:99" else it.time }, { it.title })
        return if (slot >= SLOT_LATER) {
            val laterStart = addDays(todayKey, SLOT_LATER)
            tasks.filter { it.date.isNotEmpty() && it.date >= laterStart }
                .sortedWith(compareBy<ForecastTask>({ it.date }).then(timeOrder))
        } else {
            val dk = addDays(todayKey, slot.coerceAtLeast(0))
            tasks.filter { it.date == dk }.sortedWith(timeOrder)
        }
    }

    /** 이후 슬롯의 행에 표시할 날짜 "MM/dd". 날짜별 슬롯에서는 빈 문자열. */
    fun rowDateLabel(date: String, slot: Int): String {
        if (slot < SLOT_LATER) return ""
        val cal = parseDayKey(date) ?: return date
        return String.format(Locale.US, "%02d/%02d", cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
    }

    fun rowDateLabel(task: ForecastTask, slot: Int): String = rowDateLabel(task.date, slot)

    /** 슬롯 제목에 붙는 접두 표시. 중요(★)와 높은 우선순위(❗). */
    fun titlePrefix(task: ForecastTask): String {
        val sb = StringBuilder()
        if (task.starred) sb.append("★ ")
        if (task.priority == "high") sb.append("❗ ")
        return sb.toString()
    }

    /**
     * 한 날짜의 일정 목록(HaruMonthWidget 과 같은 monthEvents 파싱 결과 사용).
     * - 공휴일 항목도 HaruMonthWidget 과 일관되게 포함한다.
     * - 다만 같은 날 같은 이름(공휴일 이름을 포함하는 경우까지)의 일반 일정이 있으면 일반 일정만 남긴다(일반 일정 우선).
     * - 정렬: 일반 일정 먼저 → 종일 → 시간 → 제목.
     */
    fun eventsForDate(dateKey: String, events: List<MonthEvent>): List<MonthEvent> {
        val day = events.filter { it.date == dateKey }
            .distinctBy { listOf(it.date, it.time, it.title, it.holiday) }
        val regular = day.filter { !it.holiday }
        val kept = day.filter { e ->
            if (!e.holiday) return@filter true
            regular.none { r ->
                e.title.isNotBlank() && (r.title == e.title || r.title.contains(e.title))
            }
        }
        return kept.sortedWith(
            compareBy<MonthEvent>(
                { if (it.holiday) 1 else 0 },
                { if (it.allDay) 0 else 1 },
                { if (it.allDay) "" else it.time },
                { it.title }
            )
        )
    }

    private fun dayItems(
        dateKey: String,
        tasks: List<ForecastTask>,
        events: List<MonthEvent>
    ): List<ForecastItem> {
        val out = ArrayList<ForecastItem>()
        for (e in eventsForDate(dateKey, events)) {
            out.add(
                ForecastItem(
                    kind = "event",
                    date = e.date,
                    time = if (e.allDay) "종일" else e.time,
                    title = e.title,
                    starred = false,
                    priority = "",
                    category = "personal",
                    taskId = "",
                    holiday = e.holiday
                )
            )
        }
        val dayTasks = tasks.filter { it.date == dateKey }
            .sortedWith(compareBy<ForecastTask>({ if (it.time.isBlank()) "99:99" else it.time }, { it.title }))
        for (t in dayTasks) {
            out.add(
                ForecastItem(
                    kind = "task",
                    date = t.date,
                    time = t.time,
                    title = t.title,
                    starred = t.starred,
                    priority = t.priority,
                    category = t.category,
                    taskId = t.id,
                    holiday = false
                )
            )
        }
        return out
    }

    /**
     * 선택한 슬롯에 표시할 항목(일정 → 할 일 순, 각각 시간순).
     * '이후' 슬롯은 날짜순으로 묶고, 같은 날 안에서는 일정 → 할 일 순으로 둔다.
     * 일정 범위는 monthEvents 가 가진 범위(오늘~+150일)를 그대로 따른다.
     */
    fun itemsForSlot(
        todayKey: String,
        slot: Int,
        tasks: List<ForecastTask>,
        events: List<MonthEvent>
    ): List<ForecastItem> {
        if (slot >= SLOT_LATER) {
            val laterStart = addDays(todayKey, SLOT_LATER)
            val dates = (tasks.map { it.date } + events.map { it.date })
                .filter { it.isNotEmpty() && it >= laterStart }
                .distinct()
                .sorted()
            val out = ArrayList<ForecastItem>()
            for (d in dates) out.addAll(dayItems(d, tasks, events))
            return out
        }
        val dk = addDays(todayKey, slot.coerceAtLeast(0))
        return dayItems(dk, tasks, events)
    }

    /** 행에 표시할 제목. 할 일만 ★/❗ 접두를 붙이고 일정은 제목 그대로. */
    fun displayTitle(item: ForecastItem): String {
        if (item.kind != "task") return item.title
        val sb = StringBuilder()
        if (item.starred) sb.append("★ ")
        if (item.priority == "high") sb.append("❗ ")
        sb.append(item.title)
        return sb.toString()
    }
}
