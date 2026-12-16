package com.harutodo.app

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import androidx.core.content.ContextCompat
import org.json.JSONObject

class HaruAgendaWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        return AgendaRemoteViewsFactory(applicationContext)
    }

    private data class AgendaItem(
        val id: String,
        val kind: String,
        val dateLabel: String,
        val time: String,
        val title: String,
        val color: String,
        val starred: Boolean,
        val overdue: Boolean
    )

    private class AgendaRemoteViewsFactory(
        private val context: Context
    ) : RemoteViewsFactory {

        private val items = mutableListOf<AgendaItem>()

        override fun onCreate() {
            loadItems()
        }

        override fun onDataSetChanged() {
            loadItems()
        }

        override fun onDestroy() {
            items.clear()
        }

        private fun loadItems() {
            items.clear()
            val raw = context.getSharedPreferences(
                HaruAgendaWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            ).getString(HaruAgendaWidgetProvider.KEY_WIDGET_JSON, "") ?: ""
            if (raw.isEmpty()) return
            try {
                val arr = JSONObject(raw).optJSONArray("items") ?: return
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    items.add(
                        AgendaItem(
                            id = o.optString("id", ""),
                            kind = o.optString("kind", "task"),
                            dateLabel = o.optString("dateLabel", ""),
                            time = o.optString("time", ""),
                            title = o.optString("title", ""),
                            color = o.optString("color", "#456B54"),
                            starred = o.optBoolean("starred", false),
                            overdue = o.optBoolean("overdue", false)
                        )
                    )
                }
            } catch (_: Exception) {
            }
        }

        override fun getCount(): Int = items.size

        override fun getViewAt(position: Int): RemoteViews {
            val rv = RemoteViews(context.packageName, R.layout.widget_agenda_item)
            if (position < 0 || position >= items.size) return rv
            val item = items[position]

            rv.setTextViewText(R.id.item_date, item.dateLabel)
            rv.setTextColor(
                R.id.item_date,
                when {
                    item.overdue -> ContextCompat.getColor(context, R.color.widget_sun)
                    item.dateLabel == "오늘" -> ContextCompat.getColor(context, R.color.widget_accent)
                    else -> ContextCompat.getColor(context, R.color.widget_muted)
                }
            )

            val prefix = if (item.kind == "event") "●" else "☐"
            rv.setTextViewText(R.id.item_kind, prefix)
            val parsedColor = try {
                Color.parseColor(item.color)
            } catch (_: Exception) {
                if (item.kind == "event") {
                    ContextCompat.getColor(context, R.color.widget_accent)
                } else {
                    ContextCompat.getColor(context, R.color.widget_checkbox)
                }
            }
            rv.setTextColor(
                R.id.item_kind,
                if (item.kind == "event") {
                    parsedColor
                } else if (item.overdue) {
                    ContextCompat.getColor(context, R.color.widget_sun)
                } else {
                    ContextCompat.getColor(context, R.color.widget_checkbox)
                }
            )

            val displayTitle = if (item.starred) "★ ${item.title}" else item.title
            rv.setTextViewText(R.id.item_title, displayTitle)
            rv.setTextColor(R.id.item_title, ContextCompat.getColor(context, R.color.widget_text))
            rv.setTextViewText(R.id.item_time, item.time)
            rv.setTextColor(R.id.item_time, ContextCompat.getColor(context, R.color.widget_muted))
            val openFill = Intent().apply {
                putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "open")
            }
            rv.setOnClickFillInIntent(R.id.widget_item_row, openFill)
            if (item.kind == "task" && item.id.isNotEmpty()) {
                val completeFill = Intent().apply {
                    putExtra(HaruAgendaWidgetProvider.EXTRA_WIDGET_ACTION, "complete")
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_ID, item.id)
                    putExtra(HaruAgendaWidgetProvider.EXTRA_TASK_TITLE, item.title)
                }
                rv.setOnClickFillInIntent(R.id.item_kind, completeFill)
            } else {
                rv.setOnClickFillInIntent(R.id.item_kind, openFill)
            }
            return rv
        }

        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount(): Int = 1
        override fun getItemId(position: Int): Long = position.toLong()
        override fun hasStableIds(): Boolean = true
    }
}
