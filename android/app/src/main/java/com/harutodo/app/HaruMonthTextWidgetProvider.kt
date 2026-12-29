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

/**
 * '하루 월간 캘린더 (미니텍스트)' 홈 위젯.
 *
 * 기존 '하루 월간 캘린더'(HaruMonthWidgetProvider, 점 표시) 위젯은 그대로 두고,
 * 날짜 칸에 일정(주황)·할 일(파랑) 제목을 미니 텍스트 칩으로 보여 주는 별도 위젯.
 * - 레이아웃: R.layout.widget_month_text
 * - 상태 저장 키: month_text_ym_<id>, month_text_sel_<id> (기존 month_ym_<id> 키와 독립)
 * - 계산 로직/목록 UI 는 HaruMonthWidgetLogic · HaruMonthTextWidgetService · widget_month_item 공용.
 */
class HaruMonthTextWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_MONTH_TEXT_NAV, ACTION_MONTH_TEXT_TODAY, ACTION_MONTH_TEXT_SELECT_DAY ->
                handleCommand(context, intent)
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
            ACTION_MONTH_TEXT_NAV,
            ACTION_MONTH_TEXT_TODAY,
            intent.getIntExtra(EXTRA_DELTA, 0),
            intent.getStringExtra(EXTRA_DATE)
        )
        prefs.edit()
            .putString(monthPrefKey(appWidgetId), next.ym)
            .putString(selectionPrefKey(appWidgetId), next.selectedDate)
            .apply()
        val mgr = AppWidgetManager.getInstance(context)
        mgr.notifyAppWidgetViewDataChanged(intArrayOf(appWidgetId), R.id.mt_list)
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
        const val ACTION_MONTH_TEXT_NAV = "com.harutodo.app.ACTION_MONTH_TEXT_NAV"
        const val ACTION_MONTH_TEXT_TODAY = "com.harutodo.app.ACTION_MONTH_TEXT_TODAY"
        const val ACTION_MONTH_TEXT_SELECT_DAY = "com.harutodo.app.ACTION_MONTH_TEXT_SELECT_DAY"
        const val EXTRA_DELTA = "month_delta"
        const val EXTRA_DATE = "month_date"
        private const val MONTH_PREF_PREFIX = "month_text_ym_"
        private const val SELECTION_PREF_PREFIX = "month_text_sel_"
        private const val QUICK_ADD_KIND = "monthtext"

        private val CELL_IDS = intArrayOf(
            R.id.mt_cell_0, R.id.mt_cell_1, R.id.mt_cell_2, R.id.mt_cell_3, R.id.mt_cell_4, R.id.mt_cell_5, R.id.mt_cell_6,
            R.id.mt_cell_7, R.id.mt_cell_8, R.id.mt_cell_9, R.id.mt_cell_10, R.id.mt_cell_11, R.id.mt_cell_12, R.id.mt_cell_13,
            R.id.mt_cell_14, R.id.mt_cell_15, R.id.mt_cell_16, R.id.mt_cell_17, R.id.mt_cell_18, R.id.mt_cell_19, R.id.mt_cell_20,
            R.id.mt_cell_21, R.id.mt_cell_22, R.id.mt_cell_23, R.id.mt_cell_24, R.id.mt_cell_25, R.id.mt_cell_26, R.id.mt_cell_27,
            R.id.mt_cell_28, R.id.mt_cell_29, R.id.mt_cell_30, R.id.mt_cell_31, R.id.mt_cell_32, R.id.mt_cell_33, R.id.mt_cell_34,
            R.id.mt_cell_35, R.id.mt_cell_36, R.id.mt_cell_37, R.id.mt_cell_38, R.id.mt_cell_39, R.id.mt_cell_40, R.id.mt_cell_41
        )

        private val DAY_IDS = intArrayOf(
            R.id.mt_day_0, R.id.mt_day_1, R.id.mt_day_2, R.id.mt_day_3, R.id.mt_day_4, R.id.mt_day_5, R.id.mt_day_6,
            R.id.mt_day_7, R.id.mt_day_8, R.id.mt_day_9, R.id.mt_day_10, R.id.mt_day_11, R.id.mt_day_12, R.id.mt_day_13,
            R.id.mt_day_14, R.id.mt_day_15, R.id.mt_day_16, R.id.mt_day_17, R.id.mt_day_18, R.id.mt_day_19, R.id.mt_day_20,
            R.id.mt_day_21, R.id.mt_day_22, R.id.mt_day_23, R.id.mt_day_24, R.id.mt_day_25, R.id.mt_day_26, R.id.mt_day_27,
            R.id.mt_day_28, R.id.mt_day_29, R.id.mt_day_30, R.id.mt_day_31, R.id.mt_day_32, R.id.mt_day_33, R.id.mt_day_34,
            R.id.mt_day_35, R.id.mt_day_36, R.id.mt_day_37, R.id.mt_day_38, R.id.mt_day_39, R.id.mt_day_40, R.id.mt_day_41
        )

        private val CHIP1_IDS = intArrayOf(
            R.id.mo_chip1_0, R.id.mo_chip1_1, R.id.mo_chip1_2, R.id.mo_chip1_3, R.id.mo_chip1_4, R.id.mo_chip1_5, R.id.mo_chip1_6,
            R.id.mo_chip1_7, R.id.mo_chip1_8, R.id.mo_chip1_9, R.id.mo_chip1_10, R.id.mo_chip1_11, R.id.mo_chip1_12, R.id.mo_chip1_13,
            R.id.mo_chip1_14, R.id.mo_chip1_15, R.id.mo_chip1_16, R.id.mo_chip1_17, R.id.mo_chip1_18, R.id.mo_chip1_19, R.id.mo_chip1_20,
            R.id.mo_chip1_21, R.id.mo_chip1_22, R.id.mo_chip1_23, R.id.mo_chip1_24, R.id.mo_chip1_25, R.id.mo_chip1_26, R.id.mo_chip1_27,
            R.id.mo_chip1_28, R.id.mo_chip1_29, R.id.mo_chip1_30, R.id.mo_chip1_31, R.id.mo_chip1_32, R.id.mo_chip1_33, R.id.mo_chip1_34,
            R.id.mo_chip1_35, R.id.mo_chip1_36, R.id.mo_chip1_37, R.id.mo_chip1_38, R.id.mo_chip1_39, R.id.mo_chip1_40, R.id.mo_chip1_41
        )

        private val CHIP2_IDS = intArrayOf(
            R.id.mo_chip2_0, R.id.mo_chip2_1, R.id.mo_chip2_2, R.id.mo_chip2_3, R.id.mo_chip2_4, R.id.mo_chip2_5, R.id.mo_chip2_6,
            R.id.mo_chip2_7, R.id.mo_chip2_8, R.id.mo_chip2_9, R.id.mo_chip2_10, R.id.mo_chip2_11, R.id.mo_chip2_12, R.id.mo_chip2_13,
            R.id.mo_chip2_14, R.id.mo_chip2_15, R.id.mo_chip2_16, R.id.mo_chip2_17, R.id.mo_chip2_18, R.id.mo_chip2_19, R.id.mo_chip2_20,
            R.id.mo_chip2_21, R.id.mo_chip2_22, R.id.mo_chip2_23, R.id.mo_chip2_24, R.id.mo_chip2_25, R.id.mo_chip2_26, R.id.mo_chip2_27,
            R.id.mo_chip2_28, R.id.mo_chip2_29, R.id.mo_chip2_30, R.id.mo_chip2_31, R.id.mo_chip2_32, R.id.mo_chip2_33, R.id.mo_chip2_34,
            R.id.mo_chip2_35, R.id.mo_chip2_36, R.id.mo_chip2_37, R.id.mo_chip2_38, R.id.mo_chip2_39, R.id.mo_chip2_40, R.id.mo_chip2_41
        )

        private val MORE_IDS = intArrayOf(
            R.id.mo_more_0, R.id.mo_more_1, R.id.mo_more_2, R.id.mo_more_3, R.id.mo_more_4, R.id.mo_more_5, R.id.mo_more_6,
            R.id.mo_more_7, R.id.mo_more_8, R.id.mo_more_9, R.id.mo_more_10, R.id.mo_more_11, R.id.mo_more_12, R.id.mo_more_13,
            R.id.mo_more_14, R.id.mo_more_15, R.id.mo_more_16, R.id.mo_more_17, R.id.mo_more_18, R.id.mo_more_19, R.id.mo_more_20,
            R.id.mo_more_21, R.id.mo_more_22, R.id.mo_more_23, R.id.mo_more_24, R.id.mo_more_25, R.id.mo_more_26, R.id.mo_more_27,
            R.id.mo_more_28, R.id.mo_more_29, R.id.mo_more_30, R.id.mo_more_31, R.id.mo_more_32, R.id.mo_more_33, R.id.mo_more_34,
            R.id.mo_more_35, R.id.mo_more_36, R.id.mo_more_37, R.id.mo_more_38, R.id.mo_more_39, R.id.mo_more_40, R.id.mo_more_41
        )

        fun monthPrefKey(appWidgetId: Int): String = "$MONTH_PREF_PREFIX$appWidgetId"

        fun selectionPrefKey(appWidgetId: Int): String = "$SELECTION_PREF_PREFIX$appWidgetId"

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                ComponentName(context, HaruMonthTextWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.mt_list)
            for (id in ids) {
                updateAppWidget(context, mgr, id)
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_month_text)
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
            val chipTaskText = ContextCompat.getColor(context, R.color.month_chip_task_text)
            val chipTaskMuted = ContextCompat.getColor(context, R.color.month_chip_task_muted_text)
            val chipEventText = ContextCompat.getColor(context, R.color.month_chip_event_text)
            val chipEventMuted = ContextCompat.getColor(context, R.color.month_chip_event_muted_text)

            views.setTextViewText(R.id.mt_title, HaruMonthWidgetLogic.monthTitle(state.ym))
            val selCount = HaruMonthWidgetLogic.countForDate(state.selectedDate, tasks, events)
            views.setTextViewText(
                R.id.mt_sel_title,
                HaruMonthWidgetLogic.selectionTitle(state.selectedDate, selCount)
            )
            views.setTextColor(R.id.mt_title, title)
            views.setTextColor(R.id.mt_sel_title, title)

            for (i in 0 until HaruMonthWidgetLogic.CELL_COUNT) {
                val cell = cells[i]
                val mutedCell = !cell.inMonth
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

                // 날짜 칸 미니 텍스트 칩: 일정(주황) → 할 일(파랑) 최대 2개 + '+N'
                val chipRow = HaruMonthWidgetLogic.chipsForDate(cell.dateKey, tasks, events)
                paintChip(views, CHIP1_IDS[i], chipRow.chips.getOrNull(0), mutedCell,
                    chipTaskText, chipTaskMuted, chipEventText, chipEventMuted)
                paintChip(views, CHIP2_IDS[i], chipRow.chips.getOrNull(1), mutedCell,
                    chipTaskText, chipTaskMuted, chipEventText, chipEventMuted)
                if (chipRow.moreCount > 0) {
                    views.setViewVisibility(MORE_IDS[i], View.VISIBLE)
                    views.setTextViewText(MORE_IDS[i], HaruMonthWidgetLogic.moreLabel(chipRow.moreCount))
                    views.setTextColor(MORE_IDS[i], if (mutedCell) dash else muted)
                } else {
                    views.setViewVisibility(MORE_IDS[i], View.GONE)
                }

                val tapIntent = Intent(context, HaruMonthTextWidgetProvider::class.java).apply {
                    action = ACTION_MONTH_TEXT_SELECT_DAY
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                    putExtra(EXTRA_DATE, cell.dateKey)
                    data = Uri.parse("harutodo://widget/monthtext/$appWidgetId/select/$i/${cell.dateKey}")
                }
                val tapPi = PendingIntent.getBroadcast(
                    context,
                    140000 + (appWidgetId % 20000) * 50 + i,
                    tapIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(CELL_IDS[i], tapPi)
            }

            val navBase = 130000 + (appWidgetId % 20000) * 5
            val prevIntent = Intent(context, HaruMonthTextWidgetProvider::class.java).apply {
                action = ACTION_MONTH_TEXT_NAV
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                putExtra(EXTRA_DELTA, -1)
                data = Uri.parse("harutodo://widget/monthtext/$appWidgetId/nav/-1")
            }
            views.setOnClickPendingIntent(
                R.id.mt_prev,
                PendingIntent.getBroadcast(
                    context, navBase, prevIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            val nextIntent = Intent(context, HaruMonthTextWidgetProvider::class.java).apply {
                action = ACTION_MONTH_TEXT_NAV
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                putExtra(EXTRA_DELTA, 1)
                data = Uri.parse("harutodo://widget/monthtext/$appWidgetId/nav/1")
            }
            views.setOnClickPendingIntent(
                R.id.mt_next,
                PendingIntent.getBroadcast(
                    context, navBase + 1, nextIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            // 상단 년월 제목: 터치하면 이번 달(오늘 날짜)로 복귀.
            val todayIntent = Intent(context, HaruMonthTextWidgetProvider::class.java).apply {
                action = ACTION_MONTH_TEXT_TODAY
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse("harutodo://widget/monthtext/$appWidgetId/today")
            }
            views.setOnClickPendingIntent(
                R.id.mt_title,
                PendingIntent.getBroadcast(
                    context, navBase + 2, todayIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            views.setContentDescription(
                R.id.mt_title,
                if (state.ym == HaruMonthWidgetLogic.ymOf(todayKey)) "${HaruMonthWidgetLogic.monthTitle(state.ym)} 오늘"
                else "${HaruMonthWidgetLogic.monthTitle(state.ym)}, 오늘로 돌아가기"
            )

            // + 버튼: 선택된 날짜를 빠른 추가 창 기본값으로 넘긴다. (기존 월간 위젯과 독립된 PendingIntent)
            views.setOnClickPendingIntent(
                R.id.mt_add_btn,
                HaruWidgetQuickAdd.pendingIntent(context, QUICK_ADD_KIND, appWidgetId, state.selectedDate)
            )
            views.setTextColor(R.id.mt_prev, muted)
            views.setTextColor(R.id.mt_next, muted)
            views.setTextColor(R.id.mt_add_btn, accent)

            val serviceIntent = Intent(context, HaruMonthTextWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.mt_list, serviceIntent)
            views.setEmptyView(R.id.mt_list, R.id.mt_empty)

            val itemBroadcast = Intent(context, HaruAgendaWidgetProvider::class.java).apply {
                action = HaruAgendaWidgetProvider.ACTION_WIDGET_ITEM_CLICK
                data = Uri.parse("harutodo://widget/monthtext/$appWidgetId/item")
            }
            val itemPi = PendingIntent.getBroadcast(
                context,
                190000 + (appWidgetId % 20000),
                itemBroadcast,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            views.setPendingIntentTemplate(R.id.mt_list, itemPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun paintChip(
            views: RemoteViews,
            viewId: Int,
            chip: MonthChip?,
            mutedCell: Boolean,
            taskTextColor: Int,
            taskMutedColor: Int,
            eventTextColor: Int,
            eventMutedColor: Int
        ) {
            if (chip == null) {
                views.setViewVisibility(viewId, View.GONE)
                return
            }
            val isEvent = chip.kind == "event"
            views.setViewVisibility(viewId, View.VISIBLE)
            views.setTextViewText(viewId, chip.title)
            views.setInt(
                viewId,
                "setBackgroundResource",
                if (isEvent) R.drawable.month_chip_event else R.drawable.month_chip_task
            )
            views.setTextColor(
                viewId,
                when {
                    isEvent && mutedCell -> eventMutedColor
                    isEvent -> eventTextColor
                    mutedCell -> taskMutedColor
                    else -> taskTextColor
                }
            )
        }
    }
}
