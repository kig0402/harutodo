package com.harutodo.app

import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

/**
 * '하루 월간 캘린더' 위젯의 순수 계산 로직 (Android 의존 없음).
 *
 * - 6주 × 7일 = 42칸 고정 그리드 (일~토 시작, 앱 캘린더와 동일)
 * - 표시 월(ym = "yyyy-MM")과 선택 날짜(yyyy-MM-dd)는 절대 날짜키로 SharedPreferences에 저장
 * - 자정이 지나면 todayKey가 바뀌므로 오늘 강조만 새 날짜로 따라간다
 */
data class MonthEvent(
    val date: String,
    val time: String,
    val title: String,
    val allDay: Boolean,
    val holiday: Boolean
)

data class MonthCell(
    val index: Int,
    val dateKey: String,
    val dayOfMonth: Int,
    val inMonth: Boolean,
    val weekday: Int, // Calendar.SUNDAY(1) ~ Calendar.SATURDAY(7)
    val isToday: Boolean,
    val isSelected: Boolean,
    val taskCount: Int,
    val eventCount: Int
)

data class MonthState(
    val ym: String,
    val selectedDate: String,
    val changed: Boolean
)

data class MonthAgendaItem(
    val kind: String, // "event" | "task"
    val date: String,
    val displayTime: String, // "종일" | "HH:mm" | ""
    val title: String,
    val starred: Boolean,
    val priority: String,
    val category: String,
    val taskId: String,
    val holiday: Boolean
)

/** '하루 월간 캘린더 (미니텍스트)' 날짜 칸에 표시하는 미니 텍스트 칩. */
data class MonthChip(
    val kind: String, // "event" | "task"
    val title: String
)

/** 한 칸에 들어가는 칩 목록(최대 2개)과 3개 이상일 때의 '+N' 개수. */
data class MonthCellChips(
    val chips: List<MonthChip>,
    val moreCount: Int
)

object HaruMonthWidgetLogic {

    const val CELL_COUNT = 42
    const val WEEK_COUNT = 6
    const val DAYS_PER_WEEK = 7

    private val WD_LABELS = arrayOf("일", "월", "화", "수", "목", "금", "토")
    private val YM_REGEX = Regex("^\\d{4}-\\d{2}$")

    fun ymOf(dateKey: String): String = if (dateKey.length >= 7) dateKey.substring(0, 7) else ""

    fun isValidYm(ym: String?): Boolean {
        if (ym == null || !YM_REGEX.matches(ym)) return false
        val parts = parseYm(ym) ?: return false
        return parts.second in 1..12
    }

    private fun parseYm(ym: String): Pair<Int, Int>? {
        if (!YM_REGEX.matches(ym)) return null
        return try {
            val y = ym.substring(0, 4).toInt()
            val m = ym.substring(5, 7).toInt()
            if (m !in 1..12) null else Pair(y, m)
        } catch (_: Exception) {
            null
        }
    }

    private fun formatYm(year: Int, month: Int): String =
        String.format(Locale.US, "%04d-%02d", year, month)

    /** 월 이동. 예: shiftMonth("2026-12", 1) = "2027-01" */
    fun shiftMonth(ym: String, delta: Int): String {
        val (y, m) = parseYm(ym) ?: parseYm(ymOf(HaruForecastWidgetLogic.todayKey())) ?: return ym
        val cal = Calendar.getInstance()
        cal.set(y, m - 1, 1, 12, 0, 0)
        cal.set(Calendar.MILLISECOND, 0)
        cal.add(Calendar.MONTH, delta)
        return formatYm(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1)
    }

    /** 헤더 제목: "2026년 12월" */
    fun monthTitle(ym: String): String {
        val (y, m) = parseYm(ym) ?: return ym
        return "${y}년 ${m}월"
    }

    fun weekdayLabel(weekday: Int): String = WD_LABELS.getOrElse(weekday - 1) { "" }

    /**
     * 저장된 (ym, selectedDate)를 현재 오늘 기준으로 안전하게 해석한다.
     * - 저장값이 없거나 형식이 깨졌으면 이번 달·오늘로 시작
     * - 선택 날짜가 표시 월 밖이면 그 달의 1일(이번 달이면 오늘)로 맞춘다
     */
    fun resolveState(todayKey: String, storedYm: String?, storedSel: String?): MonthState {
        val todayYm = ymOf(todayKey)
        val ym = if (isValidYm(storedYm)) storedYm!! else todayYm
        var sel = if (HaruForecastWidgetLogic.isValidDateKey(storedSel)) storedSel!! else ""
        val defaultSel = if (ym == todayYm) todayKey else "$ym-01"
        if (sel.isEmpty() || ymOf(sel) != ym) sel = defaultSel
        val changed = storedYm != ym || storedSel != sel
        return MonthState(ym, sel, changed)
    }

