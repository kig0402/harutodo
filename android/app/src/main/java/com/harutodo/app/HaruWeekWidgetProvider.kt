package com.harutodo.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

class HaruWeekWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        private val ROW_IDS = intArrayOf(
            R.id.week_row_0, R.id.week_row_1, R.id.week_row_2,
            R.id.week_row_3, R.id.week_row_4, R.id.week_row_5, R.id.week_row_6
        )
        private val DAY_IDS = intArrayOf(
            R.id.week_day_0, R.id.week_day_1, R.id.week_day_2,
            R.id.week_day_3, R.id.week_day_4, R.id.week_day_5, R.id.week_day_6
        )
        private val BODY_IDS = intArrayOf(
            R.id.week_body_0, R.id.week_body_1, R.id.week_body_2,
            R.id.week_body_3, R.id.week_body_4, R.id.week_body_5, R.id.week_body_6
        )
        private val WD_LABELS = arrayOf("월", "화", "수", "목", "금", "토", "일")

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                ComponentName(context, HaruWeekWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return
            for (id in ids) {
                updateAppWidget(context, mgr, id)
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_week)

            val raw = context.getSharedPreferences(
                HaruAgendaWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            ).getString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, "") ?: ""

            val dateFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            val nowCal = Calendar.getInstance()
            val todayStr = dateFmt.format(nowCal.time)
            val mondayCal = (nowCal.clone() as Calendar).apply {
                val dow = get(Calendar.DAY_OF_WEEK) // Sun=1, Mon=2..Sat=7
                val offset = if (dow == Calendar.SUNDAY) -6 else (Calendar.MONDAY - dow)
                add(Calendar.DAY_OF_MONTH, offset)
            }
            val sundayCal = (mondayCal.clone() as Calendar).apply {
                add(Calendar.DAY_OF_MONTH, 6)
            }
            var weekRange = "${mondayCal.get(Calendar.MONTH) + 1}/${mondayCal.get(Calendar.DAY_OF_MONTH)} ~ ${sundayCal.get(Calendar.MONTH) + 1}/${sundayCal.get(Calendar.DAY_OF_MONTH)}"

            val itemsByDate = mutableMapOf<String, MutableList<JSONObject>>()
            if (raw.isNotEmpty()) {
                try {
                    val root = JSONObject(raw)
                    val wr = root.optString("weekRange", "")
                    if (wr.isNotEmpty()) weekRange = wr
                    val weekDays = root.optJSONArray("weekDays")
                    if (weekDays != null && weekDays.length() > 0) {
                        for (i in 0 until weekDays.length()) {
                            val dObj = weekDays.optJSONObject(i) ?: continue
                            val dKey = dObj.optString("date", "")
                            val arr = dObj.optJSONArray("items") ?: JSONArray()
                            val list = itemsByDate.getOrPut(dKey) { mutableListOf() }
                            for (j in 0 until arr.length()) {
                                arr.optJSONObject(j)?.let { list.add(it) }
                            }
                        }
                    } else {
                        val flat = root.optJSONArray("items") ?: JSONArray()
                        for (i in 0 until flat.length()) {
                            val it = flat.optJSONObject(i) ?: continue
                            val dKey = it.optString("date", "")
                            if (dKey.isNotEmpty()) {
                                itemsByDate.getOrPut(dKey) { mutableListOf() }.add(it)
                            }
                        }
                    }
                } catch (_: Exception) {
                }
            }

            views.setTextViewText(R.id.widget_week_range, weekRange)

            for (i in 0 until 7) {
                val c = (mondayCal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) }
                val dKey = dateFmt.format(c.time)
                val dayNum = c.get(Calendar.DAY_OF_MONTH)
                val isToday = dKey == todayStr
                val label = "${dayNum} ${WD_LABELS[i]}"

                views.setTextViewText(DAY_IDS[i], label)
                val dayColor = when {
                    isToday -> ContextCompat.getColor(context, R.color.widget_accent)
                    i == 5 -> ContextCompat.getColor(context, R.color.widget_sat)
                    i == 6 -> ContextCompat.getColor(context, R.color.widget_sun)
                    else -> ContextCompat.getColor(context, R.color.widget_title)
                }
                views.setTextColor(DAY_IDS[i], dayColor)
                views.setInt(
                    ROW_IDS[i],
                    "setBackgroundResource",
                    if (isToday) R.drawable.widget_week_today_bg else R.drawable.widget_week_normal_bg
                )

                val dayItems = itemsByDate[dKey].orEmpty()
                if (dayItems.isEmpty()) {
                    views.setTextViewText(BODY_IDS[i], "—")
                    views.setTextColor(BODY_IDS[i], ContextCompat.getColor(context, R.color.widget_dash))
                } else {
                    val lines = mutableListOf<String>()
                    val maxLines = if (i < 5) 3 else 2
                    for (idx in 0 until minOf(maxLines, dayItems.size)) {
                        val item = dayItems[idx]
                        val kind = item.optString("kind", "task")
                        val time = item.optString("time", "")
                        val title = item.optString("title", "")
                        val prefix = if (kind == "event") "• " else "☐ "
                        val timePart = if (time.isNotEmpty() && time != "종일") "$time " else ""
                        lines.add("$prefix$timePart$title")
                    }
                    if (dayItems.size > maxLines) {
                        lines[maxLines - 1] = "${lines[maxLines - 1]} (+${dayItems.size - maxLines})"
                    }
                    views.setTextViewText(BODY_IDS[i], lines.joinToString("\n"))
                    views.setTextColor(BODY_IDS[i], ContextCompat.getColor(context, R.color.widget_body))
                }
            }

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPi = PendingIntent.getActivity(
                context,
                20,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_week_root, openPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
