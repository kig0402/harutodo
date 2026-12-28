package com.harutodo.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import org.json.JSONObject

class HaruForecastWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_SELECT_SLOT) {
            val appWidgetId = intent.getIntExtra(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID
            )
            if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
            val slot = intent.getIntExtra(EXTRA_SLOT, HaruForecastWidgetLogic.SLOT_TODAY)
            val todayKey = HaruForecastWidgetLogic.todayKey()
            val selectionKey = HaruForecastWidgetLogic.slotDateKey(todayKey, slot)
            context.getSharedPreferences(HaruAgendaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(selectionPrefKey(appWidgetId), selectionKey)
                .apply()
            val mgr = AppWidgetManager.getInstance(context)
            mgr.notifyAppWidgetViewDataChanged(intArrayOf(appWidgetId), R.id.fc_list)
            updateAppWidget(context, mgr, appWidgetId)
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        val prefs = context.getSharedPreferences(HaruAgendaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit()
        for (id in appWidgetIds) {
            editor.remove(selectionPrefKey(id))
        }
        editor.apply()
    }

    companion object {
        const val ACTION_SELECT_SLOT = "com.harutodo.app.ACTION_FORECAST_SELECT_SLOT"
        const val EXTRA_SLOT = "forecast_slot"
        private const val SELECTION_PREF_PREFIX = "forecast_sel_"

        private val CELL_IDS = intArrayOf(
            R.id.fc_cell_0, R.id.fc_cell_1, R.id.fc_cell_2,
            R.id.fc_cell_3, R.id.fc_cell_4, R.id.fc_cell_5, R.id.fc_cell_6
        )
        private val LBL_IDS = intArrayOf(
            R.id.fc_lbl_0, R.id.fc_lbl_1, R.id.fc_lbl_2,
            R.id.fc_lbl_3, R.id.fc_lbl_4, R.id.fc_lbl_5, R.id.fc_lbl_6
        )
        private val CNT_IDS = intArrayOf(
            R.id.fc_cnt_0, R.id.fc_cnt_1, R.id.fc_cnt_2,
            R.id.fc_cnt_3, R.id.fc_cnt_4, R.id.fc_cnt_5, R.id.fc_cnt_6
        )

        fun selectionPrefKey(appWidgetId: Int): String = "$SELECTION_PREF_PREFIX$appWidgetId"

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                ComponentName(context, HaruForecastWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.fc_list)
            for (id in ids) {
                updateAppWidget(context, mgr, id)
            }
        }

        /** 위젯 JSON(agenda_json)에서 예정 탭용 미완료 할 일 목록을 읽는다. */
        fun parseForecastTasks(raw: String?, todayKey: String): List<ForecastTask> {
            if (raw.isNullOrEmpty()) return emptyList()
            return try {
                val root = JSONObject(raw)
                val dedicated = root.optJSONArray("forecastTasks")
                val arr = dedicated ?: root.optJSONArray("items")
                val out = mutableListOf<ForecastTask>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        // 예전 payload(forecastTasks 없음)에서는 items의 task만 골라 쓴다.
                        if (dedicated == null && o.optString("kind", "task") != "task") continue
                        val date = o.optString("date", "")
                        if (date.isEmpty() || date < todayKey) continue
                        out.add(
                            ForecastTask(
                                id = o.optString("id", ""),
                                date = date,
                                time = o.optString("time", ""),
                                title = o.optString("title", ""),
                                starred = o.optBoolean("starred", false),
                                priority = o.optString("priority", ""),
                                category = if (o.optString("category", "") == "work") "work" else "personal"
                            )
                        )
                    }
                }
                out
            } catch (_: Exception) {
                emptyList()
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_forecast)
            val prefs = context.getSharedPreferences(HaruAgendaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, "") ?: ""