    /** ◀/▶ 월 이동 후의 새 상태. 이번 달이면 오늘을, 아니면 1일을 선택한다. */
    fun navigateMonth(todayKey: String, current: MonthState, delta: Int): MonthState {
        val newYm = shiftMonth(current.ym, delta)
        val newSel = if (newYm == ymOf(todayKey)) todayKey else "$newYm-01"
        return MonthState(newYm, newSel, newYm != current.ym || newSel != current.selectedDate)
    }

    /** 날짜 칸 선택. 이웃 달 칸을 누르면 그 달로 함께 이동한다. */
    fun selectDate(current: MonthState, dateKey: String?): MonthState {
        if (!HaruForecastWidgetLogic.isValidDateKey(dateKey)) return current
        val sel = dateKey!!
        val newYm = ymOf(sel)
        return MonthState(newYm, sel, newYm != current.ym || sel != current.selectedDate)
    }

    /** 오늘 달·오늘 선택으로 복귀. */
    fun todayState(todayKey: String): MonthState = MonthState(ymOf(todayKey), todayKey, true)

    /**
     * 위젯이 받은 액션(이전/다음 달, 년월 제목 탭 → 오늘, 날짜 칸 탭)을 다음 상태로 바꾼다.
     * 점 위젯과 미니텍스트 위젯은 액션 이름만 다르고 처리 규칙은 같아 이 함수를 함께 쓴다.
     * - navAction: delta 만큼 달 이동
     * - todayAction: 표시 월·선택 날짜를 오늘 기준으로 초기화
     * - 그 밖(날짜 선택 등): dateKey 날짜 선택
     */
    fun applyCommand(
        todayKey: String,
        current: MonthState,
        action: String?,
        navAction: String,
        todayAction: String,
        delta: Int = 0,
        dateKey: String? = null
    ): MonthState = when (action) {
        navAction -> navigateMonth(todayKey, current, delta)
        todayAction -> todayState(todayKey)
        else -> selectDate(current, dateKey)
    }

    /** 42칸 그리드(6주 × 7일, 일요일 시작) */
    fun buildGrid(
        ym: String,
        todayKey: String,
        selectedDate: String,
        tasks: List<ForecastTask>,
        events: List<MonthEvent>
    ): List<MonthCell> {
        val (y, m) = parseYm(ym) ?: parseYm(ymOf(todayKey)) ?: Pair(1970, 1)
        val first = Calendar.getInstance().apply {
            set(y, m - 1, 1, 12, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val firstDow = first.get(Calendar.DAY_OF_WEEK) // 1=일 ... 7=토
        val start = (first.clone() as Calendar).apply {
            add(Calendar.DAY_OF_MONTH, -(firstDow - Calendar.SUNDAY))
        }
        val taskCounts = HashMap<String, Int>()
        for (t in tasks) {
            if (t.date.isEmpty()) continue
            taskCounts[t.date] = (taskCounts[t.date] ?: 0) + 1
        }
        val eventCounts = HashMap<String, Int>()
        for (e in events) {
            if (e.date.isEmpty()) continue
            eventCounts[e.date] = (eventCounts[e.date] ?: 0) + 1
        }
        val out = ArrayList<MonthCell>(CELL_COUNT)
        for (i in 0 until CELL_COUNT) {
            val cal = (start.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) }
            val dk = HaruForecastWidgetLogic.dayKey(cal)
            out.add(
                MonthCell(
                    index = i,
                    dateKey = dk,
                    dayOfMonth = cal.get(Calendar.DAY_OF_MONTH),
                    inMonth = cal.get(Calendar.YEAR) == y && cal.get(Calendar.MONTH) == m - 1,
                    weekday = cal.get(Calendar.DAY_OF_WEEK),
                    isToday = dk == todayKey,
                    isSelected = dk == selectedDate,
                    taskCount = taskCounts[dk] ?: 0,
                    eventCount = eventCounts[dk] ?: 0
                )
            )
        }
        return out
    }

    /** 하단 선택 날짜 바: "12/31 (목) · 3개" */
    fun selectionTitle(dateKey: String, count: Int): String {
        val cal = HaruForecastWidgetLogic.parseDayKey(dateKey) ?: return "$dateKey · ${count}개"
        val md = "${cal.get(Calendar.MONTH) + 1}/${cal.get(Calendar.DAY_OF_MONTH)}"
        val wd = WD_LABELS.getOrElse(cal.get(Calendar.DAY_OF_WEEK) - 1) { "" }
        return "$md ($wd) · ${count}개"
    }

    /** agenda_json의 monthEvents 배열 파싱. */
    fun parseMonthEvents(raw: String?): List<MonthEvent> {
        if (raw.isNullOrEmpty()) return emptyList()
        return try {
            val root = JSONObject(raw)
            val arr = root.optJSONArray("monthEvents") ?: return emptyList()
            val out = ArrayList<MonthEvent>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val d = o.optString("date", "")
                if (!HaruForecastWidgetLogic.isValidDateKey(d)) continue
                val rawTime = o.optString("time", "")
                val allDay = o.optBoolean("allDay", rawTime == "종일")
                out.add(
                    MonthEvent(
                        date = d,
                        time = if (allDay) "종일" else rawTime,
                        title = o.optString("title", ""),
                        allDay = allDay,
                        holiday = o.optBoolean("holiday", false)
                    )
                )
            }
            out
        } catch (_: Exception) {
            emptyList()
        }
    }

