package com.harutodo.app

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import androidx.core.content.ContextCompat

class HaruForecastWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        val appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        )
        return ForecastRemoteViewsFactory(applicationContext, appWidgetId)
    }

    private class ForecastRemoteViewsFactory(
        private val context: Context,
        private val appWidgetId: Int
    ) : RemoteViewsFactory {

        private var items: List<ForecastItem> = emptyList()
        private var slot: Int = HaruForecastWidgetLogic.SLOT_TODAY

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
            val stored = if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                prefs.getString(HaruForecastWidgetProvider.selectionPrefKey(appWidgetId), null)
            } else {
                null
            }
            slot = HaruForecastWidgetLogic.resolveSelection(todayKey, stored).slot
            val all = HaruForecastWidgetProvider.parseForecastTasks(raw, todayKey)
            val events = HaruMonthWidgetLogic.parseMonthEvents(raw)
            items = HaruForecastWidgetLogic.itemsForSlot(todayKey, slot, all, events)
        }

        override fun getCount(): Int = items.size

        override fun getViewAt(position: Int): RemoteViews {
            val rv = RemoteViews(context.packageName, R.layout.widget_forecast_item)
            if (position < 0 || position >= items.size) return rv
            val item = items[position]
            val isTask = item.kind == "task"
            val highPriority = item.priority == "high"

            if (isTask) {
                rv.setTextViewText(R.id.fc_item_kind, "☐")
                rv.setTextColor(
                    R.id.fc_item_kind,
                    ContextCompat.getColor(
                        context,
                        if (highPriority) R.color.widget_sun else R.color.widget_checkbox
                    )
                )
            } else {
                // 일정 행: 체크박스 대신 주황 점(공휴일은 빨간 점)
                rv.setTextViewText(R.id.fc_item_kind, "●")
                rv.setTextColor(
                    R.id.fc_item_kind,
                    ContextCompat.getColor(
                        context,
                        if (item.holiday) R.color.widget_sun else R.color.widget_star
                    )
                )
            }

            val dateLabel = HaruForecastWidgetLogic.rowDateLabel(item.date, slot)
            if (dateLabel.isNotEmpty()) {
                rv.setViewVisibility(R.id.fc_item_date, View.VISIBLE)
                rv.setTextViewText(R.id.fc_item_date, dateLabel)
            } else {
                rv.setViewVisibility(R.id.fc_item_date, View.GONE)
            }

            rv.setTextViewText(
                R.id.fc_item_title,
                HaruForecastWidgetLogic.displayTitle(item)
            )
            rv.setTextColor(R.id.fc_item_title, ContextCompat.getColor(context, R.color.widget_text))

            val badgeText = when {
                !isTask -> if (item.holiday) "휴일" else "일정"
                item.category == "work" -> "업무"
                else -> ""
            }
            if (badgeText.isNotEmpty()) {
                rv.setViewVisibility(R.id.fc_item_badge, View.VISIBLE)
                rv.setTextViewText(R.id.fc_item_badge, badgeText)
                val badgeColor = when {
                    !isTask && item.holiday -> R.color.widget_sun
                    !isTask -> R.color.widget_star
                    else -> R.color.widget_accent
                }
                rv.setTextColor(R.id.fc_item_badge, ContextCompat.getColor(context, badgeColor))
            } else {
                rv.setViewVisibility(R.id.fc_item_badge, View.GONE)
            }

            rv.setTextViewText(R.id.fc_item_time, item.time)
            rv.setTextColor(R.id.fc_item_time, ContextCompat.getColor(context, R.color.widget_muted))

            val openFill = Intent().apply {
                putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "open")
            }
            rv.setOnClickFillInIntent(R.id.fc_item_row, openFill)
            if (isTask && item.taskId.isNotEmpty()) {
                val completeFill = Intent().apply {
                    putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "complete")
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_ID, item.taskId)
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_TITLE, item.title)
                }
                rv.setOnClickFillInIntent(R.id.fc_item_kind, completeFill)
            } else {
                // 일정은 1탭 완료 대상이 아니므로 점을 눌러도 앱만 연다.
                rv.setOnClickFillInIntent(R.id.fc_item_kind, openFill)
            }
            return rv
        }

        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount(): Int = 1
        override fun getItemId(position: Int): Long = position.toLong()
        override fun hasStableIds(): Boolean = true
    }
}
