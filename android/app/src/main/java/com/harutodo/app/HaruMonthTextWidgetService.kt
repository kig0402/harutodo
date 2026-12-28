package com.harutodo.app

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import androidx.core.content.ContextCompat

/**
 * '하루 월간 캘린더 (미니텍스트)' 위젯 하단 선택 날짜 목록 서비스.
 * 기존 HaruMonthWidgetService 와 같은 데이터·목록 레이아웃(widget_month_item)을 쓰되,
 * 미니텍스트 위젯의 독립 상태 키(month_text_ym_/month_text_sel_)를 읽는다.
 */
class HaruMonthTextWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        val appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        )
        return MonthTextRemoteViewsFactory(applicationContext, appWidgetId)
    }

    private class MonthTextRemoteViewsFactory(
        private val context: Context,
        private val appWidgetId: Int
    ) : RemoteViewsFactory {

        private var items: List<MonthAgendaItem> = emptyList()

        override fun onCreate() {
            load()
        }

        override fun onDataSetChanged() {
            load()
        }

        override fun onDestroy() {
            items = emptyList()
        }

        private fun load() {
            val prefs = context.getSharedPreferences(
                HaruAgendaWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            val raw = prefs.getString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, "") ?: ""
            val todayKey = HaruForecastWidgetLogic.todayKey()
            val storedYm = if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                prefs.getString(HaruMonthTextWidgetProvider.monthPrefKey(appWidgetId), null)
            } else {
                null
            }
            val storedSel = if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                prefs.getString(HaruMonthTextWidgetProvider.selectionPrefKey(appWidgetId), null)
            } else {
                null
            }
            val state = HaruMonthWidgetLogic.resolveState(todayKey, storedYm, storedSel)
            val tasks = HaruMonthWidgetLogic.parseMonthTasks(raw, todayKey)
            val events = HaruMonthWidgetLogic.parseMonthEvents(raw)
            items = HaruMonthWidgetLogic.itemsForDate(state.selectedDate, tasks, events)
        }

        override fun getCount(): Int = items.size

        override fun getViewAt(position: Int): RemoteViews {
            val rv = RemoteViews(context.packageName, R.layout.widget_month_item)
            if (position < 0 || position >= items.size) return rv
            val item = items[position]
            val isTask = item.kind == "task"
            val highPriority = item.priority == "high"

            if (isTask) {
                rv.setTextViewText(R.id.mo_item_kind, "☐")
                rv.setTextColor(
                    R.id.mo_item_kind,
                    ContextCompat.getColor(
                        context,
                        if (highPriority) R.color.widget_sun else R.color.widget_checkbox
                    )
                )
            } else {
                rv.setTextViewText(R.id.mo_item_kind, "●")
                rv.setTextColor(
                    R.id.mo_item_kind,
                    ContextCompat.getColor(
                        context,
                        if (item.holiday) R.color.widget_sun else R.color.widget_star
                    )
                )
            }

            rv.setTextViewText(R.id.mo_item_title, item.title)
            rv.setTextColor(R.id.mo_item_title, ContextCompat.getColor(context, R.color.widget_text))

            val badgeText = when {
                !isTask && item.holiday -> "휴일"
                !isTask -> "일정"
                item.category == "work" -> "업무"
                else -> ""
            }
            if (badgeText.isNotEmpty()) {
                rv.setViewVisibility(R.id.mo_item_badge, View.VISIBLE)
                rv.setTextViewText(R.id.mo_item_badge, badgeText)
                val badgeColor = when {
                    !isTask && item.holiday -> R.color.widget_sun
                    !isTask -> R.color.widget_star
                    else -> R.color.widget_accent
                }
                rv.setTextColor(R.id.mo_item_badge, ContextCompat.getColor(context, badgeColor))
            } else {
                rv.setViewVisibility(R.id.mo_item_badge, View.GONE)
            }

            rv.setTextViewText(R.id.mo_item_time, item.displayTime)
            rv.setTextColor(R.id.mo_item_time, ContextCompat.getColor(context, R.color.widget_muted))

            val openFill = Intent().apply {
                putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "open")
            }
            rv.setOnClickFillInIntent(R.id.mo_item_row, openFill)
            if (isTask && item.taskId.isNotEmpty()) {
                val completeFill = Intent().apply {
                    putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "complete")
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_ID, item.taskId)
                    putExtra(
                        HaruAgendaWidgetProvider.EXTRA_TASK_TITLE,
                        item.title.replace(Regex("^(★ |❗ )+"), "")
                    )
                }
                rv.setOnClickFillInIntent(R.id.mo_item_kind, completeFill)
            } else {
                rv.setOnClickFillInIntent(R.id.mo_item_kind, openFill)
            }
            return rv
        }

        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount(): Int = 1
        override fun getItemId(position: Int): Long = position.toLong()
        override fun hasStableIds(): Boolean = true
    }
}