    /**
     * 월간 위젯이 쓰는 미완료 할 일 목록.
     * - forecastTasks: 오늘 이후(forecast 위젯과 공용, 날짜가 todayKey 이상인 것만)
     * - monthTasks: 오늘 이전(지난달~이번 달 지난 날짜의 미완료 할 일)
     * 같은 id는 한 번만 남긴다.
     */
    fun parseMonthTasks(raw: String?, todayKey: String): List<ForecastTask> {
        if (raw.isNullOrEmpty()) return emptyList()
        return try {
            val root = JSONObject(raw)
            val out = LinkedHashMap<String, ForecastTask>()
            val future = root.optJSONArray("forecastTasks")
            if (future != null) {
                for (i in 0 until future.length()) {
                    val o = future.optJSONObject(i) ?: continue
                    val date = o.optString("date", "")
                    if (!HaruForecastWidgetLogic.isValidDateKey(date) || date < todayKey) continue
                    val id = o.optString("id", "")
                    val key = id.ifEmpty { "f$i" }
                    if (out.containsKey(key)) continue
                    out[key] = ForecastTask(
                        id = id,
                        date = date,
                        time = o.optString("time", ""),
                        title = o.optString("title", ""),
                        starred = o.optBoolean("starred", false),
                        priority = o.optString("priority", ""),
                        category = if (o.optString("category", "") == "work") "work" else "personal"
                    )
                }
            }
            val past = root.optJSONArray("monthTasks")
            if (past != null) {
                for (i in 0 until past.length()) {
                    val o = past.optJSONObject(i) ?: continue
                    val date = o.optString("date", "")
                    if (!HaruForecastWidgetLogic.isValidDateKey(date) || date >= todayKey) continue
                    val id = o.optString("id", "")
                    val key = id.ifEmpty { "p$i" }
                    if (out.containsKey(key)) continue
                    out[key] = ForecastTask(
                        id = id,
                        date = date,
                        time = o.optString("time", ""),
                        title = o.optString("title", ""),
                        starred = o.optBoolean("starred", false),
                        priority = o.optString("priority", ""),
                        category = if (o.optString("category", "") == "work") "work" else "personal"
                    )
                }
            }
            out.values.toList()
        } catch (_: Exception) {
            emptyList()
        }
    }

