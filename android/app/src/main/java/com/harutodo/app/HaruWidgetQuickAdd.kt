package com.harutodo.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * 홈 위젯의 + 버튼이 선택된 날짜를 기본값으로 한 빠른 추가 창을 여는 공용 헬퍼.
 * - 예정 일자별 위젯: kind = "forecast"
 * - 월간 캘린더 위젯: kind = "month"
 */
object HaruWidgetQuickAdd {
    const val ACTION_QUICK_ADD = "com.harutodo.app.ACTION_WIDGET_QUICK_ADD"

    fun pendingIntent(
        context: Context,
        kind: String,
        appWidgetId: Int,
        dateKey: String
    ): PendingIntent {
        val safeDate = if (HaruForecastWidgetLogic.isValidDateKey(dateKey)) {
            dateKey
        } else {
            HaruForecastWidgetLogic.todayKey()
        }
        val intent = Intent(context, MainActivity::class.java).apply {
            action = ACTION_QUICK_ADD
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_QUICK_ADD, true)
            putExtra(MainActivity.EXTRA_QUICK_ADD_DATE, safeDate)
            // data URI까지 달라야 날짜가 바뀔 때 Android가 예전 extra를 재사용하지 않는다.
            data = Uri.parse(HaruForecastWidgetLogic.quickAddUriKey(kind, appWidgetId, safeDate))
        }
        val kindOffset = if (kind == "month") 1 else 0
        val requestCode = 41000 + ((appWidgetId % 20000) * 2) + kindOffset
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}
