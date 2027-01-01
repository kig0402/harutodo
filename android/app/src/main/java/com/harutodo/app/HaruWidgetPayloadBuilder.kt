package com.harutodo.app

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.concurrent.ConcurrentHashMap

/**
 * 백그라운드 동기화(HaruBackgroundSyncWorker)가 만드는 위젯 JSON 페이로드 생성기.
 *
 * index.html 의 `syncNativeWidget()` 이 만드는 JSON 과 같은 키·같은 계산 규칙을 그대로 옮긴
 * 순수 Kotlin 구현이다(Android 의존 없음 → JVM 단위 테스트로 JS 출력과 비교 가능).
 *
 * JS 와 맞춘 규칙
 *  - items: 오늘~+6일 일정(반복·여러 날·공휴일 포함, getEventsForDate) + 오늘까지(지난 날짜 포함) 미완료 할 일
 *  - forecastTasks: 오늘 이후 미완료 할 일(GTD 숨김 규칙 적용) / monthTasks: 오늘-45일~어제 미완료 할 일
 *  - monthEvents: 오늘-45일~+150일(196일) 일정(반복·여러 날·공휴일 포함) 최대 400개
 *  - weekDays: 월요일 시작 한 주, 날짜별 일정+할 일 최대 6개
 *  - todayCount: 오늘까지 미완료 할 일 수(GTD someday 등 숨김 제외)
 *  - 정렬·상한(items 50 / forecastTasks 200 / monthTasks 200 / monthEvents 400)
 */
object HaruWidgetPayloadBuilder {

    private const val DEFAULT_EVENT_COLOR = "#1b68e4"
    private const val OVERDUE_COLOR = "#e5484d"
    private const val HOLIDAY_COLOR = "#e5484d"

    const val DAYS_ITEMS = 7
    const val FORECAST_END_OFFSET = 6
    const val MONTH_START_OFFSET = -45
    const val MONTH_WINDOW_DAYS = 196
    const val MAX_ITEMS = 50
    const val MAX_FORECAST_TASKS = 200
    const val MAX_MONTH_EVENTS = 400
    const val MAX_MONTH_TASKS = 200
    const val MAX_WEEK_DAY_ITEMS = 6

    private val WD_NAMES = arrayOf("일", "월", "화", "수", "목", "금", "토")
    private val WORK_RE = Regex("업무|회사|직장|work", RegexOption.IGNORE_CASE)
    private val PERSONAL_RE = Regex("개인|가정|집|생활|personal", RegexOption.IGNORE_CASE)

    data class LunarParts(val month: Int, val day: Int, val isLeap: Boolean)

    private class Ctx(
        val tasks: List<JSONObject>,
        val events: List<JSONObject>,
        val today: LocalDate,
        val todayStr: String,
        val googleTaskLists: List<JSONObject>,
        val userTags: List<JSONObject>,
        val projects: List<JSONObject>
    )

