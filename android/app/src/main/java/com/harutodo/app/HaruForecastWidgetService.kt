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

        private var items: List<ForecastTask> = emptyList()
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
            items = HaruForecastWidgetLogic.tasksForSlot(todayKey, slot, all)
        }

        override fun getCount(): Int = items.size

        override fun getViewAt(position: Int): RemoteViews {
            val rv = RemoteViews(context.packageName, R.layout.widget_forecast_item)
            if (position < 0 || position >= items.size) return rv
            val item = items[position]

            val highPriority = item.priority == "high"
            rv.setTextViewText(R.id.fc_item_kind, "☐")
            rv.setTextColor(
                R.id.fc_item_kind,
                if (highPriority) {
                    ContextCompat.getColor(context, R.color.widget_sun)
                } else {
                    ContextCompat.getColor(context, R.color.widget_checkbox)
                }
            )

            val dateLabel = HaruForecastWidgetLogic.rowDateLabel(item, slot)
            if (dateLabel.isNotEmpty()) {
                rv.setViewVisibility(R.id.fc_item_date, View.VISIBLE)
                rv.setTextViewText(R.id.fc_item_date, dateLabel)
            } else {
                rv.setViewVisibility(R.id.fc_item_date, View.GONE)
            }

            rv.setTextViewText(
                R.id.fc_item_title,
                HaruForecastWidgetLogic.titlePrefix(item) + item.title
            )
            rv.setTextColor(R.id.fc_item_title, ContextCompat.getColor(context, R.color.widget_text))

            if (item.category == "work") {
                rv.setViewVisibility(R.id.fc_item_badge, View.VISIBLE)
                rv.setTextViewText(R.id.fc_item_badge, "업무")
                rv.setTextColor(R.id.fc_item_badge, ContextCompat.getColor(context, R.color.widget_accent))
            } else {
                rv.setViewVisibility(R.id.fc_item_badge, View.GONE)
            }

            rv.setTextViewText(R.id.fc_item_time, item.time)
            rv.setTextColor(R.id.fc_item_time, ContextCompat.getColor(context, R.color.widget_muted))

            val openFill = Intent().apply {
                putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "open")
            }
            rv.setOnClickFillInIntent(R.id.fc_item_row, openFill)
            if (item.id.isNotEmpty()) {
                val completeFill = Intent().apply {
                    putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "complete")
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_ID, item.id)
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_TITLE, item.title)
                }
                rv.setOnClickFillInIntent(R.id.fc_item_kind, completeFill)
            } else {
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