            val todayKey = HaruForecastWidgetLogic.todayKey()
            val tasks = parseForecastTasks(raw, todayKey)
            // 일정은 '하루 월간 캘린더'와 같은 monthEvents 파싱 로직을 공용으로 쓴다.
            val events = HaruMonthWidgetLogic.parseMonthEvents(raw)
            val stored = prefs.getString(selectionPrefKey(appWidgetId), null)
            val selection = HaruForecastWidgetLogic.resolveSelection(todayKey, stored)
            if (selection.changed) {
                prefs.edit().putString(selectionPrefKey(appWidgetId), selection.selectionKey).apply()
            }
            val slots = HaruForecastWidgetLogic.buildSlots(todayKey, tasks, selection.slot, events)

            val accent = ContextCompat.getColor(context, R.color.widget_accent)
            val muted = ContextCompat.getColor(context, R.color.widget_muted)
            val title = ContextCompat.getColor(context, R.color.widget_title)
            val dash = ContextCompat.getColor(context, R.color.widget_dash)
            val sat = ContextCompat.getColor(context, R.color.widget_sat)
            val sun = ContextCompat.getColor(context, R.color.widget_sun)

            for (i in 0 until HaruForecastWidgetLogic.SLOT_COUNT) {
                val info = slots[i]
                views.setTextViewText(LBL_IDS[i], info.label)
                views.setTextViewText(CNT_IDS[i], info.count.toString())

                val labelColor = when {
                    info.active -> accent
                    info.weekday == 7 -> sat
                    info.weekday == 1 -> sun
                    else -> muted
                }
                views.setTextColor(LBL_IDS[i], labelColor)

                val countColor = when {
                    info.active -> accent
                    info.count > 0 -> title
                    else -> dash
                }
                views.setTextColor(CNT_IDS[i], countColor)

                views.setInt(
                    CELL_IDS[i],
                    "setBackgroundResource",
                    if (info.active) R.drawable.forecast_cell_active_bg else R.drawable.forecast_cell_normal_bg
                )

                val tapIntent = Intent(context, HaruForecastWidgetProvider::class.java).apply {
                    action = ACTION_SELECT_SLOT
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                    putExtra(EXTRA_SLOT, i)
                }
                val tapPi = PendingIntent.getBroadcast(
                    context,
                    100 + appWidgetId * 10 + i,
                    tapIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(CELL_IDS[i], tapPi)
            }

            val activeSlot = slots[selection.slot]
            views.setTextViewText(
                R.id.fc_detail_title,
                HaruForecastWidgetLogic.detailTitle(todayKey, selection.slot)
            )
            views.setTextViewText(R.id.fc_detail_count, "${activeSlot.count}개")
            views.setTextColor(R.id.fc_detail_count, accent)

            val serviceIntent = Intent(context, HaruForecastWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.fc_list, serviceIntent)
            views.setEmptyView(R.id.fc_list, R.id.fc_empty)

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPi = PendingIntent.getActivity(
                context,
                210,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.fc_detail_head, openPi)
            views.setOnClickPendingIntent(R.id.fc_empty, openPi)

            // + 버튼: 지금 선택된 날짜(이후 칸은 D+6)를 빠른 추가 창 기본 날짜로 넘긴다.
            // 슬롯이 바뀌면 updateAppWidget에서 data URI·extras가 최신 날짜로 다시 만들어진다.
            val quickAddDate = HaruForecastWidgetLogic.quickAddDate(todayKey, selection.slot)
            views.setOnClickPendingIntent(
                R.id.fc_add_btn,
                HaruWidgetQuickAdd.pendingIntent(context, "forecast", appWidgetId, quickAddDate)
            )

            val itemBroadcast = Intent(context, HaruAgendaWidgetProvider::class.java).apply {
                action = HaruAgendaWidgetProvider.ACTION_WIDGET_ITEM_CLICK
            }
            val itemPi = PendingIntent.getBroadcast(
                context,
                3,
                itemBroadcast,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            views.setPendingIntentTemplate(R.id.fc_list, itemPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
