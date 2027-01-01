package com.harutodo.app

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.TimeUnit

class HaruBackgroundSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_SYNC, Context.MODE_PRIVATE)
        val uid = prefs.getString("uid", "") ?: ""
        val refreshToken = prefs.getString("refreshToken", "") ?: ""
        val apiKey = prefs.getString("apiKey", "") ?: ""
        val projectId = prefs.getString("projectId", "") ?: ""
        if (uid.isEmpty() || refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) {
            return Result.success()
        }

        val idToken = exchangeRefreshToken(apiKey, refreshToken) ?: return Result.retry()
        val docJson = fetchFirestoreDoc(projectId, uid, idToken) ?: return Result.retry()

        val fields = docJson.optJSONObject("fields") ?: return Result.success()
        val remoteUpdated = fields.optJSONObject("updated_at")?.optString("stringValue", "") ?: ""
        val lastBgUpdated = prefs.getString("lastBgUpdated", "") ?: ""
        if (remoteUpdated.isNotEmpty() && remoteUpdated == lastBgUpdated) {
            return Result.success()
        }

        val schemaVersion = fields.optJSONObject("schemaVersion")
            ?.optString("integerValue", "")
            ?.toIntOrNull() ?: 1

        val calEvents = mutableListOf<JSONObject>()
        val tasksList = mutableListOf<JSONObject>()

        if (schemaVersion == 2) {
            tasksList.addAll(fetchFirestoreSubcollectionPayloads(projectId, uid, "tasks", idToken))
            calEvents.addAll(fetchFirestoreSubcollectionPayloads(projectId, uid, "events", idToken))
        } else {
            val snapshotStr = fields.optJSONObject("snapshotJson")?.optString("stringValue", "") ?: ""
            if (snapshotStr.isEmpty()) return Result.success()

            val arr = try {
                JSONArray(snapshotStr)
            } catch (_: Exception) {
                return Result.success()
            }

            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                if (obj.optString("__meta") == "haru_calendar_v1") {
                    val evArr = obj.optJSONArray("calendarEvents")
                    if (evArr != null) {
                        for (j in 0 until evArr.length()) {
                            evArr.optJSONObject(j)?.let { calEvents.add(it) }
                        }
                    }
                } else if (obj.has("title")) {
                    tasksList.add(obj)
                }
            }
        }

        val df = SimpleDateFormat("yyyy-MM-dd", Locale.KOREA)
        val cal = Calendar.getInstance()
        val todayStr = df.format(cal.time)
        cal.add(Calendar.DAY_OF_YEAR, 1)
        val tomorrowStr = df.format(cal.time)
        cal.add(Calendar.DAY_OF_YEAR, 5)
        val endStr = df.format(cal.time)
        val wdNames = arrayOf("일", "월", "화", "수", "목", "금", "토")

        fun dateLabelFor(ds: String): String {
            if (ds.isEmpty()) return ""
            if (ds < todayStr) return "지남"
            if (ds == todayStr) return "오늘"
            if (ds == tomorrowStr) return "내일"
            return try {
                val d = df.parse(ds) ?: return ds
                val c = Calendar.getInstance().apply { time = d }
                "${c.get(Calendar.MONTH) + 1}/${c.get(Calendar.DAY_OF_MONTH)}(${wdNames[c.get(Calendar.DAY_OF_WEEK) - 1]})"
            } catch (_: Exception) {
                ds
            }
        }

        val alarmsArr = JSONArray()
        val widgetItems = mutableListOf<JSONObject>()
        var todayCount = 0

        for (t in tasksList) {
            val done = t.optBoolean("done", false)
            val isNote = t.optBoolean("isNote", false)
            val date = t.optString("date", "")
            val time = t.optString("time", "")
            val title = t.optString("title", "")
            val id = t.optString("id", "")
            val starred = t.optBoolean("starred", false)

            if (!done && date.isNotEmpty() && time.isNotEmpty()) {
                val rawOff = t.optInt("remindOffset", 0)
                val target = calcReminderTarget(date, time, rawOff)
                if (target != null) {
                    val (rDate, rTime, rOff) = target
                    val prefix = if (rOff > 0) "[${rOff}분전] " else ""
                    alarmsArr.put(JSONObject().apply {
                        put("id", id)
                        put("title", "$prefix$title")
                        put("date", rDate)
                        put("time", rTime)
                    })
                }
            }
            if (!done && !isNote && date.isNotEmpty() && date <= todayStr) {
                todayCount++
            }
            if (!done && !isNote && date.isNotEmpty() && date <= endStr) {
                widgetItems.add(JSONObject().apply {
                    /* v513: 위젯 한 탭 완료가 이 id 로 할 일을 찾는다 — 백그라운드 동기화가 위젯 JSON 을 다시 쓸 때도 id 를 빠뜨리지 않는다 */
                    put("id", id)
                    put("kind", "task")
                    put("date", date)
                    put("dateLabel", dateLabelFor(date))
                    put("time", time)
                    put("title", title)
                    put("color", if (date < todayStr) "#e5484d" else "#1b68e4")
                    put("starred", starred)
                    put("overdue", date < todayStr)
                })
            }
        }

        for (ev in calEvents) {
            val isHoliday = ev.optBoolean("isHoliday", false)
            val isAllDay = ev.optBoolean("isAllDay", false)
            val date = ev.optString("date", "")
            val time = ev.optString("time", "")
            val title = ev.optString("title", "")
            val id = ev.optString("id", "")
            val repeat = ev.optString("repeat", "")
            val color = ev.optString("color", "#1b68e4")

            if (!isHoliday && !isAllDay && date.isNotEmpty() && time.isNotEmpty()) {
                val rawOff = if (ev.has("remindOffset") && !ev.isNull("remindOffset")) ev.optInt("remindOffset", 15) else 15
                val occDates = if (repeat.isEmpty()) listOf(date) else expandRepeatDates(ev, todayStr, 14)
                for (dk in occDates) {
                    val target = calcReminderTarget(dk, time, rawOff)
                    if (target != null) {
                        val (rDate, rTime, rOff) = target
                        val prefix = if (rOff > 0) "[${rOff}분전] " else ""
                        alarmsArr.put(JSONObject().apply {
                            put("id", "ev_${id}_$dk")
                            put("title", "${prefix}📅 $title")
                            put("date", rDate)
                            put("time", rTime)
                        })
                    }
                }
            }
            if (date in todayStr..endStr && repeat.isEmpty()) {
                widgetItems.add(JSONObject().apply {
                    put("kind", "event")
                    put("date", date)
                    put("dateLabel", dateLabelFor(date))
                    put("time", if (isAllDay) "종일" else time)
                    put("title", title)
                    put("color", color)
                    put("starred", false)
                    put("overdue", false)
                })
            }
        }

        // '하루 예정 일자별' 위젯용: 오늘 이후 날짜가 있는 미완료 할 일 전체(이후 슬롯까지 커버)
        val forecastList = mutableListOf<JSONObject>()
        for (t in tasksList) {
            val done = t.optBoolean("done", false)
            val isNote = t.optBoolean("isNote", false)
            val date = t.optString("date", "")
            if (done || isNote || date.isEmpty() || date < todayStr) continue
            val gtd = t.optString("gtdBucket", "")
            if (gtd == "someday") continue
            if (gtd == "waiting" && date > todayStr) continue
            forecastList.add(JSONObject().apply {
                put("id", t.optString("id", ""))
                put("kind", "task")
                put("date", date)
                put("time", t.optString("time", ""))
                put("title", t.optString("title", ""))
                put("color", "#1b68e4")
                put("starred", t.optBoolean("starred", false))
                put("priority", t.optString("priority", ""))
                put("category", if (t.optString("category", "") == "work") "work" else "personal")
            })
        }
        forecastList.sortWith { a, b ->
            val dc = a.optString("date", "").compareTo(b.optString("date", ""))
            if (dc != 0) return@sortWith dc
            val ta = a.optString("time", "").ifEmpty { "99:99" }
            val tb = b.optString("time", "").ifEmpty { "99:99" }
            ta.compareTo(tb)
        }
        val forecastArr = JSONArray()
        for (i in 0 until minOf(200, forecastList.size)) {
            forecastArr.put(forecastList[i])
        }

        widgetItems.sortWith { a, b ->
            val da = a.optString("date", "9999-99-99")
            val db = b.optString("date", "9999-99-99")
            val dc = da.compareTo(db)
            if (dc != 0) return@sortWith dc
            val taRaw = a.optString("time", "")
            val tbRaw = b.optString("time", "")
            val ka = a.optString("kind", "task")
            val kb = b.optString("kind", "task")
            val ta = if (taRaw.isNotEmpty() && taRaw != "종일") taRaw else if (ka == "event") "00:00" else "99:99"
            val tb = if (tbRaw.isNotEmpty() && tbRaw != "종일") tbRaw else if (kb == "event") "00:00" else "99:99"
            val tc = ta.compareTo(tb)
            if (tc != 0) return@sortWith tc
            (if (ka == "event") 0 else 1) - (if (kb == "event") 0 else 1)
        }

        val mondayCal = (Calendar.getInstance().apply {
            val dow = get(Calendar.DAY_OF_WEEK)
            val offset = if (dow == Calendar.SUNDAY) -6 else (Calendar.MONDAY - dow)
            add(Calendar.DAY_OF_MONTH, offset)
        })
        val sundayCal = (mondayCal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, 6) }
        val weekRange = "${mondayCal.get(Calendar.MONTH) + 1}/${mondayCal.get(Calendar.DAY_OF_MONTH)} ~ ${sundayCal.get(Calendar.MONTH) + 1}/${sundayCal.get(Calendar.DAY_OF_MONTH)}"
        val wdArr = arrayOf("일", "월", "화", "수", "목", "금", "토")
        val weekDaysArr = JSONArray()
        for (i in 0 until 7) {
            val c = (mondayCal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) }
            val dStr = df.format(c.time)
            val dItems = JSONArray()
            for (ev in calEvents) {
                if (ev.optString("date", "") == dStr && ev.optString("repeat", "").isEmpty()) {
                    dItems.put(JSONObject().apply {
                        put("kind", "event")
                        put("time", if (ev.optBoolean("isAllDay", false)) "" else ev.optString("time", ""))
                        put("title", ev.optString("title", ""))
                        put("color", ev.optString("color", "#1b68e4"))
                    })
                }
            }
            for (t in tasksList) {
                if (!t.optBoolean("done", false) && !t.optBoolean("isNote", false) && t.optString("date", "") == dStr) {
                    dItems.put(JSONObject().apply {
                        put("kind", "task")
                        put("time", t.optString("time", ""))
                        put("title", t.optString("title", ""))
                        put("color", if (dStr < todayStr) "#e5484d" else "#1b68e4")
                    })
                }
            }
            weekDaysArr.put(JSONObject().apply {
                put("date", dStr)
                put("dayNum", c.get(Calendar.DAY_OF_MONTH))
                put("wdLabel", wdArr[c.get(Calendar.DAY_OF_WEEK) - 1])
                put("isToday", dStr == todayStr)
                put("isSat", c.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY)
                put("isSun", c.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY)
                put("items", dItems)
            })
        }

        val limitedArr = JSONArray()
        for (i in 0 until minOf(50, widgetItems.size)) {
            limitedArr.put(widgetItems[i])
        }
        val widgetPayload = JSONObject().apply {
            put("updatedAt", System.currentTimeMillis())
            put("todayStr", todayStr)
            put("todayCount", todayCount)
            put("weekRange", weekRange)
            put("weekDays", weekDaysArr)
            put("items", limitedArr)
            put("forecastTasks", forecastArr)
        }

        AlarmScheduler.syncAlarms(applicationContext, alarmsArr.toString())
        applicationContext.getSharedPreferences("haru_alarms_prefs", Context.MODE_PRIVATE)
            .edit()
            .putInt("today_badge_count", todayCount)
            .apply()

        applicationContext.getSharedPreferences(
            HaruAgendaWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        )
            .edit()
            .putString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, widgetPayload.toString())
            .apply()
        HaruAgendaWidgetProvider.refreshAll(applicationContext)
        HaruWeekWidgetProvider.refreshAll(applicationContext)
        HaruForecastWidgetProvider.refreshAll(applicationContext)
        HaruMonthWidgetProvider.refreshAll(applicationContext)
        HaruMonthTextWidgetProvider.refreshAll(applicationContext)

        if (remoteUpdated.isNotEmpty()) {
            prefs.edit().putString("lastBgUpdated", remoteUpdated).apply()
        }
        return Result.success()
    }

    private fun normalizeRemindOffset(v: Int): Int {
        return when (v) {
            15, 30 -> v
            10 -> 15
            else -> 0
        }
    }

    private fun calcReminderTarget(dateStr: String, timeStr: String, offsetMin: Int): Triple<String, String, Int>? {
        if (dateStr.length < 10 || timeStr.length < 5) return null
        return try {
            val dp = dateStr.split("-")
            val tp = timeStr.split(":")
            if (dp.size != 3 || tp.size < 2) return null
            val off = normalizeRemindOffset(offsetMin)
            val c = Calendar.getInstance().apply {
                set(Calendar.YEAR, dp[0].toInt())
                set(Calendar.MONTH, dp[1].toInt() - 1)
                set(Calendar.DAY_OF_MONTH, dp[2].toInt())
                set(Calendar.HOUR_OF_DAY, tp[0].toInt())
                set(Calendar.MINUTE, tp[1].toInt())
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
                if (off > 0) add(Calendar.MINUTE, -off)
            }
            val dOut = String.format(
                Locale.US,
                "%04d-%02d-%02d",
                c.get(Calendar.YEAR),
                c.get(Calendar.MONTH) + 1,
                c.get(Calendar.DAY_OF_MONTH)
            )
            val tOut = String.format(
                Locale.US,
                "%02d:%02d",
                c.get(Calendar.HOUR_OF_DAY),
                c.get(Calendar.MINUTE)
            )
            Triple(dOut, tOut, off)
        } catch (_: Exception) {
            null
        }
    }

    private fun expandRepeatDates(ev: JSONObject, todayStr: String, days: Int): List<String> {
        val startDate = ev.optString("date", "")
        val repeat = ev.optString("repeat", "")
        if (startDate.length < 10 || repeat.isEmpty()) return emptyList()
        val excluded = mutableSetOf<String>()
        val exArr = ev.optJSONArray("excludedDates")
        if (exArr != null) {
            for (i in 0 until exArr.length()) {
                val s = exArr.optString(i, "")
                if (s.isNotEmpty()) excluded.add(s)
            }
        }
        val df = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val startCal = Calendar.getInstance()
        val baseCal = Calendar.getInstance()
        try {
            startCal.time = df.parse(startDate) ?: return emptyList()
            baseCal.time = df.parse(todayStr) ?: return emptyList()
        } catch (_: Exception) {
            return emptyList()
        }
        val out = mutableListOf<String>()
        for (i in 0 until days) {
            val c = (baseCal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) }
            val dk = df.format(c.time)
            if (dk < startDate || excluded.contains(dk)) continue
            val matches = when {
                repeat == "daily" -> true
                repeat == "weekly" -> c.get(Calendar.DAY_OF_WEEK) == startCal.get(Calendar.DAY_OF_WEEK)
                repeat == "monthly" -> c.get(Calendar.DAY_OF_MONTH) == startCal.get(Calendar.DAY_OF_MONTH)
                repeat == "yearly" -> c.get(Calendar.MONTH) == startCal.get(Calendar.MONTH) &&
                    c.get(Calendar.DAY_OF_MONTH) == startCal.get(Calendar.DAY_OF_MONTH)
                repeat.startsWith("weekdays:") -> {
                    val dow0 = c.get(Calendar.DAY_OF_WEEK) - 1
                    repeat.substring(9).split(",").mapNotNull { it.trim().toIntOrNull() }.contains(dow0)
                }
                repeat.startsWith("monthly_day:") -> {
                    val targetDay = repeat.substring(12).trim().toIntOrNull() ?: 0
                    val maxDay = c.getActualMaximum(Calendar.DAY_OF_MONTH)
                    targetDay > 0 && c.get(Calendar.DAY_OF_MONTH) == minOf(targetDay, maxDay)
                }
                else -> false
            }
            if (matches) out.add(dk)
        }
        return out
    }

    private fun exchangeRefreshToken(apiKey: String, refreshToken: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("https://securetoken.googleapis.com/v1/token?key=${URLEncoder.encode(apiKey, "UTF-8")}")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            }
            val body = "grant_type=refresh_token&refresh_token=${URLEncoder.encode(refreshToken, "UTF-8")}"
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body) }
            if (conn.responseCode !in 200..299) return null
            val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONObject(text).optString("id_token", "").ifEmpty { null }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun fetchFirestoreSubcollectionPayloads(
        projectId: String,
        uid: String,
        subcol: String,
        idToken: String
    ): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        var pageToken = ""
        var guard = 0
        while (guard < 20) {
            guard++
            var conn: HttpURLConnection? = null
            try {
                val base = "https://firestore.googleapis.com/v1/projects/$projectId/databases/(default)/documents/haru_users/$uid/$subcol?pageSize=300"
                val urlStr = if (pageToken.isNotEmpty()) "$base&pageToken=${URLEncoder.encode(pageToken, "UTF-8")}" else base
                val url = URL(urlStr)
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 10000
                    readTimeout = 10000
                    setRequestProperty("Authorization", "Bearer $idToken")
                }
                if (conn.responseCode !in 200..299) break
                val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                val json = JSONObject(text)
                val docs = json.optJSONArray("documents")
                if (docs != null) {
                    for (i in 0 until docs.length()) {
                        val doc = docs.optJSONObject(i) ?: continue
                        val payload = doc.optJSONObject("fields")
                            ?.optJSONObject("payload")
                            ?.optString("stringValue", "") ?: ""
                        if (payload.isNotEmpty()) {
                            try {
                                out.add(JSONObject(payload))
                            } catch (_: Exception) {
                            }
                        }
                    }
                }
                pageToken = json.optString("nextPageToken", "")
                if (pageToken.isEmpty()) break
            } catch (_: Exception) {
                break
            } finally {
                conn?.disconnect()
            }
        }
        return out
    }

    private fun fetchFirestoreDoc(projectId: String, uid: String, idToken: String): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("https://firestore.googleapis.com/v1/projects/$projectId/databases/(default)/documents/haru_users/$uid")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10000
                readTimeout = 10000
                setRequestProperty("Authorization", "Bearer $idToken")
            }
            if (conn.responseCode !in 200..299) return null
            val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONObject(text)
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    companion object {
        const val PREFS_SYNC = "haru_sync_prefs"
        private const val WORK_NAME = "haru_periodic_bg_sync"

        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<HaruBackgroundSyncWorker>(
                15, TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }
    }
}
