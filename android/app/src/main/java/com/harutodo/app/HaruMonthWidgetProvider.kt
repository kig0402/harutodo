package com.harutodo.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat

class HaruMonthWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_MONTH_NAV, ACTION_MONTH_TODAY, ACTION_MONTH_SELECT_DAY -> handleCommand(context, intent)
        }
    }

    private fun handleCommand(context: Context, intent: Intent) {
        val appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        )
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val prefs = context.getSharedPreferences(HaruAgendaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
        val todayKey = HaruForecastWidgetLogic.todayKey()
        val state = HaruMonthWidgetLogic.resolveState(
            todayKey,
            prefs.getString(monthPrefKey(appWidgetId), null),
            prefs.getString(selectionPrefKey(appWidgetId), null)
        )
        val next = HaruMonthWidgetLogic.applyCommand(
            todayKey,
            state,
            intent.action,
            ACTION_MONTH_NAV,
            ACTION_MONTH_TODAY,
            intent.getIntExtra(EXTRA_DELTA, 0),
            intent.getStringExtra(EXTRA_DATE)
        )
        prefs.edit()
            .putString(monthPrefKey(appWidgetId), next.ym)
            .putString(selectionPrefKey(appWidgetId), next.selectedDate)
            .apply()
        val mgr = AppWidgetManager.getInstance(context)
        mgr.notifyAppWidgetViewDataChanged(intArrayOf(appWidgetId), R.id.mo_list)
        updateAppWidget(context, mgr, appWidgetId)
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
            editor.remove(monthPrefKey(id))
            editor.remove(selectionPrefKey(id))
        }
        editor.apply()
    }

    companion object {
        const val ACTION_MONTH_NAV = "com.harutodo.app.ACTION_MONTH_NAV"
        const val ACTION_MONTH_TODAY = "com.harutodo.app.ACTION_MONTH_TODAY"
        const val ACTION_MONTH_SELECT_DAY = "com.harutodo.app.ACTION_MONTH_SELECT_DAY"
        const val EXTRA_DELTA = "month_delta"
        const val EXTRA_DATE = "month_date"
        private const val MONTH_PREF_PREFIX = "month_ym_"
        private const val SELECTION_PREF_PREFIX = "month_sel_"

        private val CELL_IDS = intArrayOf(
            R.id.mo_cell_0, R.id.mo_cell_1, R.id.mo_cell_2, R.id.mo_cell_3, R.id.mo_cell_4, R.id.mo_cell_5, R.id.mo_cell_6,
            R.id.mo_cell_7, R.id.mo_cell_8, R.id.mo_cell_9, R.id.mo_cell_10, R.id.mo_cell_11, R.id.mo_cell_12, R.id.mo_cell_13,
            R.id.mo_cell_14, R.id.mo_cell_15, R.id.mo_cell_16, R.id.mo_cell_17, R.id.mo_cell_18, R.id.mo_cell_19, R.id.mo_cell_20,
            R.id.mo_cell_21, R.id.mo_cell_22, R.id.mo_cell_23, R.id.mo_cell_24, R.id.mo_cell_25, R.id.mo_cell_26, R.id.mo_cell_27,
            R.id.mo_cell_28, R.id.mo_cell_29, R.id.mo_cell_30, R.id.mo_cell_31, R.id.mo_cell_32, R.id.mo_cell_33, R.id.mo_cell_34,
            R.id.mo_cell_35, R.id.mo_cell_36, R.id.mo_cell_37, R.id.mo_cell_38, R.id.mo_cell_39, R.id.mo_cell_40, R.id.mo_cell_41
        )

        private val DAY_IDS = intArrayOf(
            R.id.mo_day_0, R.id.mo_day_1, R.id.mo_day_2, R.id.mo_day_3, R.id.mo_day_4, R.id.mo_day_5, R.id.mo_day_6,
            R.id.mo_day_7, R.id.mo_day_8, R.id.mo_day_9, R.id.mo_day_10, R.id.mo_day_11, R.id.mo_day_12, R.id.mo_day_13,
            R.id.mo_day_14, R.id.mo_day_15, R.id.mo_day_16, R.id.mo_day_17, R.id.mo_day_18, R.id.mo_day_19, R.id.mo_day_20,
            R.id.mo_day_21, R.id.mo_day_22, R.id.mo_day_23, R.id.mo_day_24, R.id.mo_day_25, R.id.mo_day_26, R.id.mo_day_27,
            R.id.mo_day_28, R.id.mo_day_29, R.id.mo_day_30, R.id.mo_day_31, R.id.mo_day_32, R.id.mo_day_33, R.id.mo_day_34,
            R.id.mo_day_35, R.id.mo_day_36, R.id.mo_day_37, R.id.mo_day_38, R.id.mo_day_39, R.id.mo_day_40, R.id.mo_day_41
        )

        private val TASK_DOT_IDS = intArrayOf(
            R.id.mo_task_dot_0, R.id.mo_task_dot_1, R.id.mo_task_dot_2, R.id.mo_task_dot_3, R.id.mo_task_dot_4, R.id.mo_task_dot_5, R.id.mo_task_dot_6,
            R.id.mo_task_dot_7, R.id.mo_task_dot_8, R.id.mo_task_dot_9, R.id.mo_task_dot_10, R.id.mo_task_dot_11, R.id.mo_task_dot_12, R.id.mo_task_dot_13,
            R.id.mo_task_dot_14, R.id.mo_task_dot_15, R.id.mo_task_dot_16, R.id.mo_task_dot_17, R.id.mo_task_dot_18, R.id.mo_task_dot_19, R.id.mo_task_dot_20,
            R.id.mo_task_dot_21, R.id.mo_task_dot_22, R.id.mo_task_dot_23, R.id.mo_task_dot_24, R.id.mo_task_dot_25, R.id.mo_task_dot_26, R.id.mo_task_dot_27,
            R.id.mo_task_dot_28, R.id.mo_task_dot_29, R.id.mo_task_dot_30, R.id.mo_task_dot_31, R.id.mo_task_dot_32, R.id.mo_task_dot_33, R.id.mo_task_dot_34,
            R.id.mo_task_dot_35, R.id.mo_task_dot_36, R.id.mo_task_dot_37, R.id.mo_task_dot_38, R.id.mo_task_dot_39, R.id.mo_task_dot_40, R.id.mo_task_dot_41
        )

        private val EVT_DOT_IDS = intArrayOf(
            R.id.mo_evt_dot_0, R.id.mo_evt_dot_1, R.id.mo_evt_dot_2, R.id.mo_evt_dot_3, R.id.mo_evt_dot_4, R.id.mo_evt_dot_5, R.id.mo_evt_dot_6,
            R.id.mo_evt_dot_7, R.id.mo_evt_dot_8, R.id.mo_evt_dot_9, R.id.mo_evt_dot_10, R.id.mo_evt_dot_11, R.id.mo_evt_dot_12, R.id.mo_evt_dot_13,
            R.id.mo_evt_dot_14, R.id.mo_evt_dot_15, R.id.mo_evt_dot_16, R.id.mo_evt_dot_17, R.id.mo_evt_dot_18, R.id.mo_evt_dot_19, R.id.mo_evt_dot_20,
            R.id.mo_evt_dot_21, R.id.mo_evt_dot_22, R.id.mo_evt_dot_23, R.id.mo_evt_dot_24, R.id.mo_evt_dot_25, R.id.mo_evt_dot_26, R.id.mo_evt_dot_27,
            R.id.mo_evt_dot_28, R.id.mo_evt_dot_29, R.id.mo_evt_dot_30, R.id.mo_evt_dot_31, R.id.mo_evt_dot_32, R.id.mo_evt_dot_33, R.id.mo_evt_dot_34,
            R.id.mo_evt_dot_35, R.id.mo_evt_dot_36, R.id.mo_evt_dot_37, R.id.mo_evt_dot_38, R.id.mo_evt_dot_39, R.id.mo_evt_dot_40, R.id.mo_evt_dot_41
        )

        fun monthPrefKey(appWidgetId: Int): String = "$MONTH_PREF_PREFIX$appWidgetId"

        fun selectionPrefKey(appWidgetId: Int): String = "$SELECTION_PREF_PREFIX$appWidgetId"

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                ComponentName(context, HaruMonthWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.mo_list)
            for (id in ids) {
                updateAppWidget(context, mgr, id)
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_month)
            val prefs = context.getSharedPreferences(HaruAgendaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, "") ?: ""

            val todayKey = HaruForecastWidgetLogic.todayKey()
            val tasks = HaruMonthWidgetLogic.parseMonthTasks(raw, todayKey)
            val events = HaruMonthWidgetLogic.parseMonthEvents(raw)
            val state = HaruMonthWidgetLogic.resolveState(
                todayKey,
                prefs.getString(monthPrefKey(appWidgetId), null),
                prefs.getString(selectionPrefKey(appWidgetId), null)
            )
            if (state.changed) {
                prefs.edit()
                    .putString(monthPrefKey(appWidgetId), state.ym)
                    .putString(selectionPrefKey(appWidgetId), state.selectedDate)
                    .apply()
            }
            val cells = HaruMonthWidgetLogic.buildGrid(
                state.ym, todayKey, state.selectedDate, tasks, events
            )

            val accent = ContextCompat.getColor(context, R.color.widget_accent)
            val muted = ContextCompat.getColor(context, R.color.widget_muted)
            val title = ContextCompat.getColor(context, R.color.widget_title)
            val text = ContextCompat.getColor(context, R.color.widget_text)
            val dash = ContextCompat.getColor(context, R.color.widget_dash)
            val sat = ContextCompat.getColor(context, R.color.widget_sat)
            val sun = ContextCompat.getColor(context, R.color.widget_sun)

            views.setTextViewText(R.id.mo_title, HaruMonthWidgetLogic.monthTitle(state.ym))
            val selCount = HaruMonthWidgetLogic.countForDate(state.selectedDate, tasks, events)
            views.setTextViewText(
                R.id.mo_sel_title,
                HaruMonthWidgetLogic.selectionTitle(state.selectedDate, selCount)
            )
            views.setTextColor(R.id.mo_title, title)
            views.setTextColor(R.id.mo_sel_title, title)

            for (i in 0 until HaruMonthWidgetLogic.CELL_COUNT) {
                val cell = cells[i]
                views.setTextViewText(DAY_IDS[i], cell.dayOfMonth.toString())
                val dayColor = when (HaruMonthWidgetLogic.cellTextKind(cell)) {
                    "accent" -> accent
                    "otherMonth" -> dash
                    "sunday" -> sun
                    "saturday" -> sat
                    else -> text
                }
                views.setTextColor(DAY_IDS[i], dayColor)
                views.setInt(
                    CELL_IDS[i],
                    "setBackgroundResource",
                    when (HaruMonthWidgetLogic.cellHighlight(cell)) {
                        2 -> R.drawable.forecast_cell_active_bg
                        1 -> R.drawable.month_today_bg
                        else -> R.drawable.forecast_cell_normal_bg
                    }
                )
                views.setViewVisibility(
                    TASK_DOT_IDS[i],
                    if (cell.taskCount > 0) View.VISIBLE else View.INVISIBLE
                )
                views.setViewVisibility(
                    EVT_DOT_IDS[i],
                    if (cell.eventCount > 0) View.VISIBLE else View.INVISIBLE
                )
                val tapIntent = Intent(context, HaruMonthWidgetProvider::class.java).apply {
                    action = ACTION_MONTH_SELECT_DAY
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                    putExtra(EXTRA_DATE, cell.dateKey)
                    data = Uri.parse("harutodo://widget/month/$appWidgetId/select/$i/${cell.dateKey}")
                }
                val tapPi = PendingIntent.getBroadcast(
                    context,
                    60000 + (appWidgetId % 20000) * 50 + i,
                    tapIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(CELL_IDS[i], tapPi)
            }

            val navBase = 80000 + (appWidgetId % 20000) * 5
            val prevIntent = Intent(context, HaruMonthWidgetProvider::class.java).apply {
                action = ACTION_MONTH_NAV
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                putExtra(EXTRA_DELTA, -1)
                data = Uri.parse("harutodo://widget/month/$appWidgetId/nav/-1")
            }
            views.setOnClickPendingIntent(
                R.id.mo_prev,
                PendingIntent.getBroadcast(
                    context, navBase, prevIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            val nextIntent = Intent(context, HaruMonthWidgetProvider::class.java).apply {
                action = ACTION_MONTH_NAV
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                putExtra(EXTRA_DELTA, 1)
                data = Uri.parse("harutodo://widget/month/$appWidgetId/nav/1")
            }
            views.setOnClickPendingIntent(
                R.id.mo_next,
                PendingIntent.getBroadcast(
                    context, navBase + 1, nextIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            // 상단 년월 제목: 터치하면 이번 달(오늘 날짜)로 복귀.
            val todayIntent = Intent(context, HaruMonthWidgetProvider::class.java).apply {
                action = ACTION_MONTH_TODAY
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse("harutodo://widget/month/$appWidgetId/today")
            }
            views.setOnClickPendingIntent(
                R.id.mo_title,
                PendingIntent.getBroadcast(
                    context, navBase + 2, todayIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            views.setContentDescription(
                R.id.mo_title,
                if (state.ym == HaruMonthWidgetLogic.ymOf(todayKey)) "${HaruMonthWidgetLogic.monthTitle(state.ym)} 오늘"
                else "${HaruMonthWidgetLogic.monthTitle(state.ym)}, 오늘로 돌아가기"
            )

            // + 버튼: 선택된 날짜를 빠른 추가 창 기본값으로 넘긴다.
            views.setOnClickPendingIntent(
                R.id.mo_add_btn,
                HaruWidgetQuickAdd.pendingIntent(context, "month", appWidgetId, state.selectedDate)
            )
            views.setTextColor(R.id.mo_prev, muted)
            views.setTextColor(R.id.mo_next, muted)
            views.setTextColor(R.id.mo_add_btn, accent)

            val serviceIntent = Intent(context, HaruMonthWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.mo_list, serviceIntent)
            views.setEmptyView(R.id.mo_list, R.id.mo_empty)

            val itemBroadcast = Intent(context, HaruAgendaWidgetProvider::class.java).apply {
                action = HaruAgendaWidgetProvider.ACTION_WIDGET_ITEM_CLICK
                data = Uri.parse("harutodo://widget/month/$appWidgetId/item")
            }
            val itemPi = PendingIntent.getBroadcast(
                context,
                90000 + (appWidgetId % 20000),
                itemBroadcast,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            views.setPendingIntentTemplate(R.id.mo_list, itemPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