    /**
     * @param tasks   Firestore tasks 페이로드들(할 일 전체)
     * @param events  Firestore events 페이로드들(일정 전체)
     * @param todayStr 기기 로컬 기준 오늘 "yyyy-MM-dd"
     * @param nowMillis updatedAt 으로 넣을 epoch ms
     * @param meta    Firestore meta/settings 페이로드(googleTaskLists·userTags·projectOrder) — 없으면 null
     * @param projects Firestore projects 페이로드들 — 없으면 빈 목록
     */
    fun build(
        tasks: List<JSONObject>,
        events: List<JSONObject>,
        todayStr: String,
        nowMillis: Long,
        meta: JSONObject? = null,
        projects: List<JSONObject> = emptyList()
    ): JSONObject {
        val today = LocalDate.parse(todayStr)
        val ctx = Ctx(
            tasks = tasks,
            events = events,
            today = today,
            todayStr = todayStr,
            googleTaskLists = toObjectList(meta?.optJSONArray("googleTaskLists")),
            userTags = toObjectList(meta?.optJSONArray("userTags")),
            projects = orderProjects(projects, toObjectList(meta?.optJSONArray("projectOrder")))
        )

        val endStr = today.plusDays(FORECAST_END_OFFSET.toLong()).toString()
        val tomorrowStr = today.plusDays(1).toString()
        val monthWinStart = today.plusDays(MONTH_START_OFFSET.toLong()).toString()

        fun dateLabelFor(ds: String): String {
            if (ds.isEmpty()) return ""
            if (ds < todayStr) return "지남"
            if (ds == todayStr) return "오늘"
            if (ds == tomorrowStr) return "내일"
            return try {
                val d = LocalDate.parse(ds)
                "${d.monthValue}/${d.dayOfMonth}(${WD_NAMES[d.dayOfWeek.value % 7]})"
            } catch (_: Exception) {
                ds
            }
        }

        // ── items: 오늘~+6일 일정 + 오늘까지 미완료 할 일 ─────────────────────
        val items = ArrayList<JSONObject>()
        for (i in 0 until DAYS_ITEMS) {
            val dStr = today.plusDays(i.toLong()).toString()
            for (ev in eventsForDate(ctx, dStr)) {
                val allDay = bool(ev, "isAllDay")
                items.add(
                    JSONObject().apply {
                        put("kind", "event")
                        put("date", dStr)
                        put("dateLabel", dateLabelFor(dStr))
                        put("time", if (allDay) "종일" else str(ev, "time"))
                        put("title", str(ev, "title"))
                        put("color", str(ev, "color").ifEmpty { DEFAULT_EVENT_COLOR })
                        put("starred", false)
                        put("overdue", false)
                    }
                )
            }
        }
        for (t in ctx.tasks) {
            val date = str(t, "date")
            if (bool(t, "done") || bool(t, "isNote") || date.isEmpty() || date > endStr) continue
            if (isGtdHiddenInPlanning(t, ctx.todayStr)) continue
            items.add(
                JSONObject().apply {
                    /* v513: 위젯 한 탭 완료가 이 id 로 할 일을 찾는다 — 백그라운드 동기화가 위젯 JSON 을 다시 쓸 때도 id 를 빠뜨리지 않는다 */
                    put("id", str(t, "id"))
                    put("kind", "task")
                    put("date", date)
                    put("dateLabel", dateLabelFor(date))
                    put("time", str(t, "time"))
                    put("title", str(t, "title"))
                    put("color", if (date < ctx.todayStr) OVERDUE_COLOR else DEFAULT_EVENT_COLOR)
                    put("starred", bool(t, "starred"))
                    put("overdue", date < ctx.todayStr)
                }
            )
        }
        items.sortWith { a, b ->
            val dc = str(a, "date").ifEmpty { "9999-99-99" }.compareTo(str(b, "date").ifEmpty { "9999-99-99" })
            if (dc != 0) return@sortWith dc
            val tc = itemTimeKey(a).compareTo(itemTimeKey(b))
            if (tc != 0) return@sortWith tc
            val ka = if (str(a, "kind") == "event") 0 else 1
            val kb = if (str(b, "kind") == "event") 0 else 1
            ka - kb
        }
        val itemsArr = takeJson(items, MAX_ITEMS)

        // ── forecastTasks: 오늘 이후 미완료 할 일 ─────────────────────────────
        val forecastList = ArrayList<JSONObject>()
        for (t in ctx.tasks) {
            val date = str(t, "date")
            if (bool(t, "done") || bool(t, "isNote") || date.isEmpty() || date < ctx.todayStr) continue
            if (isGtdHiddenInPlanning(t, ctx.todayStr)) continue
            forecastList.add(forecastTaskJson(ctx, t))
        }
        sortTasksByDateTime(forecastList)
        val forecastArr = takeJson(forecastList, MAX_FORECAST_TASKS)

        // ── monthEvents: 오늘-45일 ~ +150일 196일 일정 ─────────────────────────
        val monthEvents = JSONArray()
        var monthEventsFull = false
        for (i in 0 until MONTH_WINDOW_DAYS) {
            val dStr = today.plusDays((MONTH_START_OFFSET + i).toLong()).toString()
            for (ev in eventsForDate(ctx, dStr)) {
                if (monthEvents.length() >= MAX_MONTH_EVENTS) {
                    monthEventsFull = true
                    break
                }
                val allDay = bool(ev, "isAllDay")
                monthEvents.put(
                    JSONObject().apply {
                        put("date", dStr)
                        put("time", if (allDay) "종일" else str(ev, "time"))
                        put("title", str(ev, "title"))
                        put("allDay", allDay)
                        put("holiday", bool(ev, "isHoliday"))
                    }
                )
            }
            if (monthEventsFull) break
        }

        // ── monthTasks: 오늘-45일 ~ 어제 미완료 할 일 ─────────────────────────
        val monthTaskList = ArrayList<JSONObject>()
        for (t in ctx.tasks) {
            val date = str(t, "date")
            if (bool(t, "done") || bool(t, "isNote") || date.isEmpty()) continue
            if (date < monthWinStart || date >= ctx.todayStr) continue
            if (isGtdHiddenInPlanning(t, ctx.todayStr)) continue
            monthTaskList.add(monthTaskJson(ctx, t))
        }
        sortTasksByDateTime(monthTaskList)
        val monthTasksArr = takeJson(monthTaskList, MAX_MONTH_TASKS)

        // ── todayCount ───────────────────────────────────────────────────────
        var todayCount = 0
        for (t in ctx.tasks) {
            val date = str(t, "date")
            if (bool(t, "done") || bool(t, "isNote") || date.isEmpty() || date > ctx.todayStr) continue
            if (isGtdHiddenInPlanning(t, ctx.todayStr)) continue
            todayCount++
        }

        // ── weekDays: 월요일 시작 한 주 ────────────────────────────────────────
        val jsDow = today.dayOfWeek.value % 7 // 일=0 … 토=6
        val wStart = today.minusDays(((jsDow + 6) % 7).toLong())
        val wEnd = wStart.plusDays(6)
        val weekRange = "${wStart.monthValue}/${wStart.dayOfMonth} ~ ${wEnd.monthValue}/${wEnd.dayOfMonth}"
        val weekDaysArr = JSONArray()
        for (i in 0 until 7) {
            val wdDate = wStart.plusDays(i.toLong())
            val dStr = wdDate.toString()
            val dItems = ArrayList<JSONObject>()
            for (ev in eventsForDate(ctx, dStr)) {
                val allDay = bool(ev, "isAllDay")
                dItems.add(
                    JSONObject().apply {
                        put("kind", "event")
                        put("time", if (allDay) "" else str(ev, "time"))
                        put("title", str(ev, "title"))
                        put("color", str(ev, "color").ifEmpty { DEFAULT_EVENT_COLOR })
                    }
                )
            }
            val dTasks = ArrayList<JSONObject>()
            for (t in ctx.tasks) {
                if (bool(t, "done") || bool(t, "isNote")) continue
                if (str(t, "date") != dStr) continue
                if (isGtdHiddenInPlanning(t, ctx.todayStr)) continue
                dTasks.add(t)
            }
            dTasks.sortWith(compareBy<JSONObject>({ str(it, "time").ifEmpty { "99:99" } }))
            for (t in dTasks) {
                dItems.add(
                    JSONObject().apply {
                        put("kind", "task")
                        put("time", str(t, "time"))
                        put("title", str(t, "title"))
                        put("color", if (dStr < ctx.todayStr) OVERDUE_COLOR else DEFAULT_EVENT_COLOR)
                    }
                )
            }
            weekDaysArr.put(
                JSONObject().apply {
                    put("date", dStr)
                    put("dayNum", wdDate.dayOfMonth)
                    put("wdLabel", WD_NAMES[jsDow(wdDate)])
                    put("isToday", dStr == ctx.todayStr)
                    put("isSat", wdDate.dayOfWeek.value == 6)
                    put("isSun", wdDate.dayOfWeek.value == 7)
                    put("items", takeJson(dItems, MAX_WEEK_DAY_ITEMS))
                }
            )
        }

        return JSONObject().apply {
            put("updatedAt", nowMillis)
            put("todayStr", ctx.todayStr)
            put("todayCount", todayCount)
            put("weekRange", weekRange)
            put("weekDays", weekDaysArr)
            put("items", itemsArr)
            put("forecastTasks", forecastArr)
            put("monthEvents", monthEvents)
            put("monthTasks", monthTasksArr)
        }
    }