    /** 선택한 날짜의 일정 + 미완료 할 일 목록 (일정 → 할 일, 시간순). */
    fun itemsForDate(
        dateKey: String,
        tasks: List<ForecastTask>,
        events: List<MonthEvent>
    ): List<MonthAgendaItem> {
        val evs = events.filter { it.date == dateKey }
            .sortedWith(compareBy<MonthEvent>({ if (it.allDay) 0 else 1 }, { if (it.allDay) "" else it.time }, { it.title }))
        val ts = tasks.filter { it.date == dateKey }
            .sortedWith(compareBy<ForecastTask>({ if (it.time.isBlank()) "99:99" else it.time }, { it.title }))
        val out = ArrayList<MonthAgendaItem>(evs.size + ts.size)
        for (e in evs) {
            out.add(
                MonthAgendaItem(
                    kind = "event",
                    date = dateKey,
                    displayTime = if (e.allDay) "종일" else e.time,
                    title = e.title,
                    starred = false,
                    priority = "",
                    category = "personal",
                    taskId = "",
                    holiday = e.holiday
                )
            )
        }
        for (t in ts) {
            out.add(
                MonthAgendaItem(
                    kind = "task",
                    date = dateKey,
                    displayTime = t.time,
                    title = HaruForecastWidgetLogic.titlePrefix(t) + t.title,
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

    /** 선택한 날짜의 일정 수 + 할 일 수 */
    fun countForDate(dateKey: String, tasks: List<ForecastTask>, events: List<MonthEvent>): Int =
        tasks.count { it.date == dateKey } + events.count { it.date == dateKey }

    // ---------------------------------------------------------------------
    // 미니 텍스트 칩 (하루 월간 캘린더 (미니텍스트) 위젯)
    // ---------------------------------------------------------------------

    /** 한 날짜 칸에 표시하는 미니 텍스트 칩 최대 개수. 나머지는 '+N' 으로 표시. */
    const val MAX_CHIPS = 2

    // 제목 앞에 붙은 시간 표기만 제거한다. ("09:00 연말 정산" -> "연말 정산", "[종일] 휴무" -> "휴무")
    private val LEADING_TIME = Regex("^\\s*(?:\\[(?:종일|\\d{1,2}:\\d{2})\\]|\\d{1,2}:\\d{2})\\s*[-–·:]?\\s*")
    private val WHITESPACE = Regex("\\s+")

    /** 칩에 넣을 제목 정리: 첫 줄만, 앞쪽 시간 표기 제거, 공백 병합. */
    fun chipTitle(raw: String): String {
        val firstLine = raw.lineSequence().firstOrNull()?.trim() ?: ""
        val stripped = LEADING_TIME.replace(firstLine, "")
        return WHITESPACE.replace(stripped, " ").trim()
    }

    /**
     * 날짜 칸의 미니 텍스트 칩 계산.
     * - 일정 → 할 일(시간순) 순서로 정렬 (선택 날짜 하단 목록 itemsForDate 와 같은 순서)
     * - 최대 2개까지 실제 제목을 칩으로 담고, 3개 이상이면 나머지 개수를 moreCount 로 돌려준다.
     */
    fun chipsForDate(
        dateKey: String,
        tasks: List<ForecastTask>,
        events: List<MonthEvent>
    ): MonthCellChips {
        val evs = events.filter { it.date == dateKey }
            .sortedWith(compareBy<MonthEvent>({ if (it.allDay) 0 else 1 }, { if (it.allDay) "" else it.time }, { it.title }))
        val ts = tasks.filter { it.date == dateKey }
            .sortedWith(compareBy<ForecastTask>({ if (it.time.isBlank()) "99:99" else it.time }, { it.title }))
        val total = evs.size + ts.size
        val chips = ArrayList<MonthChip>(minOf(total, MAX_CHIPS))
        for (e in evs) {
            if (chips.size >= MAX_CHIPS) break
            chips.add(MonthChip("event", chipTitle(e.title).ifEmpty { "일정" }))
        }
        for (t in ts) {
            if (chips.size >= MAX_CHIPS) break
            chips.add(MonthChip("task", chipTitle(t.title).ifEmpty { "할 일" }))
        }
        val more = if (total > MAX_CHIPS) total - MAX_CHIPS else 0
        return MonthCellChips(chips, more)
    }

    /** 3개 이상일 때 표시할 '+N' 라벨. 0이면 빈 문자열. */
    fun moreLabel(moreCount: Int): String = if (moreCount > 0) "+$moreCount" else ""

    /** 그리드 셀 배경 색상 분류: 0=평소, 1=오늘(테두리), 2=선택(채움) */
    fun cellHighlight(cell: MonthCell): Int = when {
        cell.isSelected -> 2
        cell.isToday -> 1
        else -> 0
    }

    /** 날짜 숫자 색 분류: "selected" | "today" | "otherMonth" | "sunday" | "saturday" | "normal" */
    fun cellTextKind(cell: MonthCell): String = when {
        cell.isSelected || cell.isToday -> "accent"
        !cell.inMonth -> "otherMonth"
        cell.weekday == Calendar.SUNDAY -> "sunday"
        cell.weekday == Calendar.SATURDAY -> "saturday"
        else -> "normal"
    }

    /** 하단 목록 비었을 때 표시할 문구 */
    const val EMPTY_LIST_TEXT = "일정·할 일이 없어요.\n눌러서 하루 앱 열기"
}
