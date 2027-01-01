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
        val todayStr = df.format(Calendar.getInstance().time)

        // 알림(AlarmScheduler) 페이로드: 할 일·일정의 리마인더
        val alarmsArr = JSONArray()
        for (t in tasksList) {
            val done = t.optBoolean("done", false)
            val date = t.optString("date", "")
            val time = t.optString("time", "")
            val title = t.optString("title", "")
            val id = t.optString("id", "")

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
        }

        for (ev in calEvents) {
            val isHoliday = ev.optBoolean("isHoliday", false)
            val isAllDay = ev.optBoolean("isAllDay", false)
            val date = ev.optString("date", "")
            val time = ev.optString("time", "")
            val title = ev.optString("title", "")
            val id = ev.optString("id", "")
            val repeat = ev.optString("repeat", "")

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
        }

        // v514: 위젯 JSON 페이로드는 JS syncNativeWidget() 과 같은 규칙을 쓰는 공용 빌더로 만든다.
        //   ① JS 에는 있는 monthEvents(월간 위젯 일정)·monthTasks(지난 날짜 미완료 할 일)가 워커 payload 에 빠져 있었다.
        //   ② 그 밖에 반복/여러 날 일정·공휴일 합성, GTD 숨김 규칙(someday/waiting), priority 정규화,
        //      category(목록·태그·프로젝트) 계산, weekDays 일 6개 상한 정렬도 JS 와 같은 규칙으로 맞춘다.
        //   meta(googleTaskLists·userTags·projectOrder)와 projects 는 category 계산에만 쓰인다(읽기 전용 GET).
        val meta = if (schemaVersion == 2) fetchFirestoreMetaPayload(projectId, uid, idToken) else null
        val projects = if (schemaVersion == 2) {
            fetchFirestoreSubcollectionPayloads(projectId, uid, "projects", idToken)
        } else {
            emptyList()
        }
        val widgetPayload = HaruWidgetPayloadBuilder.build(
            tasks = tasksList,
            events = calEvents,
            todayStr = todayStr,
            nowMillis = System.currentTimeMillis(),
            meta = meta,
            projects = projects
        )
        val todayCount = widgetPayload.optInt("todayCount", 0)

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

    /** Firestore `haru_users/{uid}/meta/settings` 의 payload(JSON 문자열). 위젯 category 계산에만 쓴다. */
    private fun fetchFirestoreMetaPayload(projectId: String, uid: String, idToken: String): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("https://firestore.googleapis.com/v1/projects/$projectId/databases/(default)/documents/haru_users/$uid/meta/settings")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10000
                readTimeout = 10000
                setRequestProperty("Authorization", "Bearer $idToken")
            }
            if (conn.responseCode !in 200..299) return null
            val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val payload = JSONObject(text)
                .optJSONObject("fields")
                ?.optJSONObject("payload")
                ?.optString("stringValue", "") ?: ""
            if (payload.isEmpty()) null else JSONObject(payload)
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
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