    /** JS `isGtdHiddenInPlanning(t, todayStr)` — someday 는 항상, waiting 은 날짜가 오늘 이후면 숨김. */
    fun isGtdHiddenInPlanning(t: JSONObject, todayStr: String): Boolean {
        val b = gtdBucketOf(t)
        if (b.isEmpty()) return false
        if (b == "someday") return true
        val date = str(t, "date")
        return !(date.isNotEmpty() && date <= todayStr)
    }

    private fun gtdBucketOf(t: JSONObject): String {
        val b = str(t, "gtdBucket")
        return if (b == "waiting" || b == "someday") b else ""
    }

    private fun forecastTaskJson(ctx: Ctx, t: JSONObject): JSONObject = JSONObject().apply {
        put("id", str(t, "id"))
        put("kind", "task")
        put("date", str(t, "date"))
        put("time", str(t, "time"))
        put("title", str(t, "title"))
        put("color", DEFAULT_EVENT_COLOR)
        put("starred", bool(t, "starred"))
        put("priority", normalizePriority(str(t, "priority")))
        put("category", if (getTaskCategory(ctx, t) == "work") "work" else "personal")
    }

    /** monthTasks 항목은 JS 와 같이 id·date·time·title·starred·priority·category 만 담는다(kind·color 없음). */
    private fun monthTaskJson(ctx: Ctx, t: JSONObject): JSONObject = JSONObject().apply {
        put("id", str(t, "id"))
        put("date", str(t, "date"))
        put("time", str(t, "time"))
        put("title", str(t, "title"))
        put("starred", bool(t, "starred"))
        put("priority", normalizePriority(str(t, "priority")))
        put("category", if (getTaskCategory(ctx, t) == "work") "work" else "personal")
    }

