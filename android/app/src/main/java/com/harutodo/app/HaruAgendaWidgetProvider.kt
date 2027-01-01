package com.harutodo.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

class HaruAgendaWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_WIDGET_ITEM_CLICK) {
            val actionType = intent.getStringExtra(EXTRA_WIDGET_ACTION) ?: "open"
            val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: ""
            val taskTitle = intent.getStringExtra(EXTRA_TASK_TITLE) ?: ""
            if (actionType == "complete" && taskId.isNotEmpty()) {
                handleOneTapComplete(context, taskId, taskTitle)
            } else {
                val launch = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                context.startActivity(launch)
            }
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

    companion object {
        const val PREFS_NAME = "haru_widget_prefs"
        const val KEY_WIDGET_JSON = "agenda_json"
        const val KEY_PENDING_COMPLETIONS = "pending_completed_ids"
        const val ACTION_WIDGET_ITEM_CLICK = "com.harutodo.app.ACTION_WIDGET_ITEM_CLICK"
        const val EXTRA_WIDGET_ACTION = "widget_action"
        const val EXTRA_TASK_ID = "widget_task_id"
        const val EXTRA_TASK_TITLE = "widget_task_title"

        private fun handleOneTapComplete(context: Context, taskId: String, taskTitle: String) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_WIDGET_JSON, "") ?: ""
            if (raw.isNotEmpty()) {
                try {
                    val root = JSONObject(raw)
                    val oldItems = root.optJSONArray("items")
                    val newItems = JSONArray()
                    var removedTodayOrOverdue = false
                    if (oldItems != null) {
                        for (i in 0 until oldItems.length()) {
                            val obj = oldItems.optJSONObject(i) ?: continue
                            if (obj.optString("kind") == "task" && obj.optString("id") == taskId) {
                                val dl = obj.optString("dateLabel", "")
                                if (dl == "오늘" || dl == "지남" || obj.optBoolean("overdue", false)) {
                                    removedTodayOrOverdue = true
                                }
                                continue
                            }
                            newItems.put(obj)
                        }
                    }
                    root.put("items", newItems)
                    val oldForecast = root.optJSONArray("forecastTasks")
                    if (oldForecast != null) {
                        val newForecast = JSONArray()
                        for (i in 0 until oldForecast.length()) {
                            val obj = oldForecast.optJSONObject(i) ?: continue
                            if (obj.optString("id") == taskId) continue
                            newForecast.put(obj)
                        }
                        root.put("forecastTasks", newForecast)
                    }
                    val oldMonthTasks = root.optJSONArray("monthTasks")
                    if (oldMonthTasks != null) {
                        val newMonthTasks = JSONArray()
                        for (i in 0 until oldMonthTasks.length()) {
                            val obj = oldMonthTasks.optJSONObject(i) ?: continue
                            if (obj.optString("id") == taskId) continue
                            newMonthTasks.put(obj)
                        }
                        root.put("monthTasks", newMonthTasks)
                    }
                    if (removedTodayOrOverdue) {
                        val cnt = root.optInt("todayCount", 0)
                        root.put("todayCount", if (cnt > 0) cnt - 1 else 0)
                    }
                    prefs.edit().putString(KEY_WIDGET_JSON, root.toString()).apply()
                } catch (_: Exception) {
                }
            }
            /* v513: 앱이 살아 있으면 즉시 웹뷰로 완료를 전달하되, 어떤 이유로 그 전달이 유실되더라도(웹뷰 재생성·페이지 미준비·JS 미실행)
               완료가 사라지지 않도록 항상 대기 큐에도 넣는다. JS 는 이미 완료된 할 일은 건너뛰므로(중복 토글 없음)
               대기 큐는 다음 포그라운드 복귀·앱 시작 때 소비된다. */
            MainActivity.notifyWidgetTaskCompleted(taskId)
            try {
                val prevRaw = prefs.getString(KEY_PENDING_COMPLETIONS, "[]") ?: "[]"
                val arr = JSONArray(prevRaw)
                var exists = false
                for (i in 0 until arr.length()) {
                    if (arr.optString(i) == taskId) {
                        exists = true
                        break
                    }
                }
                if (!exists) {
                    arr.put(taskId)
                    prefs.edit().putString(KEY_PENDING_COMPLETIONS, arr.toString()).apply()
                }
            } catch (_: Exception) {
            }
            refreshAll(context)
            HaruWeekWidgetProvider.refreshAll(context)
            HaruForecastWidgetProvider.refreshAll(context)
            HaruMonthWidgetProvider.refreshAll(context)
            HaruMonthTextWidgetProvider.refreshAll(context)
            val msg = if (taskTitle.isNotBlank()) "✓ 완료: $taskTitle" else "✓ 할 일을 완료했어요"
            Toast.makeText(context.applicationContext, msg, Toast.LENGTH_SHORT).show()
        }

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                ComponentName(context, HaruAgendaWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return
            mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)
            for (id in ids) {
                updateAppWidget(context, mgr, id)
            }
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_agenda)

            val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_WIDGET_JSON, "") ?: ""
            var todayCount = 0
            if (raw.isNotEmpty()) {
                try {
                    todayCount = JSONObject(raw).optInt("todayCount", 0)
                } catch (_: Exception) {
                }
            }
            views.setTextViewText(R.id.widget_count, "오늘 ${todayCount}개")

            val serviceIntent = Intent(context, HaruAgendaWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.widget_list, serviceIntent)
            views.setEmptyView(R.id.widget_list, R.id.widget_empty)

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPi = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_header, openPi)
            views.setOnClickPendingIntent(R.id.widget_empty, openPi)

            val quickAddIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(MainActivity.EXTRA_QUICK_ADD, true)
            }
            val quickAddPi = PendingIntent.getActivity(
                context,
                2,
                quickAddIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_add_btn, quickAddPi)

            val itemBroadcast = Intent(context, HaruAgendaWidgetProvider::class.java).apply {
                action = ACTION_WIDGET_ITEM_CLICK
            }
            val itemPi = PendingIntent.getBroadcast(
                context,
                1,
                itemBroadcast,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            views.setPendingIntentTemplate(R.id.widget_list, itemPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