    private fun sortTasksByDateTime(list: MutableList<JSONObject>) {
        list.sortWith(compareBy<JSONObject>({ str(it, "date") }, { str(it, "time").ifEmpty { "99:99" } }))
    }

    private fun itemTimeKey(o: JSONObject): String {
        val tm = str(o, "time")
        if (tm.isNotEmpty() && tm != "종일") return tm
        return if (str(o, "kind") == "event") "00:00" else "99:99"
    }

    private fun jsDow(d: LocalDate): Int = d.dayOfWeek.value % 7

    private fun takeJson(list: List<JSONObject>, max: Int): JSONArray {
        val out = JSONArray()
        for (i in 0 until minOf(max, list.size)) out.put(list[i])
        return out
    }

    private fun toObjectList(arr: JSONArray?): List<JSONObject> {
        if (arr == null) return emptyList()
        val out = ArrayList<JSONObject>(arr.length())
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    private fun orderProjects(projects: List<JSONObject>, projectOrder: List<JSONObject>): List<JSONObject> {
        if (projects.isEmpty() || projectOrder.isEmpty()) return projects
        val pos = HashMap<String, Int>()
        for (i in projectOrder.indices) {
            val id = str(projectOrder[i], "id")
            if (id.isNotEmpty()) pos[id] = i
        }
        if (pos.isEmpty()) return projects
        return projects.withIndex().sortedWith(
            compareBy({ pos[str(it.value, "id")] ?: 999999 }, { it.index })
        ).map { it.value }
    }

    /** JS `normalizePriority` — high/medium/low 외에는 ''. */
    fun normalizePriority(p: String): String = if (p == "high" || p == "medium" || p == "low") p else ""

    // ── 일정 발생 판정 (JS doesEventOccurOnDate) ─────────────────────────────

    /** JS `doesEventOccurOnDate(ev, dateStr)` 와 같은 규칙으로 그 날짜에 일정이 있는지 판정. */
    fun doesEventOccurOnDate(ev: JSONObject, dateStr: String): Boolean {
        val evDate = str(ev, "date")
        if (evDate.isEmpty() || dateStr.isEmpty()) return false
        val rep = str(ev, "repeat")
        if (rep.isEmpty()) {
            val end = str(ev, "endDate")
            if (end.isNotEmpty() && end > evDate) return dateStr >= evDate && dateStr <= end
            return evDate == dateStr
        }
        if (dateStr < evDate) return false
        if (evDate.length < 10 || dateStr.length < 10) return false
        return when (rep) {
            "weekly" -> {
                val diff = try {
                    ChronoUnit.DAYS.between(LocalDate.parse(evDate), LocalDate.parse(dateStr))
                } catch (_: Exception) {
                    return false
                }
                diff >= 0 && diff % 7L == 0L
            }
            "monthly" -> dateStr.substring(8, 10) == evDate.substring(8, 10)
            "yearly" -> dateStr.substring(5) == evDate.substring(5)
            "lunar_yearly" -> {
                var lm = intVal(ev, "lunarMonth")
                var ld = intVal(ev, "lunarDay")
                if (lm == 0 || ld == 0) {
                    val base = lunarParts(evDate) ?: return false
                    lm = base.month
                    ld = base.day
                }
                val lp = lunarParts(dateStr) ?: return false
                !lp.isLeap && lp.month == lm && lp.day == ld
            }
            else -> evDate == dateStr
        }
    }

    /**
     * 한 날짜의 일정 목록 (JS `getEventsForDate`).
     * - calendarEvents 중 그 날짜에 발생하는 일정(반복·여러 날 확장)
     * - 한국 공휴일(고정 + 변동 공휴일 표 2025~2030)을 합성 일정으로 맨 앞에 추가.
     *   같은 날 같은 이름(또는 이름을 포함하는) 일정이 이미 있으면 공휴일은 넣지 않는다.
     */
    private fun eventsForDate(ctx: Ctx, dateStr: String): List<JSONObject> {
        val matched = ArrayList<JSONObject>()
        for (ev in ctx.events) if (doesEventOccurOnDate(ev, dateStr)) matched.add(ev)
        val hol = koreanHoliday(dateStr)
        if (hol.isNotEmpty()) {
            val hasSame = matched.any {
                val title = str(it, "title")
                title == hol || title.contains(hol)
            }
            if (!hasSame) {
                val synth = JSONObject().apply {
                    put("id", "kr_hol_$dateStr")
                    put("title", hol)
                    put("date", dateStr)
                    put("time", "")
                    put("endTime", "")
                    put("isAllDay", true)
                    put("color", HOLIDAY_COLOR)
                    put("isHoliday", true)
                    put("canEdit", false)
                }
                val out = ArrayList<JSONObject>(matched.size + 1)
                out.add(synth)
                out.addAll(matched)
                return out
            }
        }
        return matched
    }

    /** JS `getKoreanHoliday` — 변동 공휴일(2025~2030 표) → 고정 공휴일(매년) 순. */
    fun koreanHoliday(dateStr: String): String {
        if (dateStr.length < 10) return ""
        return VARIABLE_HOLIDAYS[dateStr] ?: FIXED_HOLIDAYS[dateStr.substring(5)] ?: ""
    }

    // ── 음력 (JS getLunarParts: Intl en-US-u-ca-chinese) ──────────────────────
    // 1994~2045 음력연도 표. Node ICU(en-US-u-ca-chinese)로 뽑아 왕복 검증한 값이다.
    // 범위 밖 날짜는 null(JS 는 Intl 로 임의 연도 계산).
    private const val LUNAR_YEAR_START = 1994 // 1994-02-10 음력 1/1
    private val LUNAR_NEW_YEAR_EPOCH_DAY = intArrayOf(8806, 9161, 9545, 9899, 10254, 10638, 10992, 11346, 11730, 12084, 12439, 12823, 13177, 13562, 13916, 14270, 14654, 15008, 15362, 15746, 16101, 16485, 16839, 17194, 17578, 17932, 18286, 18670, 19024, 19379, 19763, 20117, 20501, 20856, 21209, 21593, 21947, 22302, 22686, 23041, 23425, 23779, 24133, 24517, 24871, 25225, 25609, 25964, 26319, 26703, 27057, 27441)
    private val LUNAR_YEAR_INFO = intArrayOf(2647, 70870, 858, 1749, 44745, 1865, 1683, 38187, 1323, 2651, 21850, 1386, 64341, 2980, 2889, 47763, 2709, 1325, 35437, 2741, 79274, 1490, 3493, 56650, 3658, 3221, 38190, 1366, 2741, 21938, 1746, 52901, 3877, 1610, 44183, 1195, 1371, 27350, 2921, 96082, 2898, 2853, 55883, 2635, 1195, 42331, 1453, 2922, 23378, 3474, 64805, 3365)

    private val lunarCache = ConcurrentHashMap<String, LunarParts>()

    /** JS `getLunarParts(dateStr)` — 음력 월/일/윤달 여부. 표 범위(1994~2045) 밖이면 null. */
    fun lunarParts(dateStr: String): LunarParts? {
        val cached = lunarCache[dateStr]
        if (cached != null) return cached
        val res = computeLunarParts(dateStr)
        if (res != null) lunarCache[dateStr] = res
        return res
    }

    private fun computeLunarParts(dateStr: String): LunarParts? {
        if (dateStr.length != 10) return null
        val ep = try {
            LocalDate.parse(dateStr).toEpochDay().toInt()
        } catch (_: Exception) {
            return null
        }
        try {
            if (ep < LUNAR_NEW_YEAR_EPOCH_DAY[0]) return null
            var yi = -1
            for (i in LUNAR_NEW_YEAR_EPOCH_DAY.indices) {
                if (LUNAR_NEW_YEAR_EPOCH_DAY[i] <= ep) yi = i else break
            }
            if (yi < 0) return null
            val info = LUNAR_YEAR_INFO[yi]
            val leap = info shr 13
            val monthCount = if (leap > 0) 13 else 12
            var total = 0
            for (i in 0 until monthCount) total += if ((info and (1 shl i)) != 0) 30 else 29
            if (ep >= LUNAR_NEW_YEAR_EPOCH_DAY[yi] + total) return null
            var off = ep - LUNAR_NEW_YEAR_EPOCH_DAY[yi]
            for (i in 0 until monthCount) {
                val len = if ((info and (1 shl i)) != 0) 30 else 29
                if (off < len) {
                    val isLeap = leap > 0 && i == leap
                    val month = if (leap > 0 && i >= leap) i else i + 1
                    return LunarParts(month = month, day = off + 1, isLeap = isLeap)
                }
                off -= len
            }
            return null
        } catch (_: Exception) {
            return null
        }
    }

    // ── 카테고리 (JS getTaskCategory) ─────────────────────────────────────────

    private fun getTaskListTitle(ctx: Ctx, t: JSONObject): String {
        val lists: List<JSONObject> = ctx.googleTaskLists.ifEmpty {
            listOf(JSONObject().apply {
                put("id", "__default__")
                put("title", "기본함")
                put("isDefault", true)
            })
        }
        val listId = str(t, "googleListId")
        val lst = lists.firstOrNull { l ->
            str(l, "id") == listId || (listId.isEmpty() && bool(l, "isDefault"))
        }
        val title = if (lst != null) str(lst, "title").ifEmpty { str(t, "googleListTitle") } else str(t, "googleListTitle")
        return title.trim()
    }

    private fun getTaskCategory(ctx: Ctx, t: JSONObject): String {
        val lt = getTaskListTitle(ctx, t)
        if (WORK_RE.containsMatchIn(lt)) return "work"
        if (PERSONAL_RE.containsMatchIn(lt)) return "personal"
        val tags = t.optJSONArray("tags")
        if (tags != null && tags.length() > 0) {
            for (i in 0 until tags.length()) {
                val rawTag = if (tags.isNull(i)) null else tags.opt(i)
                val tid = when (rawTag) {
                    is String -> rawTag
                    null -> ""
                    else -> rawTag.toString()
                }
                val tg = ctx.userTags.firstOrNull { str(it, "id") == tid || str(it, "name") == tid }
                val tn = if (tg != null) str(tg, "name").ifEmpty { tid } else tid
                if (WORK_RE.containsMatchIn(tn)) return "work"
                if (PERSONAL_RE.containsMatchIn(tn)) return "personal"
            }
        }
        val taskId = str(t, "id")
        if (ctx.projects.isNotEmpty() && taskId.isNotEmpty()) {
            val proj = ctx.projects.firstOrNull { p ->
                val nodes = p.optJSONArray("nodes") ?: return@firstOrNull false
                var found = false
                for (i in 0 until nodes.length()) {
                    val n = nodes.optJSONObject(i) ?: continue
                    if (str(n, "taskId") == taskId) {
                        found = true
                        break
                    }
                }
                found
            }
            if (proj != null) {
                val plstId = str(proj, "listId")
                if (plstId.isNotEmpty()) {
                    val plst = ctx.googleTaskLists.firstOrNull { str(it, "id") == plstId }
                    val plt = if (plst != null) str(plst, "title") else ""
                    if (WORK_RE.containsMatchIn(plt)) return "work"
                    if (PERSONAL_RE.containsMatchIn(plt)) return "personal"
                }
            }
        }
        return ""
    }

    // ── JSON 값 읽기 (JS 의 truthy / || '' 와 같은 해석) ──────────────────────

    private fun raw(o: JSONObject?, key: String): Any? {
        if (o == null || !o.has(key) || o.isNull(key)) return null
        return o.opt(key)
    }

    private fun str(o: JSONObject?, key: String): String {
        val v = raw(o, key) ?: return ""
        return when (v) {
            is String -> v
            is Number -> v.toString()
            is Boolean -> v.toString()
            else -> ""
        }
    }

    private fun bool(o: JSONObject?, key: String): Boolean {
        val v = raw(o, key) ?: return false
        return when (v) {
            is Boolean -> v
            is Number -> v.toDouble() != 0.0 && !v.toDouble().isNaN()
            is String -> v.isNotEmpty()
            else -> false
        }
    }

    private fun intVal(o: JSONObject?, key: String): Int {
        val v = raw(o, key) ?: return 0
        return when (v) {
            is Number -> if (v.toDouble().isFinite()) v.toInt() else 0
            is String -> v.trim().toIntOrNull() ?: 0
            else -> 0
        }
    }

    // ── 한국 공휴일 (index.html KR_FIXED_HOLIDAYS / KR_VARIABLE_HOLIDAYS 그대로) ──
    private val FIXED_HOLIDAYS: Map<String, String> = mapOf(
        "01-01" to "신정",
        "03-01" to "삼일절",
        "05-05" to "어린이날",
        "06-06" to "현충일",
        "08-15" to "광복절",
        "10-03" to "개천절",
        "10-09" to "한글날",
        "12-25" to "성탄절",
    )
    private val VARIABLE_HOLIDAYS: Map<String, String> = mapOf(
        "2025-01-27" to "임시공휴일",
        "2025-01-28" to "설날 연휴",
        "2025-01-29" to "설날",
        "2025-01-30" to "설날 연휴",
        "2025-03-03" to "대체공휴일(삼일절)",
        "2025-05-05" to "어린이날·부처님오신날",
        "2025-05-06" to "대체공휴일",
        "2025-06-03" to "제21대 대통령선거",
        "2025-10-05" to "추석 연휴",
        "2025-10-06" to "추석",
        "2025-10-07" to "추석 연휴",
        "2025-10-08" to "대체공휴일(추석)",
        "2026-02-16" to "설날 연휴",
        "2026-02-17" to "설날",
        "2026-02-18" to "설날 연휴",
        "2026-03-02" to "대체공휴일(삼일절)",
        "2026-05-24" to "부처님오신날",
        "2026-05-25" to "대체공휴일(부처님오신날)",
        "2026-06-03" to "전국동시지방선거",
        "2026-08-17" to "대체공휴일(광복절)",
        "2026-09-24" to "추석 연휴",
        "2026-09-25" to "추석",
        "2026-09-26" to "추석 연휴",
        "2026-10-05" to "대체공휴일(개천절)",
        "2027-02-06" to "설날 연휴",
        "2027-02-07" to "설날",
        "2027-02-08" to "설날 연휴",
        "2027-02-09" to "대체공휴일(설날)",
        "2027-05-13" to "부처님오신날",
        "2027-08-16" to "대체공휴일(광복절)",
        "2027-09-14" to "추석 연휴",
        "2027-09-15" to "추석",
        "2027-09-16" to "추석 연휴",
        "2027-10-04" to "대체공휴일(개천절)",
        "2027-10-11" to "대체공휴일(한글날)",
        "2028-01-26" to "설날 연휴",
        "2028-01-27" to "설날",
        "2028-01-28" to "설날 연휴",
        "2028-04-12" to "제23대 국회의원선거",
        "2028-05-02" to "부처님오신날",
        "2028-10-02" to "추석 연휴",
        "2028-10-03" to "개천절·추석",
        "2028-10-04" to "추석 연휴",
        "2028-10-05" to "대체공휴일(추석)",
        "2029-02-12" to "설날 연휴",
        "2029-02-13" to "설날",
        "2029-02-14" to "설날 연휴",
        "2029-05-07" to "대체공휴일(어린이날)",
        "2029-05-20" to "부처님오신날",
        "2029-05-21" to "대체공휴일(부처님오신날)",
        "2029-09-21" to "추석 연휴",
        "2029-09-22" to "추석",
        "2029-09-23" to "추석 연휴",
        "2029-09-24" to "대체공휴일(추석)",
        "2030-02-02" to "설날 연휴",
        "2030-02-03" to "설날",
        "2030-02-04" to "설날 연휴",
        "2030-02-05" to "대체공휴일(설날)",
        "2030-05-06" to "대체공휴일(어린이날)",
        "2030-05-09" to "부처님오신날",
        "2030-09-11" to "추석 연휴",
        "2030-09-12" to "추석",
        "2030-09-13" to "추석 연휴",
    )

}
