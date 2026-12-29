/* HaruTodo AI Assistant Module (Gemini Free Tier) */
(function(){
  let getCtx = () => ({});

  const STORAGE_AI_KEY = 'haru-gemini-key-v1';
  const STORAGE_AI_MODEL = 'haru-gemini-model-v1';
  const STORAGE_AI_BLOCKED = 'haru-gemini-blocked-v1';
  const STORAGE_BRIEFING_CACHE = 'haru-ai-briefing-cache-v1';
  const STORAGE_BRIEFING_SEEN = 'haru-ai-briefing-seen-v1';
  const STORAGE_BRIEFING_CFG = 'haru-ai-briefing-cfg-v1';

  const FALLBACK_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
  const AI_PER_MODEL_TIMEOUT_MS = 18000;
  const AI_TOTAL_BUDGET_MS = 40000;

  let aiMode = false;

  // ===== v487: AI 일정(event) 등록 지원 / v488: 기간(멀티데이)·표 형식·설명란(memo) 보강 =====
  // Gemini responseSchema는 STRING/BOOLEAN 등과 description(설명)을 지원합니다. (지원하지 않는 JSON Schema 키워드는 넣지 않음)
  const EVENT_ITEM_SCHEMA = {
    type: { type: 'STRING', description: '항목 종류. 할 일은 "task", 일정은 "event". 기간(시작일~종료일)이 적힌 행사·회의·출장·교육·점검·회기·근무 등은 반드시 "event".' },
    startDate: { type: 'STRING', description: 'event 일정의 시작일 YYYY-MM-DD. 기간이 있으면 기간의 첫째 날. 기간이면 반드시 endDate도 채우세요. 세부일정·시간표(A) 표의 각 행은 그 행에 적힌 일자 하루(병합된 일자 칸을 이어 받음)입니다.' },
    endDate: { type: 'STRING', description: 'event 일정의 종료일 YYYY-MM-DD(종료일 포함). 기간의 마지막 날. "2.16(화) ~ 2.23.(화)", "2027. 1. 5.(화) ~ 1. 7.(목)", "1. 5. ~ 7.", "1월 5일~7일", "2026. 12. 30. ~ 2027. 1. 2." 같은 기간은 종료일을 반드시 채우고 첫날만 넣거나 endDate를 비우지 마세요. 하루 일정이면 startDate와 같게. 세부일정·시간표(A)의 시각이 있는 행은 그 날 하루이므로 endDate=startDate.' },
    startTime: { type: 'STRING', description: 'event 시작 시각 HH:MM (24시간제). 문서에 시각이 적혀 있지 않거나 종일·기간 일정이면 시각을 지어내지 말고 ""(빈 문자열)로 두고 allDay=true. 세부일정·시간표(A) 각 행의 "시간" 칸 시각은 그대로 넣으세요.' },
    endTime: { type: 'STRING', description: 'event 종료 시각 HH:MM (24시간제). 시각이 없으면 "".' },
    allDay: { type: 'BOOLEAN', description: 'event가 종일인지 여부. 날짜만 있고 시각이 없는 일정, 여러 날에 걸친 기간 일정은 true. 세부일정·시간표(A)에서 시각이 적힌 행은 false.' },
    category: { type: 'STRING', description: 'event 분류. "업무" 또는 "개인" 중 하나. 회의·출장·회기·점검·근무·보고 등 공무·회사 관련은 "업무".' },
    memo: { type: 'STRING', description: 'event 일정의 설명·메모. 표의 주요안건·주요내용·내용·비고 등 사용자가 설명란/메모에 넣으라고 한 내용을 원문 그대로, 항목마다 줄바꿈(\n)으로 구분해 넣으세요. 절대 누락하지 마세요. 세부일정 표 "주요일정" 칸의 "- " 세부 목록도 여기에 넣으세요. 없으면 "".' },
    location: { type: 'STRING', description: 'event 장소 이름만 짧게(📍 이모지 금지). 없으면 "".' },
    remindOffset: { type: 'STRING', description: '미리 알림. 이 앱은 "0"(정각)·"15"(15분 전)·"30"(30분 전)만 지원. 사용자가 알림을 말했을 때만 그 값으로 적고, "1시간 전"·"하루 전" 같은 긴 알림은 가장 가까운 지원 값 "30"(최대 30분 전)으로. 언급이 없거나 종일 일정이면 "".' }
  };
  const EVENT_PROMPT_RULES = [
    '- [중요 · 할 일(task) vs 일정(event) 분류 규칙] 각 항목에는 type 필드를 반드시 넣으세요: "task" 또는 "event".',
    '  * 사용자가 "일정으로 등록해줘/추가해줘/넣어줘", "업무일정으로 등록", "개인일정으로 추가", "일정 등록", "캘린더에 넣어줘"처럼 말하거나, 날짜·기간이 정해진 약속·회의·출장·행사·방문·교육·근무·회기 일정(시각이 적혀 있지 않아도)은 type="event"로 등록하세요. 이때는 할 일 목록/태그가 아니라 일정 필드(startDate, endDate, startTime, endTime, allDay, category, memo, location)를 채우세요.',
    '  * "~해줘/준비하기/제출하기/챙기기/확인하기" 같은 해야 할 일·준비물·체크리스트는 type="task"로 하고 기존 필드(date, time, repeat, listTitle, tagNames, locationQuery)를 채우세요.',
    '  * 기존처럼 할 일만 요청한 입력은 절대 event로 바꾸지 말고 type="task"를 유지하세요.',
    '  * event의 category는 반드시 "업무" 또는 "개인" 중 하나입니다. "업무일정"·회의·출장·보고·근무·회사·의회·회기·공문 관련은 "업무", "개인일정"·약속·병원·가족·모임·취미 등은 "개인". 문구에 없으면 "개인"으로 하세요.',
    // v490: 세부일정(시간표) 표를 기간 요약 일정 1건으로 뭉개던 과잉 교정 수정 — A(세부일정·시간표)/B(기간 요약표) 두 모드를 명시
    '  * [최우선 · 표·문서의 두 가지 일정 모드 — 세부일정(A) vs 기간 요약표(B)] 날짜가 있는 표·문서를 일정으로 만들기 전에 아래 A/B 중 어느 모드인지 먼저 판단하세요. 두 모드는 서로 다른 규칙을 따릅니다.',
    '    - [A · 세부일정·시간표 모드] ① 사용자가 "세부일정", "세부 일정", "세부시간", "시간대별", "시간표", "일정표", "타임테이블", "하나씩", "전부", "모두"라고 요청했거나, ② 문서에 "□ 세부일정"·"세부일정"·"시간표"·"일정표" 같은 표가 있고 각 행에 "09:30~10:00"·"19:00" 같은 개별 시각이 적혀 있으면 A 모드입니다.',
    '      · A 모드에서는 표의 모든 행을 각각 별도의 일정(event) 1건으로 추출하세요. 여러 날에 걸친 견학·출장·행사 전체를 "선진지 견학 (10/14~10/15)" 같은 요약 일정 1건으로 묶거나, 요약 일정 1건만 만들고 끝내지 마세요. (예: 2일 14행 세부일정 → 일정 14건을 모두 추출)',
    '      · 왼쪽 "일자" 칸이 병합되어 있으면 그 일자를 병합된 칸 아래 모든 행에 이어서 적용하세요(예: "10. 14.(수)" 아래 8행 → 모두 2026-10-14, "10. 15.(목)" 아래 6행 → 모두 2026-10-15). 연도는 문서 머리글·일시의 연도(예: "일시: 2026. 10. 14.(수) ~ 2026. 10. 15.(목)" → 2026)를 적용하세요.',
    '      · 각 행의 "시간" 칸 시각을 startTime·endTime(HH:MM)에 그대로 넣고 allDay=false로 하세요. 시각이 하나만 있는 행(예: "19:00")은 startTime만 넣고 endTime=""로 두세요(앱이 1시간 뒤로 채움). endDate=startDate(그 날 하루)로 두고, 문서 머리글의 전체 기간으로 endDate를 늘리지 마세요.',
    '      · location에는 "장소" 칸을 짧게(📍 금지) 넣고, title은 "주요일정" 칸의 줄머리 "·"를 뗀 짧은 제목으로 하되 "이동"·"견학"·"점심식사"처럼 그 자체로 모호하면 "이동 (중구청→울산역)"·"성수동 견학"처럼 장소를 덧붙여 구분하세요.',
    '      · "주요일정" 칸의 첫 줄(\"·\" 제외)은 title로, "-"로 시작하는 세부 목록(예: "- 대림창고, 성수연방, 연무장길 일대 등")은 memo에 넣으세요. (예: title="성수동 견학", memo="- 대림창고, 성수연방, 연무장길 일대 등")',
    '    - [B · 기간 요약표 모드] 표의 각 행이 "2.16(화) ~ 2.23.(화)"처럼 여러 날에 걸친 기간이고 행마다 시각(시간)이 없는 경우(예: "2027년도 중구의회 회기운영 계획"), 또는 사용자가 "전체 기간만", "하나로", "요약 일정만"이라고 한 경우에만 B 모드입니다. 이때만 한 행을 기간 일정 1건(startDate=시작일, endDate=종료일, allDay=true, startTime="", endTime="")으로 만들고 날짜별로 쪼개지 마세요. 아래 "기간(날짜 범위)"·"종일(allDay)" 규칙은 B 모드와 기간 일정에만 적용되고, A 모드의 시각 있는 행에는 적용하지 마세요.',
    '  * [B 모드 · 중요 · 기간(날짜 범위)은 절대 첫날만 넣지 마세요] 기간 요약표(B)의 행이나 기간이 있는 일정(예: "1월 5일~7일 출장")은 startDate=시작일, endDate=종료일(종료일 포함, inclusive)을 반드시 둘 다 YYYY-MM-DD로 채우고, date에도 startDate와 같은 YYYY-MM-DD를 넣으세요. 이 경우 기간을 날짜별 항목 여러 개로 쪼개지 말고 일정 1건으로 만드세요. 기간이 하루면 endDate=startDate로 하세요. (A 모드의 세부일정 행은 한 행이 그 날짜 하루의 일정이므로 문서의 전체 기간을 endDate로 넣지 마세요.)',
    '    - 예: "1월 5일~7일" → startDate="2027-01-05", endDate="2027-01-07", date="2027-01-05" / "1월 5일부터 1월 8일까지" → endDate="2027-01-08" / "다음주 화~목" → 다음주 화요일~목요일 / "12월 31일~1월 2일" → 연도를 넘겨 12-31~다음 해 01-02.',
    '    - 예(공문·표 형식): "2.16(화) ~ 2.23.(화)" → startDate="2027-02-16", endDate="2027-02-23" / "3.12.(금) ~ 3.17.(수)" → 2027-03-12 ~ 2027-03-17 / "9. 1.(수) ~ 9.9.(목)" → 2027-09-01 ~ 2027-09-09 / "11.19.(금) ~ 12.22.(수)" → 2027-11-19 ~ 2027-12-22 / "2027. 1. 5.(화) ~ 1. 7.(목)" → 2027-01-05 ~ 2027-01-07 / "1. 5. ~ 7." → 2027-01-05 ~ 2027-01-07 / "2026. 12. 30. ~ 2027. 1. 2." → 2026-12-30 ~ 2027-01-02 / "1. 5.~1. 7.(3일간)" → 2027-01-05 ~ 2027-01-07.',
    '    - 표·문서의 제목이나 머리글에 연도가 있으면(예: "2027년도 중구의회 회기운영 계획") 표의 연도 없는 날짜("2.16(화) ~ 2.23.(화)", "9. 1.(수) ~ 9.9.(목)")에 그 연도를 적용하세요. 날짜 뒤의 (화)·(목) 같은 요일 표기와 "8일" 같은 일수는 날짜가 아니므로 무시하세요.',
    '    - B 모드(기간 요약표)의 한 행에 "기간" 열이 "2.16(화) ~ 2.23.(화)"처럼 적혀 있으면 그 행 전체가 기간 일정 1건(type="event")입니다. 회수·구분(예: "제287회 임시회")을 title로, 기간을 startDate·endDate로 넣으세요.',
    '  * [B 모드 · 중요 · 시각이 없는 일정은 종일(allDay)로] event의 startTime·endTime은 24시간제 HH:MM(예: "14:00", "16:00"). 문서에 시각이 명시되어 있지 않거나 종일 행사·여러 날 기간 일정(B)이면 절대 시각을 지어내지 말고 startTime="", endTime="", allDay=true로 두세요. 반대로 A 모드(세부일정·시간표) 표에서 시각이 적힌 행은 절대 allDay=true로 바꾸지 말고 그 시각을 startTime·endTime에 넣고 allDay=false로 하세요. 시작 시각만 있으면 endTime은 1시간 뒤로 채우고 allDay=false로 하세요. (task의 time 자동 배분 규칙은 event에 적용하지 마세요.)',
    '  * [중요 · 일정 설명란(memo) 누락 금지] 문서 표의 "주요안건"·"주요내용"·"내용"·"세부내용"·"비고" 등이나 사용자가 "설명란/설명/메모에 넣어줘"라고 한 내용은 반드시 event의 memo 필드에 원문 그대로 옮기세요. 여러 항목이면 항목마다 줄바꿈(\n)으로 구분하고(예: "◦ 2027년도 주요업무계획 청취\n◦ 조례안 등 각종 안건 심의"), 요약하거나 생략하지 말고 title이 아니라 memo에 넣으세요. 회의 시간·장소가 없어도 memo를 비우지 마세요.',
    '  * "업무일정으로 등록해줘"처럼 일정을 요청했고 세부일정·시간표(A)가 아닌 단일 일정이면 여러 할 일로 쪼개지 말고 일정 1건(type="event")으로 만드세요. 다만 A 모드의 세부일정 표는 일정으로 요청받은 경우에도 표의 모든 행을 각각 일정 1건(type="event")으로 추출하세요.',
    '  * [일정(event) 반복 규칙] event의 repeat는 반복이 명시된 경우에만 "weekly"(매주), "monthly"(매월), "yearly"(매년 양력), "lunar_yearly"(매년 음력) 중 하나로 적고 없으면 ""입니다. "매주 화요일 팀 회의"처럼 매주 특정 요일 반복이면 repeat="weekly"로 하고 startDate를 그 요일에 해당하는 첫 날짜로 넣으세요(오늘이 2026-12-29 화요일일 때 "매주 화요일" → 2027-01-05). "매월 1일 월례회"면 repeat="monthly", startDate를 다음 매월 1일로 넣으세요. 매일(daily)·격주(every:2w)·N개월마다·완료 후 반복은 일정 반복으로 지원되지 않으므로 event에는 repeat=""로 두고 summary에 한 번 언급하세요. task 반복 코드(weekdays:…, monthly_day:…, every:… 등)는 event에 쓰지 마세요.',
    '  * [일정(event) 미리 알림(remindOffset) 규칙] 이 앱의 일정 알림은 "0"(정각)·"15"(15분 전)·"30"(30분 전)만 지원합니다. 사용자가 "30분 전 알림"→remindOffset="30", "15분 전 알림"→"15", "정각 알림"→"0"으로 적고, 언급이 없으면 ""(시각이 있는 일정은 기본 15분 전). "1시간 전"·"하루 전"처럼 앱이 지원하지 않는 긴 알림은 값을 지어내지 말고 가장 가까운 지원 값 "30"(최대 30분 전)으로 두세요. 종일(allDay=true) 일정은 알림이 없으므로 ""로 두세요.',
    '  * [일정(event) 장소 규칙] 장소가 있으면 location에 장소 이름만 짧게 적으세요(예: "중구청 대회의실"). location에는 📍 이모지나 설명을 붙이지 마세요.',
    '  * event 항목에는 listTitle·tagNames·locationQuery를 채우지 마세요. (아래 목록·태그 매칭 규칙은 task 항목에만 적용됩니다.)'
  ];
  // ===== v489: 모든 AI 입력 경로(텍스트·음성·이미지·문서·초안 수정)가 공유하는 프롬프트 규칙 =====
  const TASK_REPEAT_RULES = [
    '- [할 일(task) 전용 · 반복 규칙] task의 repeat은 사용자가 반복 주기를 언급한 경우에만 아래 규칙 코드 중 하나로 정확히 지정하세요(반복 언급이 없으면 반드시 ""). event에는 아래 코드를 쓰지 말고 위 event 반복 규칙(weekly/monthly/yearly/lunar_yearly)을 따르세요:',
    '  * 단순 반복: "daily"(매일), "weekly"(매주), "monthly"(매월), "yearly"(매년)',
    '  * 특정 요일: "weekdays:1,3,5" (0=일,1=월,2=화,3=수,4=목,5=금,6=토)',
    '  * 매월 특정일: "monthly_day:15" (매월 15일)',
    '  * 완료 시점 기준 반복: "after:<숫자><d|w|m|y>" (예: "완료 후 6개월마다"→"after:6m", "끝나고 2주 뒤마다"→"after:2w", "완료 후 10일마다"→"after:10d", "완료 후 1년마다"→"after:1y")',
    '  * N일/주/개월/년마다 반복: "every:<숫자><d|w|m|y>" (예: "격주"→"every:2w", "3주마다"→"every:3w", "2개월마다"→"every:2m", "6개월마다"→"every:6m", "3일마다"→"every:3d")',
    '  * 격주/N주마다 특정 요일: "every_wd:<N>:<요일목록>" (예: "격주 수요일"→"every_wd:2:3", "격주 월수금"→"every_wd:2:1,3,5")',
    '  * 매 N개월 N번째 요일: "nth_wd:<N>:<주차>:<요일>" (주차: 1~5 또는 -1=마지막주, 요일: 0~6. 예: "매월 첫째주 수요일"→"nth_wd:1:1:3", "2개월마다 첫째주 수요일"→"nth_wd:2:1:3", "매월 마지막 금요일"→"nth_wd:1:-1:5")',
    '  * 매 N개월 특정일: "every_md:<N>:<일>" (예: "2개월마다 15일"→"every_md:2:15", "6개월마다 1일"→"every_md:6:1")'
  ];
  const TASK_REPEAT_RULE_COMPACT = '- [할 일(task) 전용 · 반복] task의 repeat은 반복이 명시된 경우에만 아래 코드로 적고 없으면 ""로 두세요: "daily"(매일), "weekly"(매주), "monthly"(매월), "yearly"(매년), "weekdays:1,3,5"(매주 특정 요일, 0=일~6=토), "monthly_day:15"(매월 특정일), "every:2w"(N주마다), "every_wd:2:1,3,5"(격주 특정 요일), "nth_wd:1:1:3"(매월 N번째 요일), "every_md:2:15"(N개월마다), "after:6m"(완료 후 반복). event에는 쓰지 마세요.';
  const TASK_LOCATION_RULE = '- [할 일(task) 전용 · locationQuery] task 항목에 실제 장소·관광지·식당·시설명(예: 보경사, 스페이스워크, 죽도시장, 예원)이 포함된 경우에만 네이버지도/카카오맵 검색용 짧은 장소명(예: "포항 보경사")으로 적고, 장소가 없으면 빈 문자열("")로 두세요. event의 장소는 location에 적습니다.';
  const TASK_REMIND_RULE = '- [할 일(task) 미리 알림(remindOffset) 규칙] task에 시각이 있고 사용자가 "정각/15분 전/30분 전 알림"을 말한 경우에만 remindOffset을 "0"/"15"/"30" 중 하나로 적고, 언급이 없으면 ""로 두세요(기본 정각). "1시간 전"·"하루 전"처럼 지원하지 않는 알림은 가장 가까운 지원 값 "30"으로 두세요.';
  const DRAFT_SHARED_RULES = [TASK_LOCATION_RULE, TASK_REMIND_RULE];
  function buildDraftResponseSchema(withProject = false){
    const properties = {
      summary: { type: 'STRING', description: '문서·요청의 핵심 요약(연도·전체 기간 등 포함) 1~2문장.' },
      ...(withProject ? { targetProjectId: { type: 'STRING' }, targetNodeId: { type: 'STRING' } } : {}),
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: '항목 제목(일정이면 "제287회 임시회" 같은 일정 이름). 날짜·기간 문자열을 title에만 넣지 말고 event는 startDate/endDate에 넣으세요.' },
            date: { type: 'STRING', description: 'task의 예정일 YYYY-MM-DD. event도 date에 startDate와 같은 YYYY-MM-DD를 넣으세요(기간의 첫날).' },
            time: { type: 'STRING', description: 'task의 시각 HH:MM (24시간제). 없으면 "".' },
            repeat: { type: 'STRING', description: '반복 규칙 코드(없으면 ""). event는 weekly/monthly/yearly/lunar_yearly만, task는 daily/weekly/monthly/yearly/weekdays:…/monthly_day:…/every:…/every_wd:…/nth_wd:…/every_md:…/after:…. event에는 task 코드를 쓰지 마세요.' },
            listTitle: { type: 'STRING', description: 'task 전용. 사용 가능한 목록 이름. event는 "".' },
            tagNames: { type: 'ARRAY', items: { type: 'STRING' }, description: 'task 전용 태그 이름 목록. event는 [].' },
            locationQuery: { type: 'STRING', description: 'task 전용 지도 검색어. event는 "".' },
            ...EVENT_ITEM_SCHEMA
          },
          required: ['title', 'type']
        }
      }
    };
    return { type: 'OBJECT', properties, required: ['items'] };
  }
  function validYmd(v){
    const s = String(v == null ? '' : v).trim();
    const m = /^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})(?:$|[T\s])/.exec(s);
    if(!m) return '';
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    if(dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function ymdOf(dt){
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }
  function resolveYmdYear(month, day, refTodayStr, explicitYear, minStr){
    const baseYear = Number(String(refTodayStr).slice(0, 4)) || new Date().getFullYear();
    const build = (y) => {
      const dt = new Date(y, month - 1, day);
      if(dt.getFullYear() !== y || dt.getMonth() !== month - 1 || dt.getDate() !== day) return '';
      return ymdOf(dt);
    };
    if(explicitYear) return build(explicitYear);
    let cand = build(baseYear);
    if(!cand) return '';
    if(minStr){
      if(cand < minStr){
        const next = build(baseYear + 1);
        if(next) cand = next;
      }
      return cand;
    }
    if(cand < refTodayStr){
      const next = build(baseYear + 1);
      if(next) cand = next;
    }
    return cand;
  }
  // ===== v488: 기간(날짜 범위) 안전망 파서 =====
  // 한국 공문·계획서·표에서 쓰는 기간 표기를 읽습니다.
  //   "1월 5일~7일", "1월 5일(화) ~ 7일(목)", "1월 5일부터 1월 8일까지", "다음주 화~목",
  //   "2027. 1. 5.(화) ~ 1. 7.(목)", "1. 5. ~ 7.", "1. 5.~1. 7.(3일간)", "2.16(화) ~ 2.23.(화)",
  //   "3.12.(금) ~ 3.17.(수)", "9. 1.(수) ~ 9.9.(목)", "11.19.(금) ~ 12.22.(수)",
  //   "2026. 12. 30. ~ 2027. 1. 2.", "12.30.~1.2.", "2027-01-05 ~ 2027-01-07" 등
  function mkYmd(y, m, d){
    y = Number(y); m = Number(m); d = Number(d);
    if(!(y >= 1900 && y <= 2200) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return '';
    const dt = new Date(y, m - 1, d);
    if(dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function normalizePeriodText(text){
    return String(text || '')
      .replace(/\(\s*[월화수목금토일]\s*요?\s*일?\s*\)/g, ' ')
      .replace(/\[\s*[월화수목금토일]\s*요?\s*일?\s*\]/g, ' ')
      .replace(/([월화수목금토일])요일/g, '$1')
      .replace(/[–—―−∼]/g, '~')
      .replace(/[～〜]/g, '~');
  }
  function extractDateTokens(s){
    const tokens = [];
    const defs = [
      { re: /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/y, kind: 'ymd', y: 1, m: 2, d: 3 },
      { re: /(\d{4})\s*([.\-\/])\s*(\d{1,2})\s*\2\s*(\d{1,2})(?:\s*\.)?/y, kind: 'ymd', y: 1, m: 3, d: 4 },
      { re: /(\d{1,2})\s*월\s*(\d{1,2})\s*일/y, kind: 'md', m: 1, d: 2 },
      { re: /(\d{1,2})\s*\.\s*(\d{1,2})(?:\s*\.)?(?!\d)/y, kind: 'md', m: 1, d: 2 },
      { re: /(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\.)?(?!\d)/y, kind: 'md', m: 1, d: 2 },
      { re: /(\d{1,2})\s*일(?!\s*간)/y, kind: 'd', d: 1 },
      { re: /(\d{1,2})\s*\.(?!\d)/y, kind: 'd', d: 1 },
      { re: /(\d{1,2})(?!\d)/y, kind: 'd', d: 1 }
    ];
    let i = 0;
    while(i < s.length){
      let matched = false;
      if(s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57){
        for(const def of defs){
          def.re.lastIndex = i;
          const m = def.re.exec(s);
          if(!m) continue;
          const tk = { start: i, end: i + m[0].length, kind: def.kind };
          if(def.kind === 'ymd'){ tk.y = Number(m[def.y]); tk.m = Number(m[def.m]); tk.d = Number(m[def.d]); }
          else if(def.kind === 'md'){ tk.m = Number(m[def.m]); tk.d = Number(m[def.d]); }
          else { tk.d = Number(m[def.d]); }
          if(tk.m !== undefined && (tk.m < 1 || tk.m > 12)) continue;
          if(tk.d < 1 || tk.d > 31) continue;
          tokens.push(tk);
          i = tk.end;
          matched = true;
          break;
        }
      }
      if(!matched) i++;
    }
    return tokens;
  }
  function isPeriodSeparator(sep){
    const t = String(sep || '').replace(/\s+/g, '');
    if(!t) return false;
    return /^(?:부터|에서)?(?:~|-|\.{2,}|부터|에서)$/.test(t);
  }
  // preferYear: 원문에 연도가 생략된 날짜(예: "2.16(화) ~ 2.23.(화)")에 적용할 연도(문서 제목의 "2027년도" 등).
  function inferEventRangeFromText(text, todayStr, preferYear){
    const raw = String(text || '');
    if(!raw.trim()) return null;
    const s = normalizePeriodText(raw);
    const today = validYmd(todayStr) || ymdOf(new Date());
    const tokens = extractDateTokens(s);
    for(let k = 0; k + 1 < tokens.length; k++){
      const a = tokens[k], b = tokens[k + 1];
      if(a.kind === 'd') continue;
      if(!isPeriodSeparator(s.slice(a.end, b.start))) continue;
      let start = '';
      if(a.kind === 'ymd') start = mkYmd(a.y, a.m, a.d);
      else if(preferYear) start = mkYmd(preferYear, a.m, a.d);
      else start = resolveYmdYear(a.m, a.d, today, 0, '');
      if(!start) continue;
      const sy = Number(start.slice(0, 4));
      const bm = b.m !== undefined ? b.m : a.m;
      let end = '';
      if(b.kind === 'ymd') end = mkYmd(b.y, bm, b.d);
      else {
        end = mkYmd(sy, bm, b.d);
        if(!end || end < start){
          const next = mkYmd(sy + 1, bm, b.d);
          if(next) end = next;
        }
      }
      if(!end) continue;
      if(end < start) end = start;
      return { start, end };
    }
    const m = /(이번\s*주|금주|다음\s*주|차주|내주)\s*(?:(월|화|수|목|금|토|일)\s*(?:부터|~|-|에서)\s*)?(월|화|수|목|금|토|일)\s*(?:까지)?/.exec(s);
    if(m && m[3] && (m[2] || /까지/.test(m[0]))){
      const wdIdx = w => ['일', '월', '화', '수', '목', '금', '토'].indexOf(w);
      const t = new Date(today + 'T12:00:00');
      const diffToMon = (t.getDay() === 0 ? -6 : 1 - t.getDay());
      const base = new Date(t.getFullYear(), t.getMonth(), t.getDate() + diffToMon);
      if(/다음|차주|내주/.test(m[1])) base.setDate(base.getDate() + 7);
      const idxFromMon = w => { const i = wdIdx(w); return i === 0 ? 6 : (i - 1); };
      const startD = new Date(base.getFullYear(), base.getMonth(), base.getDate() + idxFromMon(m[2] || m[3]));
      let endD = new Date(base.getFullYear(), base.getMonth(), base.getDate() + idxFromMon(m[3]));
      if(endD < startD) endD.setDate(endD.getDate() + 7);
      return { start: ymdOf(startD), end: ymdOf(endD) };
    }
    return null;
  }
  function detectEventIntent(text){
    const s = String(text || '').replace(/\s+/g, '');
    if(!s) return false;
    if(/(업무|개인)?일정으로(등록|추가|넣|기록|잡아|만들|저장)/.test(s)) return true;
    if(/(업무|개인)?일정(등록|추가)(?!자료|목록|계획|사항|양식|문서|내역|알림|만들기)/.test(s)) return true;
    if(/(업무|개인)일정/.test(s)) return true;
    if(/(캘린더|달력)에?.{0,12}(등록|추가|넣|만들|저장)/.test(s)) return true;
    return false;
  }
  function itemHasTaskOnlyFields(it){
    if(!it) return false;
    return Boolean(it.listTitle || it.list || it.repeat || it.deadline || it.locationQuery
      || (Array.isArray(it.tagNames) && it.tagNames.length)
      || (Array.isArray(it.tags) && it.tags.length));
  }
  function normalizeEventCategory(raw, text, title){
    const r = String(raw || '').trim().toLowerCase();
    if(r){
      if(/^(work|business|office|company)$/.test(r) || /업무|회사|직장/.test(r)) return 'work';
      if(/^(personal|private|family)$/.test(r) || /개인|사적|가족|약속/.test(r)) return 'personal';
    }
    const t = String(text || '') + ' ' + String(title || '');
    if(/업무\s*일정|업무일정/.test(t)) return 'work';
    if(/개인\s*일정|개인일정/.test(t)) return 'personal';
    if(/업무/.test(t)) return 'work';
    return 'personal';
  }
  function addOneHourTime(t){
    const m = /^(\d{2}):(\d{2})$/.exec(String(t || ''));
    if(!m) return '';
    const total = Math.min(23 * 60 + 59, Number(m[1]) * 60 + Number(m[2]) + 60);
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  // ===== v489: 일정(event) 반복·알림·장소·메모 정규화 공용 헬퍼 =====
  // 일정 모델이 실제로 지원하는 반복 코드는 weekly/monthly/yearly/lunar_yearly 4개뿐입니다.
  // AI가 task용 코드(weekdays:2, monthly_day:1 등)를 돌려주면 의미가 그대로 대응되는 것만 변환하고, 지원할 수 없는 것은 버립니다.
  function normalizeEventRepeat(raw){
    const r = String(raw == null ? '' : raw).trim();
    if(!r) return '';
    if(/^(weekly|monthly|yearly|lunar_yearly)$/.test(r)) return r;
    if(/^weekdays:[0-6]$/.test(r)) return 'weekly';
    if(/^every:1w$/.test(r)) return 'weekly';
    if(/^every_wd:1:[0-6]$/.test(r)) return 'weekly';
    if(/^monthly_day:\d{1,2}$/.test(r)) return 'monthly';
    if(/^every:1m$/.test(r)) return 'monthly';
    if(/^every_md:1:\d{1,2}$/.test(r)) return 'monthly';
    if(/^every:1y$/.test(r)) return 'yearly';
    return '';
  }
  // 이 앱이 지원하는 알림 값은 0(정각)·15·30분 전뿐입니다(normalizeRemindOffset과 동일).
  function parseRemindMinutes(raw){
    if(raw == null) return null;
    if(typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const s = String(raw).trim();
    if(!s) return null;
    if(/^(정각|제때|제시간|시간\s*맞춰|ontime|on\s*time|0)$/i.test(s)) return 0;
    const hM = s.match(/(\d+)\s*(시간|hours?|hr|h)(?!\w)/i);
    if(hM) return Number(hM[1]) * 60;
    if(/하루|1\s*일/.test(s)) return 1440;
    if(/이틀/.test(s)) return 2880;
    if(/반나절/.test(s)) return 720;
    const mM = s.match(/(\d+)\s*(분|minutes?|min|m)/i);
    if(mM) return Number(mM[1]);
    if(/^\d+$/.test(s)) return Number(s);
    return null;
  }
  function normalizeRemindRule(raw, opts = {}){
    const allDay = Boolean(opts.allDay);
    const defaultOffset = Number(opts.defaultOffset) || 0;
    if(allDay) return { offset: 0, clamped: false };
    const mins = parseRemindMinutes(raw);
    if(mins == null) return { offset: defaultOffset, clamped: false };
    if(mins <= 0) return { offset: 0, clamped: false };
    if(mins === 15 || mins === 30) return { offset: mins, clamped: false };
    if(mins === 10) return { offset: 15, clamped: false };
    // 지원하지 않는 값은 가장 가까운 지원 값으로 맞춤 (1시간 전·하루 전 등 긴 알림은 최대 30분 전으로 제한)
    const nearest = mins < 8 ? 0 : (mins <= 22 ? 15 : 30);
    return { offset: nearest, clamped: true };
  }
  function cleanEventLocation(raw){
    return String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').replace(/^\s*📍\s*/, '').replace(/\s+/g, ' ').trim();
  }
  // memo에 섞여 들어온 "📍 장소" 줄은 location 필드로 분리해 memo에는 남기지 않습니다(중복 📍 방지의 기준은 항상 location 하나).
  function normalizeMemoLocation(rawMemo, rawLocation){
    let memo = String(rawMemo == null ? '' : rawMemo).replace(/\r\n?/g, '\n');
    let loc = cleanEventLocation(rawLocation);
    const kept = [];
    for(const line of memo.split('\n')){
      const m = /^\s*📍\s*(.+?)\s*$/.exec(line);
      if(m){
        const fromLine = cleanEventLocation(m[1]);
        if(fromLine && (!loc || fromLine.length > loc.length)) loc = fromLine;
        continue;
      }
      kept.push(line);
    }
    memo = kept.join('\n').replace(/\s+$/, '');
    return { memo, location: loc };
  }
  function composeEventDescription(memo, location){
    const m = String(memo == null ? '' : memo).replace(/\r\n?/g, '\n').trim();
    const l = cleanEventLocation(location);
    if(!l) return m;
    const hasLocLine = m.split('\n').some(line => /^\s*📍\s*/.test(line));
    if(hasLocLine) return m;
    return m ? (m + '\n📍 ' + l) : ('📍 ' + l);
  }

  function getApiKey(){
    try{
      const saved = (localStorage.getItem(STORAGE_AI_KEY) || '').trim();
      if(saved) return saved;
    }catch(_){}
    try{
      const envKey = (window.HARU_ENV && window.HARU_ENV.GEMINI_API_KEY) ? String(window.HARU_ENV.GEMINI_API_KEY).trim() : '';
      if(envKey) return envKey;
    }catch(_){}
    return '';
  }

  function setApiKey(key){
    try{
      const v = String(key || '').trim();
      if(v) localStorage.setItem(STORAGE_AI_KEY, v);
      else localStorage.removeItem(STORAGE_AI_KEY);
    }catch(_){}
  }

  function getPreferredModel(){
    try{
      return (localStorage.getItem(STORAGE_AI_MODEL) || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
    }catch(_){ return 'gemini-2.5-flash'; }
  }

  function setPreferredModel(m){
    try{
      const v = String(m || '').trim();
      if(v) localStorage.setItem(STORAGE_AI_MODEL, v);
      else localStorage.removeItem(STORAGE_AI_MODEL);
    }catch(_){}
  }

  function getBriefingCfg(){
    try{
      const raw = JSON.parse(localStorage.getItem(STORAGE_BRIEFING_CFG) || 'null');
      if(raw && typeof raw === 'object'){
        return {
          enabled: raw.enabled !== false,
          time: /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : '08:30'
        };
      }
    }catch(_){}
    return { enabled: true, time: '08:30' };
  }

  function setBriefingCfg(cfg){
    try{
      localStorage.setItem(STORAGE_BRIEFING_CFG, JSON.stringify({
        enabled: cfg.enabled !== false,
        time: /^\d{2}:\d{2}$/.test(String(cfg.time || '')) ? String(cfg.time) : '08:30'
      }));
    }catch(_){}
  }

  function loadBlockedModels(){
    try{
      const raw = JSON.parse(localStorage.getItem(STORAGE_AI_BLOCKED) || '{}');
      const now = Date.now();
      const clean = {};
      for(const [k, exp] of Object.entries(raw)){
        if(typeof exp === 'number' && exp > now) clean[k] = exp;
      }
      localStorage.setItem(STORAGE_AI_BLOCKED, JSON.stringify(clean));
      return clean;
    }catch(_){ return {}; }
  }

  function blockModel(model, ttlMs){
    try{
      const cur = loadBlockedModels();
      cur[model] = Date.now() + ttlMs;
      localStorage.setItem(STORAGE_AI_BLOCKED, JSON.stringify(cur));
    }catch(_){}
  }

  async function fetchWithTimeout(url, options, timeoutMs){
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try{
      return await fetch(url, { ...(options || {}), ...(ctrl ? { signal: ctrl.signal } : {}) });
    }finally{
      if(timer) clearTimeout(timer);
    }
  }

  function classifyAiError(err){
    const status = err?.status || 0;
    const msg = String(err?.message || '').toLowerCase();
    if(err?.name === 'AbortError' || msg.includes('abort') || msg.includes('timeout')) return { kind: 'timeout', retryable: true };
    if(status === 401 || status === 403 || msg.includes('api key') || msg.includes('permission')) return { kind: 'key', retryable: false };
    if(status === 429 || msg.includes('quota') || msg.includes('rate limit') || msg.includes('resource_exhausted')) return { kind: 'quota', retryable: true };
    if(status === 404 || status === 400 || msg.includes('not found') || msg.includes('not supported')) return { kind: 'unsupported', retryable: true };
    if(!status && (msg.includes('failed to fetch') || msg.includes('network'))) return { kind: 'network', retryable: false };
    return { kind: 'other', retryable: true };
  }

  async function discoverGeminiModels(apiKey){
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { method: 'GET' },
      7000
    );
    if(!res.ok){
      const errData = await res.json().catch(() => ({}));
      const e = new Error(errData?.error?.message || `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    const data = await res.json();
    const list = Array.isArray(data?.models) ? data.models : [];
    return list
      .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(n => n && /gemini/i.test(n) && !/embedding|imagen|veo|tts|audio/i.test(n))
      .sort((a, b) => {
        const score = s => (/2\.5.*flash/i.test(s) ? 0 : /flash/i.test(s) ? 1 : /pro/i.test(s) ? 2 : 3);
        return score(a) - score(b);
      });
  }

  async function requestGeminiEndpoint(model, apiKey, payload, timeoutMs){
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(
      url,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
      timeoutMs
    );
    if(!res.ok){
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData?.error?.message || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    if(data?.promptFeedback?.blockReason){
      const err = new Error(`안전 필터로 차단됨 (${data.promptFeedback.blockReason})`);
      err.status = 400;
      throw err;
    }
    return data;
  }

  async function runGemini(payload, apiKeyOverride = ''){
    const apiKey = (apiKeyOverride || getApiKey()).trim();
    if(!apiKey){
      const e = new Error('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      e.kind = 'nokey';
      throw e;
    }
    const blocked = loadBlockedModels();
    let discovered = [];
    try{
      discovered = await discoverGeminiModels(apiKey);
    }catch(err){
      if(classifyAiError(err).kind === 'key'){
        const e = new Error('Gemini API 키가 유효하지 않아요. 설정에서 다시 확인해 주세요.');
        e.kind = 'key';
        throw e;
      }
      discovered = [];
    }
    const pref = getPreferredModel();
    const ordered = Array.from(new Set([
      ...(pref ? [pref] : []),
      ...FALLBACK_GEMINI_MODELS,
      ...discovered
    ]));
    const usable = ordered.filter(m => !blocked[m]);
    const candidates = usable.length ? usable : ordered;

    const started = Date.now();
    const attempts = [];
    for(const model of candidates.slice(0, 8)){
      const remaining = AI_TOTAL_BUDGET_MS - (Date.now() - started);
      if(remaining < 3000) break;
      try{
        let data;
        try{
          data = await requestGeminiEndpoint(model, apiKey, payload, Math.min(AI_PER_MODEL_TIMEOUT_MS, remaining));
        }catch(firstErr){
          // Some models reject strict responseSchema; retry once with plain JSON mimeType
          if(firstErr?.status === 400 && payload?.generationConfig?.responseSchema){
            const relaxed = {
              ...payload,
              generationConfig: { ...payload.generationConfig }
            };
            delete relaxed.generationConfig.responseSchema;
            data = await requestGeminiEndpoint(model, apiKey, relaxed, Math.min(AI_PER_MODEL_TIMEOUT_MS, remaining));
          }else{
            throw firstErr;
          }
        }
        return { data, model };
      }catch(err){
        const c = classifyAiError(err);
        attempts.push({ model, ...c });
        if(c.kind === 'key'){
          const e = new Error('Gemini API 키가 유효하지 않아요. 설정에서 키를 확인해 주세요.');
          e.kind = 'key';
          throw e;
        }
        if(c.kind === 'network'){
          const e = new Error('네트워크 연결을 확인해 주세요.');
          e.kind = 'network';
          throw e;
        }
        if(c.kind === 'quota') blockModel(model, 5 * 60 * 1000);
        else if(c.kind === 'unsupported') blockModel(model, 24 * 60 * 60 * 1000);
      }
    }
    const allQuota = attempts.length > 0 && attempts.every(a => a.kind === 'quota');
    const e = new Error(allQuota
      ? '무료 Gemini 호출 한도를 잠시 초과했어요. 잠시 후 다시 시도해 주세요.'
      : 'AI 응답을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.');
    e.kind = allQuota ? 'quota' : 'failed';
    throw e;
  }

  function extractJson(data){
    const parts = data?.candidates?.[0]?.content?.parts;
    if(!Array.isArray(parts)) return null;
    const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('\n').trim()
      || parts.map(p => p.text || '').join('\n').trim();
    const cleaned = text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
    try{ return JSON.parse(cleaned); }catch(_){}
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if(s !== -1 && e > s){
      try{ return JSON.parse(cleaned.slice(s, e + 1)); }catch(_){}
    }
    return null;
  }

  async function testGeminiKey(apiKey){
    const { model } = await runGemini({
      contents: [{ parts: [{ text: 'Reply with OK' }] }],
      generationConfig: { maxOutputTokens: 64 }
    }, apiKey);
    return model;
  }

  function normalizeTime24(v){
    if(!v) return '';
    const s = String(v).trim();
    if(!s) return '';
    const ctx = getCtx();
    if(ctx && typeof ctx.to24 === 'function'){
      const res = ctx.to24(s);
      if(res) return res;
    }
    const ampm = s.match(/(오전|오후)\s*(\d{1,2}):(\d{2})/);
    if(ampm){
      let h = Number(ampm[2]) % 12;
      const m = Number(ampm[3]);
      if(ampm[1] === '오후') h += 12;
      return (h >= 0 && h <= 23 && m >= 0 && m <= 59) ? (String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')) : '';
    }
    const sep = s.match(/^(\d{1,2})[:.\s](\d{1,2})$/);
    if(sep){
      const h = Number(sep[1]), m = Number(sep[2]);
      return (h >= 0 && h <= 23 && m >= 0 && m <= 59) ? (String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')) : '';
    }
    const digits = s.replace(/\D/g, '');
    if(digits && digits === s){
      let h = -1, m = 0;
      if(digits.length <= 2){ h = Number(digits); m = 0; }
      else if(digits.length === 3){ h = Number(digits[0]); m = Number(digits.slice(1)); }
      else if(digits.length === 4){ h = Number(digits.slice(0, 2)); m = Number(digits.slice(2)); }
      if(h >= 0 && h <= 23 && m >= 0 && m <= 59){
        return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
      }
    }
    const kor = s.match(/^(오전|오후|아침|저녁)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분?)?$/);
    if(kor){
      let h = Number(kor[2]);
      if(kor[1]){
        h = h % 12;
        if(kor[1] === '오후' || kor[1] === '저녁') h += 12;
      }
      const m = Number(kor[3] || 0);
      if(h >= 0 && h <= 23 && m >= 0 && m <= 59) return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }
    return '';
  }

  function showLoadingModal(title, subtitle){
    const ctx = getCtx();
    const back = document.createElement('div');
    back.className = 'modal-back ai-modal-back';
    back.innerHTML = `<div class="modal ai-modal" role="dialog" aria-modal="true"><div class="ai-loading-box"><div class="ai-spinner"></div><div><div style="font-size:15.5px;font-weight:800;color:var(--ink)">${ctx.esc(title)}</div><div style="font-size:12.5px;color:var(--muted);margin-top:4px">${ctx.esc(subtitle)}</div></div></div></div>`;
    document.body.appendChild(back);
    return back;
  }

  // ===== 1. 자연어 입력 분석 & 초안 승인 모달 =====
  async function analyzeAndPropose(rawText, defaults = {}){
    const ctx = getCtx();
    const text = String(rawText || '').trim();
    if(!text) return;
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const nowObj = ctx.now ? new Date(ctx.now) : new Date();
    const dowKo = ['일', '월', '화', '수', '목', '금', '토'];
    const todayStr = ctx.dayKey(nowObj);
    const todayWithDow = `${todayStr} (${dowKo[nowObj.getDay()]})`;
    const lists = (ctx.googleTaskLists || []).map(l => ({ id: l.id, title: l.title }));
    const tags = (ctx.userTags || []).map(t => ({ id: t.id, name: t.name }));

    // 사용자가 언급한 태그·목록(또는 현재 열려있는 태그·목록)의 실제 저장 항목을 컨텍스트로 첨부
    const normKey = s => String(s || '').replace(/[\s#]+/g, '').toLowerCase();
    const normText = normKey(text);
    const allTasks = Array.isArray(ctx.tasks) ? ctx.tasks : [];
    const contextBlocks = [];
    const seenTaskIds = new Set();

    const matchedTags = tags.filter(tg => {
      const nk = normKey(tg.name);
      return (nk && normText.includes(nk)) || (defaults.defaultTagId && tg.id === defaults.defaultTagId);
    });
    matchedTags.forEach(tg => {
      const itemsInTag = allTasks.filter(t => {
        if(!t || t.done) return false;
        const tTags = Array.isArray(t.tags) ? t.tags : [];
        return tTags.includes(tg.id) || tTags.includes(tg.name);
      });
      if(itemsInTag.length){
        itemsInTag.slice(0, 40).forEach(t => seenTaskIds.add(t.id));
        const lines = itemsInTag.slice(0, 40).map(t => `- ${t.title}${t.description ? ` (${String(t.description).slice(0, 40).replace(/\n/g, ' ')})` : ''}`);
        contextBlocks.push(`[참고용 기존 항목 · #${tg.name} 태그 (${itemsInTag.length}개)]\n${lines.join('\n')}`);
      }
    });

    const matchedLists = lists.filter(l => {
      const nk = normKey(l.title);
      return (nk && normText.includes(nk)) || (defaults.defaultListId && l.id === defaults.defaultListId && !matchedTags.length);
    });
    matchedLists.forEach(l => {
      const itemsInList = allTasks.filter(t => {
        if(!t || t.done || seenTaskIds.has(t.id)) return false;
        return t.googleListId === l.id;
      });
      if(itemsInList.length){
        itemsInList.slice(0, 40).forEach(t => seenTaskIds.add(t.id));
        const lines = itemsInList.slice(0, 40).map(t => `- ${t.title}${t.description ? ` (${String(t.description).slice(0, 40).replace(/\n/g, ' ')})` : ''}`);
        contextBlocks.push(`[참고용 기존 항목 · "${l.title}" 목록 (${itemsInList.length}개)]\n${lines.join('\n')}`);
      }
    });

    // 활성 아웃라이너 프로젝트 & 카테고리 노드 컨텍스트
    const activeProjs = (Array.isArray(ctx.projects) ? ctx.projects : []).filter(p => p && !p.archived);
    let fallbackProjId = '';
    let fallbackNodeId = '';
    const projContextLines = activeProjs.slice(0, 20).map(p => {
      const catNodes = (Array.isArray(p.nodes) ? p.nodes : []).filter(n => n && n.type !== 'task' && String(n.text || '').trim());
      const pMatch = normKey(p.title) && normText.includes(normKey(p.title));
      if(pMatch && !fallbackProjId) fallbackProjId = p.id;
      const catsStr = catNodes.slice(0, 30).map(n => {
        const nt = String(n.text || '').trim();
        if(pMatch && !fallbackNodeId && normKey(nt) && normText.includes(normKey(nt))){
          fallbackNodeId = n.id;
        }
        return `${n.id}:${nt}`;
      }).join(', ');
      return `- id="${p.id}" 제목="${p.title}"${catsStr ? ` | 카테고리=[${catsStr}]` : ''}`;
    });
    if(projContextLines.length){
      contextBlocks.push(`[사용 가능한 기존 프로젝트]\n${projContextLines.join('\n')}`);
    }

    const refContextSection = contextBlocks.length ? ('\n' + contextBlocks.join('\n\n') + '\n') : '';

    const prompt = [
      `오늘 날짜: ${todayWithDow}`,
      `사용 가능한 목록: ${lists.map(l => l.title).join(', ') || '기본 목록'}`,
      `사용 가능한 태그: ${tags.map(t => '#' + t.name).join(', ') || '없음'}`,
      `기본 예정일(날짜 언급 없는 단순 할 일일 때만 참고): ${defaults.defaultDate || '없음'}`,
      refContextSection,
      '아래 사용자 입력을 분석해서 실행 가능한 할 일(task) 또는 일정(event) 목록 초안(JSON)으로 만들어 주세요.',
      '- 여러 할 일이 섞여 있으면 각각 분리하세요.',
      ...EVENT_PROMPT_RULES,
      '- [중요 · 기존 프로젝트/카테고리 연결 규칙] 사용자가 위 "[사용 가능한 기존 프로젝트]" 중 하나(예: "2026년 100권읽기")와 그 안의 카테고리(예: "세계문학")에 넣어달라고 요청하면, targetProjectId와 targetNodeId에 해당 프로젝트의 정확한 id와 카테고리 id를 넣어 주세요. 언급이 없으면 둘 다 빈 문자열("")로 두세요.',
      '- [중요 · 기존 태그·목록 항목에서 추천/선택 규칙] 위 "[참고용 기존 항목]"이 제공되었고 사용자가 그 중에서 작품·할 일·항목을 골라달라거나 추천해 달라고 요청하면, 절대 "가장 먼저 볼 영화 추천", "작품 고르기" 같은 막연한 메타 할 일을 만들지 마세요! 반드시 참고용 기존 항목 목록 안에 있는 **실제 제목을 직접 선택**해서 할 일 제목(title)에 적고(예: "🎬 인터스텔라 보기"), 추천 이유와 다른 후보 1~2개는 summary 필드에 짧게 정리해 주세요.',
      '- [중요 · 추천 및 아이디어 적극 제안 규칙] 사용자가 책·영화·장소 추천, 가볼 만한 곳, 맛집, 코스, 아이디어, 계획 짜기 등을 요청하거나 "찾아서 넣어달라"고 하면 절대 "추천 도서 검색하기", "가볼 만한 곳 검색하기", "정보 조사하기" 같은 막연한 메타 할 일을 만들지 마세요! 대신 AI가 알고 있는 실제 작품(제목·저자)·장소·코스·활동·준비물 아이디어를 직접 제목(title)에 구체적으로 적어서 제안하세요.',
      '  * 예: "세계문학 추천책 5권" → "이방인 (알베르 카뮈)", "죄와 벌 (표도르 도스토옙스키)" 등 실제 도서명과 저자',
      '  * 예: "포항 비학산 자연휴양림 2박3일 여행, 근처 가볼 만한 곳 찾아서 일정별로 넣어줘" → "1일차: 비학산 자연휴양림 체크인 및 산책", "2일차: 보경사·내연산 12폭포 트레킹", "2일차: 영일대해수욕장·스페이스워크 야경", "3일차: 죽도시장 장보기 및 귀가" 처럼 실제 장소·코스명을 넣어 작성하세요.',
      '  * 실제 장소나 정보를 추천할 때는 지역·동선·계절(월)을 고려해 현실적이고 검증된 대표적인 곳을 고르세요.',
      '  * 추천 이유나 간단한 동선 팁(예: 거리/이동 팁, 예약 주의사항)은 summary 필드에 짧게 정리해 주세요.',
      '- 큰 업무나 프로젝트·여행·행사 준비성 입력이면 준비 → 실행 → 마무리 순서로 2~10개의 구체적인 세부 단계로 쪼개어 제안하세요.',
      '- [다일 여행·일정 배정 규칙] 사용자가 특정 시작일과 기간(예: "12월 25일부터 2박 3일", "3일간 일정")을 언급하면, 각 일차별 할 일(task) 항목의 date를 실제 여행/행사 날짜(예: 1일차=12-25, 2일차=12-26, 3일차=12-27)에 정확히 배정하세요. 준비물 챙기기·예약 확인 같은 사전 준비 항목만 시작일 이전(오늘~출발 전날)에 배정하세요.',
      '- [중요 날짜 분산 규칙 · 할 일(task) 전용] 큰 목표나 준비 과정에 특정 시점(예: "1월 중", "다음 달", "연말까지", "2월 발표" 등)이 언급되면, 할 일(task) 항목의 모든 date에 오늘 날짜를 넣지 말고 오늘 날짜부터 목표 시점 직전까지의 기간에 단계별·우선순위에 맞게 날짜(date)를 현실적으로 분산 배정하세요(event의 날짜는 원문에 적힌 날짜 그대로 두세요):',
      '  * 1단계(예약·핵심 확인 등 급한 일): 오늘~3일 이내',
      '  * 2단계(사전 신청·보험·서류 등): 1주일 이내',
      '  * 3단계(세부 계획·물품 구매 등): 목표 시점 1~2주 전',
      '  * 4단계(최종 점검·마무리): 목표 시점 직전',
      '  * 각 단계의 date는 반드시 YYYY-MM-DD 형식으로 흐름에 맞게 순차적으로 다른 날짜를 배정하세요.',
      '- 목표 시점이나 날짜 언급이 전혀 없는 단발성 할 일인 경우에만 위 기본 예정일(또는 "")을 사용하세요.',
      '- [할 일(task) 전용 · 시각] task의 time은 사용자가 입력 문장에 구체적인 시각(예: "오후 3시", "14:30", "아침 9시")을 직접 명시한 경우에만 24시간제 HH:MM 형식(예: "15:00", "14:30", "09:00")으로 채우세요. 시간이 명시되지 않았으면 반드시 빈 문자열("")로 두고 임의로 시간을 추측하지 마세요. (event의 startTime·endTime은 위 일정 규칙을 따르세요.)',
      ...TASK_REPEAT_RULES,
      '- [할 일(task) 전용 · 목록] listTitle은 위 "사용 가능한 목록" 중 가장 어울리는 이름 하나를 고르세요(일정에는 넣지 마세요).',
      '- [할 일(task) 전용 · 태그] tagNames는 위 "사용 가능한 태그" 중 어울리는 것만 이름(# 제외)으로 고르세요(없으면 []). 일정에는 넣지 마세요.',
      ...DRAFT_SHARED_RULES,
      '',
      `사용자 입력: """${text}"""`
    ].join('\n');

    const loader = showLoadingModal('✨ AI가 일정을 정리하고 있어요', '목록과 태그에 맞춰 실행 단계를 구성 중입니다…');
    try{
      const { data } = await runGemini({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.55,
          responseMimeType: 'application/json',
          responseSchema: buildDraftResponseSchema(true)
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      const items = Array.isArray(parsed?.items)
        ? parsed.items.filter(it => it && String(it.title || it.name || it.task || '').trim())
        : [];
      if(!items.length){
        ctx.showNotice('추출할 할 일을 찾지 못했어요. 조금 더 구체적으로 입력해 보세요.');
        return;
      }
      const aiProjId = String(parsed?.targetProjectId || '').trim();
      const aiNodeId = String(parsed?.targetNodeId || '').trim();
      const validProj = activeProjs.find(p => p.id === aiProjId) || activeProjs.find(p => p.id === fallbackProjId) || null;
      let validNodeId = '';
      if(validProj){
        const pNodes = Array.isArray(validProj.nodes) ? validProj.nodes : [];
        if(aiNodeId && pNodes.some(n => n && n.id === aiNodeId && n.type !== 'task')) validNodeId = aiNodeId;
        else if(fallbackNodeId && pNodes.some(n => n && n.id === fallbackNodeId && n.type !== 'task')) validNodeId = fallbackNodeId;
      }
      openDraftApprovalModal(items, parsed?.summary || '', defaults, text, {
        projectId: validProj ? validProj.id : '',
        nodeId: validNodeId
      });
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || 'AI 분석 중 오류가 발생했어요.');
    }
  }

  function openDraftApprovalModal(rawItems, summary, defaults = {}, originalInput = '', projectHint = {}){
    const ctx = getCtx();
    const lists = ctx.googleTaskLists || [{ id: '__default__', title: '기본 목록', isDefault: true }];
    const tags = ctx.userTags || [];
    const defaultList = lists.find(l => l.id === defaults.defaultListId) || lists.find(l => l.isDefault) || lists[0];
    const validRepeatRe = /^(daily|weekly|monthly|yearly|weekdays:[0-6,]+|monthly_day:\d{1,2}|after:\d+[dwmy]|every:\d+[dwmy]|every_wd:\d+:[0-6,]+|nth_wd:\d+:(-1|[1-5]):[0-6]|every_md:\d+:\d{1,2})$/;

    const normKey = s => String(s || '').replace(/[\s#]+/g, '').toLowerCase();
    const matchList = (it) => {
      if(it.listId){
        const byId = lists.find(l => l.id === it.listId);
        if(byId) return byId;
      }
      const raw = String(it.listTitle || it.list || '').trim();
      if(raw){
        const exact = lists.find(l => l.title === raw);
        if(exact) return exact;
        const nr = normKey(raw);
        const byNorm = lists.find(l => normKey(l.title) === nr);
        if(byNorm) return byNorm;
        const bySub = lists.find(l => {
          const nl = normKey(l.title);
          return nl && nr && (nr.includes(nl) || nl.includes(nr));
        });
        if(bySub) return bySub;
      }
      return defaultList;
    };
    const matchTagIds = (it) => {
      const rawTags = Array.isArray(it.tagNames) ? it.tagNames : (Array.isArray(it.tags) ? it.tags : []);
      const ids = [];
      for(const n of rawTags){
        const raw = String(n || '').replace(/^#+/, '').trim();
        if(!raw) continue;
        const nr = normKey(raw);
        const found = tags.find(tg => tg.name === raw || tg.id === raw)
          || tags.find(tg => normKey(tg.name) === nr)
          || tags.find(tg => {
            const nt = normKey(tg.name);
            return nt && nr && (nr.includes(nt) || nt.includes(nr));
          });
        if(found && !ids.includes(found.id)) ids.push(found.id);
      }
      return ids;
    };

    const todayKey = () => {
      const n = ctx.now ? new Date(ctx.now) : new Date();
      return ctx.dayKey ? ctx.dayKey(n) : (n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'));
    };
    let lastInputText = String(originalInput || '');

    const normalizeDraftItem = (it, uid, opts = {}) => {
      const rawType = String(it.type || it.kind || it.eventType || '').trim().toLowerCase();
      const taskTyped = rawType === 'task' || rawType === '할일' || rawType === 'todo';
      const eventTyped = rawType === 'event' || rawType === '일정' || rawType === 'calendar';
      const nonEmptyStr = v => (typeof v === 'string' ? v.trim() : '');
      const hasEventFields = Boolean(nonEmptyStr(it.startDate) || nonEmptyStr(it.endDate) || nonEmptyStr(it.startTime) || nonEmptyStr(it.endTime) || nonEmptyStr(it.category)
        || typeof it.allDay === 'boolean' || typeof it.isAllDay === 'boolean');
      const eventIntent = opts.eventIntent !== undefined ? opts.eventIntent : detectEventIntent(lastInputText);
      const intentOverride = opts.intentOverride !== undefined ? opts.intentOverride : (eventIntent && !itemHasTaskOnlyFields(it));
      const title = String(it.title || it.name || it.task || '').trim();

      // v488: 기간 인식 안전망 — AI가 type=task로 돌려줬거나 endDate를 빠뜨려도 날짜 필드·제목·메모·요약·입력문의 기간 표기에서 시작일~종료일을 복원합니다.
      const today = todayKey();
      const explicitStart = validYmd(it.startDate) || validYmd(it.date) || validYmd(it.dueDate);
      const explicitEnd = validYmd(it.endDate);
      const hasExplicitPeriod = Boolean(explicitStart && explicitEnd && explicitEnd > explicitStart);
      // 문서 제목·요약의 "2027년도" 같은 연도 힌트 (연도 없는 표 날짜 "2.16(화) ~ 2.23.(화)"에 적용)
      const hintText = [summary, title, lastInputText, it.memo, it.description, it.location].filter(x => typeof x === 'string').join(' ');
      const yearHintMatch = /(20\d{2})\s*년/.exec(hintText);
      const yearHint = yearHintMatch ? Number(yearHintMatch[1]) : 0;
      const preferYear = explicitStart ? Number(explicitStart.slice(0, 4)) : yearHint;
      const rangeFrom = (src) => (typeof src === 'string' && src.trim()) ? inferEventRangeFromText(src, today, preferYear) : null;
      // v490: 세부일정·시간표(A)의 개별 시각 행 보호 — 시각이 있는 일정은 문서 요약(summary)·요청문(lastInputText)의
      // 전체 기간("일시: 2026. 10. 14.(수) ~ 2026. 10. 15.(목)")을 끌어와 endDate를 여러 날로 늘리지 않습니다.
      const hasClockHint = Boolean(normalizeTime24(it.startTime || '') || normalizeTime24(it.endTime || '') || normalizeTime24(it.time || ''));
      const isTimedRow = hasClockHint || it.allDay === false || it.isAllDay === false;
      const dateRange = rangeFrom(it.startDate) || rangeFrom(it.date) || rangeFrom(it.dueDate) || rangeFrom(it.endDate);
      const textRange = rangeFrom(it.title) || rangeFrom(it.memo) || rangeFrom(it.description);
      const rangePeriod = Boolean((dateRange && dateRange.end > dateRange.start) || ((!taskTyped || eventIntent) && textRange && textRange.end > textRange.start));
      const isEvent = eventTyped || hasExplicitPeriod || rangePeriod || (eventIntent && (opts.overrideAll || intentOverride)) || (!taskTyped && hasEventFields);
      if(isEvent){
        let startDate = explicitStart;
        let endDate = explicitEnd;
        let matchedRange = null;
        const rangeSources = [it.startDate, it.endDate, it.date, it.dueDate, it.title, it.memo, it.description];
        if(!isTimedRow) rangeSources.push(summary, lastInputText);
        for(const src of rangeSources){
          const r = rangeFrom(src);
          if(!r || r.end <= r.start) continue;
          if(explicitStart){
            if(r.start === explicitStart){ matchedRange = r; break; }
          }else{
            matchedRange = r; break;
          }
        }
        if(!startDate && matchedRange) startDate = matchedRange.start;
        if(!startDate) startDate = validYmd(defaults.defaultDate) || today;
        if(matchedRange && matchedRange.start === startDate && (!endDate || endDate <= startDate)) endDate = matchedRange.end;
        if(!endDate || endDate < startDate) endDate = startDate;
        const multiDay = endDate > startDate;
        // v489: 시각 계산 — multi-day 일정은 AI가 명시적으로 allDay=false를 준 경우에만 time을 startTime 대신 사용(가짜 task time 무시 유지)
        const taskTime = normalizeTime24(it.time || '');
        let startTime = normalizeTime24(it.startTime || '');
        if(!startTime && (!multiDay || it.allDay === false)) startTime = taskTime;
        let endTime = normalizeTime24(it.endTime || '');
        let allDay;
        if(typeof it.allDay === 'boolean') allDay = it.allDay;
        else if(typeof it.isAllDay === 'boolean') allDay = it.isAllDay;
        else if(typeof it.allDay === 'string') allDay = /^(true|1|yes|종일)$/i.test(it.allDay.trim());
        else allDay = !startTime;
        let timeAdjusted = false;
        if(allDay){
          startTime = ''; endTime = '';
        }else if(!startTime){
          allDay = true; endTime = '';
        }else if(!endTime){
          endTime = addOneHourTime(startTime);
        }else if(endTime <= startTime && !multiDay){
          // 같은 날 종료 시간이 시작보다 빠르면 1시간 뒤로 조정(최대 23:59)하고 미리보기에 안내를 띄웁니다.
          endTime = addOneHourTime(startTime);
          timeAdjusted = true;
        }
        const calType = normalizeEventCategory(it.category || it.calType || it.calendar || it.eventCategory || '', lastInputText, title);
        const memoRaw = it.memo || it.description || it.notes || it.agenda || it.detail || it.details || it.remarks || '';
        const ml = normalizeMemoLocation(memoRaw, it.location || '');
        const memo = ml.memo;
        const location = ml.location;
        const description = composeEventDescription(memo, location);
        const evRepeat = normalizeEventRepeat(it.repeat);
        const remindRule = normalizeRemindRule(it.remindOffset, { allDay, defaultOffset: 15 });
        return {
          uid,
          checked: true,
          kind: 'event',
          title,
          startDate,
          endDate,
          allDay,
          startTime,
          endTime,
          calType,
          description,
          memo,
          location,
          repeat: evRepeat,
          remindOffset: remindRule.offset,
          remindClamped: remindRule.clamped,
          timeAdjusted,
          date: '',
          time: '',
          listId: '',
          tagIds: [],
          locationQuery: ''
        };
      }
      const matchedList = matchList(it);
      const matchedTagIds = matchTagIds(it);
      const rawDate = String(it.date || it.dueDate || '').trim();
      const rawRepeat = String(it.repeat || '').trim();
      const validRepeat = validRepeatRe.test(rawRepeat) ? rawRepeat : '';
      const taskRemind = normalizeRemindRule(it.remindOffset, { allDay: false, defaultOffset: 0 });
      return {
        uid,
        checked: true,
        kind: 'task',
        title,
        date: validYmd(rawDate) || (defaults.defaultDate || ''),
        time: normalizeTime24(it.time || ''),
        repeat: validRepeat,
        listId: matchedList ? matchedList.id : '',
        tagIds: matchedTagIds.length ? matchedTagIds : (defaults.defaultTagId ? [defaults.defaultTagId] : []),
        locationQuery: String(it.locationQuery || '').trim(),
        startDate: '',
        endDate: '',
        allDay: false,
        startTime: '',
        endTime: '',
        calType: 'personal',
        description: '',
        memo: '',
        location: '',
        remindOffset: taskRemind.offset,
        remindClamped: taskRemind.clamped,
        timeAdjusted: false
      };
    };

    let drafts = [];
    let nextUid = 0;
    const buildDraftsFromItems = (items) => {
      const eventIntent = detectEventIntent(lastInputText);
      const typeOf = it => String(it?.type || it?.kind || it?.eventType || '').trim().toLowerCase();
      const isTaskType = t => t === 'task' || t === '할일' || t === 'todo';
      const isEventType = t => t === 'event' || t === '일정' || t === 'calendar';
      const anyEventTyped = items.some(it => isEventType(typeOf(it)));
      // v488: 사용자가 "일정으로 등록"이라고 했는데 PDF/표 항목을 AI가 전부 할 일(task)로만 돌려준 경우(listTitle·tagNames가 채워져 있어도) 전부 일정으로 보정
      const allTaskLike = items.length > 0 && !anyEventTyped && items.every(it => { const t = typeOf(it); return t === '' || isTaskType(t); });
      const intentOverride = eventIntent && (!items.some(itemHasTaskOnlyFields) || allTaskLike);
      const overrideAll = eventIntent && (items.length === 1 || allTaskLike);
      return items.map((it, idx) => normalizeDraftItem(it, 'd_' + (nextUid++), { eventIntent, intentOverride, overrideAll }));
    };
    drafts = buildDraftsFromItems(rawItems);
    let curSummary = String(summary || '').trim();
    let isRefining = false;

    const calcMidDate = (a, b) => {
      const okA = /^\d{4}-\d{2}-\d{2}$/.test(a || '');
      const okB = /^\d{4}-\d{2}-\d{2}$/.test(b || '');
      if(okA && okB){
        const ta = Date.parse(a + 'T12:00:00Z');
        const tb = Date.parse(b + 'T12:00:00Z');
        if(Number.isFinite(ta) && Number.isFinite(tb)){
          const diffDays = Math.round((tb - ta) / 86400000);
          if(diffDays >= 2){
            const mid = new Date(ta + Math.floor(diffDays / 2) * 86400000);
            return mid.toISOString().slice(0, 10);
          }
        }
        return a;
      }
      return okA ? a : (okB ? b : (defaults.defaultDate || ''));
    };

    const back = document.createElement('div');
    back.className = 'modal-back ai-modal-back';
    const countChecked = () => {
      const chosen = drafts.filter(d => d.checked && d.title.trim());
      const taskCnt = chosen.filter(d => d.kind !== 'event').length;
      const eventCnt = chosen.filter(d => d.kind === 'event').length;
      return { taskCnt, eventCnt, checkedCnt: taskCnt + eventCnt };
    };
    const updateCommitBtn = () => {
      const { taskCnt, eventCnt, checkedCnt } = countChecked();
      const head = back.querySelector('.ai-modal-head h2');
      if(head) head.textContent = (eventCnt > 0 && taskCnt > 0)
        ? `✨ AI 초안 · 할 일 ${taskCnt} · 일정 ${eventCnt}`
        : (eventCnt > 0 ? `✨ AI 일정 초안 (${eventCnt}개 선택)` : `✨ AI 할 일 초안 (${checkedCnt}개 선택)`);
      const commitBtn = back.querySelector('#aiDraftCommitBtn');
      if(commitBtn){
        commitBtn.textContent = `선택 항목 등록 (${checkedCnt})`;
        commitBtn.disabled = !checkedCnt || isRefining;
      }
      const projBtn = back.querySelector('#aiDraftProjBtn');
      if(projBtn) projBtn.disabled = !taskCnt || isRefining;
    };

    const runRefine = async (instruction) => {
      const q = String(instruction || '').trim();
      if(!q || isRefining) return;
      if(!getApiKey()){
        ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
        return;
      }
      isRefining = true;
      renderModal();
      const todayStr = ctx.dayKey(ctx.now || new Date());
      const currentSnapshot = drafts.map(d => d.kind === 'event' ? ({
        type: 'event',
        title: d.title,
        date: d.startDate,
        startDate: d.startDate,
        endDate: d.endDate,
        startTime: d.startTime,
        endTime: d.endTime,
        allDay: d.allDay,
        category: d.calType === 'work' ? '업무' : '개인',
        memo: d.memo || '',
        location: d.location || '',
        repeat: d.repeat || '',
        remindOffset: d.allDay ? '' : String(d.remindOffset ?? 15)
      }) : ({
        type: 'task',
        title: d.title,
        date: d.date,
        time: d.time,
        repeat: d.repeat,
        listTitle: (lists.find(l => l.id === d.listId)?.title) || '',
        tagNames: (d.tagIds || []).map(id => tags.find(tg => tg.id === id)?.name).filter(Boolean),
        locationQuery: d.locationQuery || '',
        remindOffset: d.remindOffset ? String(d.remindOffset) : ''
      }));
      const prompt = [
        `오늘 날짜: ${todayStr}`,
        `사용 가능한 목록: ${lists.map(l => l.title).join(', ') || '기본 목록'}`,
        `사용 가능한 태그: ${tags.map(t => '#' + t.name).join(', ') || '없음'}`,
        originalInput ? `원래 사용자 요청: """${originalInput}"""` : '',
        `현재 초안 JSON: ${JSON.stringify({ summary: curSummary, items: currentSnapshot })}`,
        '',
        `사용자의 추가 수정 지시: """${q}"""`,
        '',
        '위 현재 초안을 바탕으로 사용자의 추가 지시를 반영해 수정된 전체 초안 JSON을 반환하세요.',
        '- 수정하지 말라고 한 항목은 최대한 유지하세요.',
        '- 각 항목의 type(task/event)을 유지하세요. 사용자가 일정으로 바꿔달라고 하면 type을 "event"로 바꿔 일정 필드(startDate, endDate, startTime, endTime, allDay, category, memo, location, repeat, remindOffset)를 채우고, 할 일로 바꿔달라고 하면 type을 "task"로 바꾸세요.',
        '- [중요 · 초안 필드 보존] 지시받지 않은 항목은 title·type은 물론 startDate·endDate·startTime·endTime·allDay·category·memo·location·repeat·remindOffset(task는 date·time·repeat·listTitle·tagNames·locationQuery)를 그대로 유지하세요. memo의 줄바꿈과 내용을 합치거나 지우지 마세요. 현재 초안의 memo에는 📍 장소 줄이 이미 분리되어 있으니 memo에 다시 넣지 마세요.',
        ...EVENT_PROMPT_RULES,
        ...TASK_REPEAT_RULES,
        ...DRAFT_SHARED_RULES,
        '- 장소 추천/추가 요청 시 막연한 "검색하기" 대신 실제 장소·코스·준비물을 구체적으로 넣으세요. task는 locationQuery(검색용 짧은 장소명), event는 location에 적으세요.',
        '- 날짜는 YYYY-MM-DD, 시각은 24시간제 HH:MM 형식을 유지하세요. 사용자가 시간 배정을 요청하지 않았으면 기존 시각을 바꾸지 말고, event는 시각이 없으면 종일(allDay=true)을 유지하며 가짜 시각을 넣지 마세요. 시간 배정을 요청받은 task의 time만 비어 있을 때 분산 배정하세요.',
        '- [할 일(task) 전용] listTitle과 tagNames는 위 사용 가능한 목록·태그 중 가장 잘 맞는 항목을 정확히 선택하세요. event에는 넣지 마세요.',
        '- 변경 요약과 팁을 summary에 짧게 적어 주세요.'
      ].filter(Boolean).join('\n');
      try{
        const { data } = await runGemini({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5,
            responseMimeType: 'application/json',
            responseSchema: buildDraftResponseSchema(false)
          }
        });
        const parsed = extractJson(data);
        const items = Array.isArray(parsed?.items)
          ? parsed.items.filter(it => it && String(it.title || it.name || it.task || '').trim())
          : [];
        if(!items.length){
          ctx.showNotice('수정 결과를 만들지 못했어요. 다시 시도해 주세요.');
        } else {
          lastInputText = [originalInput, q].filter(Boolean).join(' ');
          drafts = buildDraftsFromItems(items);
          curSummary = String(parsed?.summary || curSummary).trim();
          ctx.showNotice('추가 지시를 반영해 초안을 수정했어요.');
        }
      }catch(err){
        ctx.showNotice(err?.message || '초안 수정 중 오류가 발생했어요.');
      }finally{
        isRefining = false;
        renderModal();
      }
    };

    const EV_REPEAT_LABELS = { weekly: '매주', monthly: '매월', yearly: '매년(양력)', lunar_yearly: '매년(음력)' };
    const remindLabel = (off) => { const n = Number(off) || 0; return n === 0 ? '정각' : (n + '분 전'); };
    const eventSummaryText = (d) => {
      const parts = ['📅 ' + d.startDate + ((d.endDate && d.endDate > d.startDate) ? (' ~ ' + d.endDate) : '')];
      parts.push(d.allDay ? '종일' : ((d.startTime || '--:--') + ' ~ ' + (d.endTime || '--:--')));
      parts.push((d.calType === 'work' ? '업무' : '개인') + '일정');
      if(d.repeat && EV_REPEAT_LABELS[d.repeat]) parts.push('↻ ' + EV_REPEAT_LABELS[d.repeat]);
      if(!d.allDay) parts.push('🔔 ' + remindLabel(d.remindOffset ?? 15));
      if(d.location) parts.push('📍 ' + d.location);
      return parts.join(' · ');
    };
    const convertDraftKind = (d, kind) => {
      if(!d) return;
      if(kind === 'event'){
        if(d.kind === 'event') return;
        d.kind = 'event';
        d.startDate = validYmd(d.date) || todayKey();
        d.endDate = d.startDate;
        d.startTime = d.time || '';
        d.endTime = d.time ? addOneHourTime(d.time) : '';
        d.allDay = !d.time;
        if(d.calType !== 'work') d.calType = normalizeEventCategory('', lastInputText, d.title);
        d.memo = '';
        d.location = d.locationQuery || '';
        d.description = composeEventDescription(d.memo, d.location);
        d.repeat = normalizeEventRepeat(d.repeat);
        d.remindOffset = d.allDay ? 0 : ((d.remindOffset === 15 || d.remindOffset === 30) ? d.remindOffset : 15);
        d.remindClamped = false;
        d.timeAdjusted = false;
        d.date = ''; d.time = ''; d.listId = ''; d.tagIds = []; d.locationQuery = '';
      }else{
        if(d.kind !== 'event') return;
        d.kind = 'task';
        d.date = validYmd(d.startDate) || '';
        d.time = d.allDay ? '' : (d.startTime || '');
        d.repeat = validRepeatRe.test(d.repeat || '') ? d.repeat : '';
        d.listId = defaultList ? defaultList.id : '';
        d.tagIds = defaults.defaultTagId ? [defaults.defaultTagId] : [];
        d.locationQuery = d.location || '';
        d.remindOffset = (d.remindOffset === 15 || d.remindOffset === 30) ? d.remindOffset : 0;
        d.remindClamped = false;
        d.timeAdjusted = false;
        d.startDate = ''; d.endDate = ''; d.allDay = false; d.startTime = ''; d.endTime = ''; d.description = ''; d.memo = ''; d.location = '';
      }
    };

    const renderModal = (focusIdx = -1) => {
      const prevWrap = back.querySelector('.ai-draft-list-wrap');
      const prevScrollTop = prevWrap ? prevWrap.scrollTop : 0;
      const { taskCnt, eventCnt, checkedCnt } = countChecked();
      const rowsHtml = drafts.map((d, idx) => {
        const listOpts = lists.map(l => `<option value="${ctx.esc(l.id)}"${d.listId === l.id ? ' selected' : ''}>${ctx.esc(l.title)}</option>`).join('');
        const tagPills = tags.map(tg => {
          const on = d.tagIds.includes(tg.id);
          return `<button type="button" class="ai-tag-pill${on ? ' active' : ''}" data-draft-tag="${idx}" data-tag-id="${ctx.esc(tg.id)}">#${ctx.esc(tg.name)}</button>`;
        }).join('');
        const repLbl = d.repeat && ctx.repeatLabel ? ctx.repeatLabel({ repeat: d.repeat }) : (d.repeat ? ('↻ ' + d.repeat) : '');
        const mapHtml = d.locationQuery
          ? `<a class="ai-draft-map-link" href="https://map.naver.com/p/search/${encodeURIComponent(d.locationQuery)}" target="_blank" rel="noopener noreferrer" title="${ctx.esc(d.locationQuery)} 지도에서 검색">📍 지도</a>`
          : '';
        const insertHtml = (idx < drafts.length - 1)
          ? `<div class="ai-draft-insert-row"><button type="button" class="ai-draft-insert-btn" data-draft-insert="${idx + 1}" title="두 항목 사이에 새 할 일 추가">+ 사이에 할 일 추가</button></div>`
          : '';
        const isEv = d.kind === 'event';
        const evSummary = isEv ? eventSummaryText(d) : '';
        const remindOptsHtml = (cur) => [[0, '🔔 정각'], [15, '🔔 15분 전'], [30, '🔔 30분 전']]
          .map(([v, lbl]) => `<option value="${v}"${Number(cur) === v ? ' selected' : ''}>${lbl}</option>`).join('');
        const evRepeatOptsHtml = (cur) => [['', '↻ 반복 없음'], ['weekly', '↻ 매주'], ['monthly', '↻ 매월'], ['yearly', '↻ 매년(양력)'], ['lunar_yearly', '↻ 매년(음력)']]
          .map(([v, lbl]) => `<option value="${v}"${(cur || '') === v ? ' selected' : ''}>${lbl}</option>`).join('');
        const kindRowHtml = `<div class="ai-draft-kind-row">
            <div class="ai-kind-seg" role="group" aria-label="항목 종류">
              <button type="button" class="ai-kind-btn${isEv ? '' : ' active'}" data-draft-kind="${idx}" data-kind="task" aria-pressed="${isEv ? 'false' : 'true'}">✓ 할 일</button>
              <button type="button" class="ai-kind-btn event${isEv ? ' active' : ''}" data-draft-kind="${idx}" data-kind="event" aria-pressed="${isEv ? 'true' : 'false'}">📅 일정</button>
            </div>
            ${isEv ? `<span class="ai-draft-kind-badge event ${d.calType === 'work' ? 'work' : 'personal'}">일정 · ${d.calType === 'work' ? '업무' : '개인'}</span>` : '<span class="ai-draft-kind-badge task">할 일</span>'}
          </div>`;
        const bodyHtml = isEv
          ? `<div class="ai-event-summary" data-event-summary="${idx}">${ctx.esc(evSummary)}</div>
          <div class="ai-draft-meta ai-event-dates">
            <input type="date" class="ai-draft-date" data-draft-start="${idx}" value="${ctx.esc(d.startDate)}" aria-label="시작일">
            <input type="date" class="ai-draft-date" data-draft-end="${idx}" value="${ctx.esc(d.endDate || d.startDate)}" min="${ctx.esc(d.startDate)}" aria-label="종료일">
          </div>
          <div class="ai-draft-meta-row2 ai-event-cat-row">
            <button type="button" class="ai-ev-cat-btn work${d.calType === 'work' ? ' active' : ''}" data-draft-cat="${idx}" data-cat="work"><span class="cal-dot work"></span>업무</button>
            <button type="button" class="ai-ev-cat-btn personal${d.calType === 'personal' ? ' active' : ''}" data-draft-cat="${idx}" data-cat="personal"><span class="cal-dot personal"></span>개인</button>
            <label class="ai-ev-allday"><input type="checkbox" data-draft-allday="${idx}"${d.allDay ? ' checked' : ''}> <span>종일</span></label>
          </div>
          <div class="ai-draft-meta ai-event-times"${d.allDay ? ' style="display:none"' : ''}>
            <input type="text" class="ai-draft-time" data-draft-stime="${idx}" inputmode="numeric" maxlength="5" placeholder="시작 14:00" autocomplete="off" aria-label="시작 시간" value="${ctx.esc(d.startTime || '')}">
            <input type="text" class="ai-draft-time" data-draft-etime="${idx}" inputmode="numeric" maxlength="5" placeholder="종료 16:00" autocomplete="off" aria-label="종료 시간" value="${ctx.esc(d.endTime || '')}">
          </div>
          <div class="ai-ev-hint" data-event-timehint="${idx}"${d.timeAdjusted ? '' : ' style="display:none"'}>⚠ 종료 시간이 시작보다 빨라 1시간 뒤로 맞췄어요. 필요하면 직접 고쳐 주세요.</div>
          <div class="ai-draft-meta-row2 ai-event-opt-row">
            <select class="ai-draft-remind" data-draft-remind="${idx}" aria-label="미리 알림"${d.allDay ? ' style="display:none"' : ''}>${remindOptsHtml(d.remindOffset ?? 15)}</select>
            <select class="ai-draft-ev-repeat" data-draft-ev-repeat="${idx}" aria-label="일정 반복">${evRepeatOptsHtml(d.repeat)}</select>
          </div>
          <div class="ai-ev-hint" data-event-remindhint="${idx}"${(d.remindClamped && !d.allDay) ? '' : ' style="display:none"'}>🔔 이 앱은 최대 30분 전 알림까지만 지원해요. 가장 가까운 값으로 맞췄어요.</div>
          <div class="ai-draft-meta-row2 ai-event-memo-row">
            <textarea class="ai-draft-memo" data-draft-memo="${idx}" rows="${Math.min(6, Math.max(2, String(d.memo || '').split('\n').length))}" placeholder="설명·메모 (주요안건 등 · 여러 줄 가능)" aria-label="일정 설명·메모">${ctx.esc(d.memo || '')}</textarea>
          </div>
          <div class="ai-draft-meta-row2 ai-event-loc-row">
            <span class="ai-ev-opt-ico" aria-hidden="true">📍</span>
            <input type="text" class="ai-draft-loc" data-draft-loc="${idx}" value="${ctx.esc(d.location || '')}" placeholder="장소 (없으면 비움)" aria-label="일정 장소" autocomplete="off">
          </div>`
          : `<div class="ai-draft-meta">
            <input type="date" class="ai-draft-date" data-draft-date="${idx}" value="${ctx.esc(d.date)}">
            <input type="text" class="ai-draft-time" data-draft-time="${idx}" inputmode="numeric" maxlength="5" placeholder="24시간 (예: 1430)" autocomplete="off" aria-label="시간 (24시간제)" value="${ctx.esc(d.time)}">
          </div>
          <div class="ai-draft-meta-row2">
            <select class="ai-draft-list" data-draft-list="${idx}">${listOpts}</select>
            ${mapHtml}
            ${repLbl ? `<span class="ai-draft-rep-badge" title="${ctx.esc(repLbl)}">${ctx.esc(repLbl)}<button type="button" class="ai-draft-rep-clear" data-draft-rep-clear="${idx}" aria-label="반복 해제">×</button></span>` : ''}
          </div>
          <div class="ai-draft-meta-row2 ai-task-remind-row">
            <select class="ai-draft-remind" data-draft-remind="${idx}" aria-label="미리 알림">${remindOptsHtml(d.remindOffset ?? 0)}</select>
          </div>
          ${tags.length ? `<div class="ai-draft-tags">${tagPills}</div>` : ''}`;
        return `<div class="ai-draft-card ai-draft-${isEv ? 'event' : 'task'}${d.checked ? '' : ' unchecked'}">
          <div class="ai-draft-top">
            <input type="checkbox" class="ai-draft-chk" data-draft-chk="${idx}"${d.checked ? ' checked' : ''} aria-label="항목 선택">
            <input type="text" class="ai-draft-title" data-draft-title="${idx}" value="${ctx.esc(d.title)}" placeholder="${isEv ? '일정 제목' : '할 일 제목'}">
            ${d.isCustom ? `<button type="button" class="ai-draft-rm-btn" data-draft-rm="${idx}" aria-label="추가한 항목 삭제" title="항목 삭제">×</button>` : ''}
          </div>
          ${kindRowHtml}
          ${bodyHtml}
        </div>${insertHtml}`;
      }).join('');

      const activeProjsModal = (Array.isArray(ctx.projects) ? ctx.projects : []).filter(p => p && !p.archived);
      const hintProj = projectHint?.projectId ? activeProjsModal.find(p => p.id === projectHint.projectId) : null;
      const hintNode = (hintProj && projectHint?.nodeId)
        ? (Array.isArray(hintProj.nodes) ? hintProj.nodes : []).find(n => n && n.id === projectHint.nodeId && n.type !== 'task')
        : null;
      const projHintHtml = hintProj
        ? `<div class="ai-proj-hint-pill">📁 연결 대상: <b>${ctx.esc(hintProj.title)}</b>${hintNode ? ` › <b>${ctx.esc(hintNode.text)}</b>` : ''}</div>`
        : '';

      back.innerHTML = `<div class="modal ai-modal" role="dialog" aria-modal="true">
        <div class="ai-modal-head">
          <h2>${(eventCnt > 0 && taskCnt > 0) ? `✨ AI 초안 · 할 일 ${taskCnt} · 일정 ${eventCnt}` : (eventCnt > 0 ? `✨ AI 일정 초안 (${checkedCnt}개 선택)` : `✨ AI 할 일 초안 (${checkedCnt}개 선택)`)}</h2>
          <button type="button" class="day-popover-close" data-ai-close aria-label="닫기">×</button>
        </div>
        ${curSummary ? `<p class="ai-modal-sub">${ctx.esc(curSummary)}</p>` : '<p class="ai-modal-sub">등록할 항목을 검토하고 필요하면 수정하세요. 카드의 ✓ 할 일 / 📅 일정 버튼으로 종류를 바꿀 수 있어요.</p>'}
        ${projHintHtml}
        <div class="ai-draft-list-wrap">${rowsHtml}</div>
        <div class="ai-refine-bar">
          <input type="text" class="ai-refine-inp" id="aiRefineInp" placeholder="추가 지시 (예: 맛집 2곳 더, 하루씩 미루기...)"${isRefining ? ' disabled' : ''}>
          <button type="button" class="ai-refine-btn" id="aiRefineBtn"${isRefining ? ' disabled' : ''}>${isRefining ? '수정 중…' : '✨ 수정'}</button>
        </div>
        <div class="actions" style="margin-top:10px;justify-content:space-between">
          <button type="button" class="cancel ai-draft-proj-btn" id="aiDraftProjBtn"${(taskCnt && !isRefining) ? '' : ' disabled'} title="할 일 초안을 기존 프로젝트에 추가하거나 새 프로젝트로 생성">📁 프로젝트에 넣기</button>
          <div style="display:inline-flex;gap:8px">
            <button type="button" class="cancel" data-ai-close>취소</button>
            <button type="button" class="save" id="aiDraftCommitBtn"${(checkedCnt && !isRefining) ? '' : ' disabled'}>선택 항목 등록 (${checkedCnt})</button>
          </div>
        </div>
      </div>`;

      const nextWrap = back.querySelector('.ai-draft-list-wrap');
      if(nextWrap && prevScrollTop > 0) nextWrap.scrollTop = prevScrollTop;

      back.querySelectorAll('[data-ai-close]').forEach(b => b.onclick = () => back.remove());
      back.querySelectorAll('.ai-draft-map-link').forEach(a => {
        a.onclick = e => {
          const href = a.getAttribute('href') || '';
          if(href && window.HaruNative && typeof window.HaruNative.openExternalUrl === 'function'){
            e.preventDefault();
            e.stopPropagation();
            window.HaruNative.openExternalUrl(href);
          }
        };
      });
      back.querySelectorAll('[data-draft-chk]').forEach(el => {
        el.onchange = () => {
          drafts[Number(el.dataset.draftChk)].checked = el.checked;
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-title]').forEach(el => {
        el.oninput = () => {
          drafts[Number(el.dataset.draftTitle)].title = el.value;
          updateCommitBtn();
        };
      });
      back.querySelectorAll('[data-draft-date]').forEach(el => {
        el.onchange = () => { drafts[Number(el.dataset.draftDate)].date = el.value; };
      });
      const refreshEventSummary = (idx) => {
        const el = back.querySelector(`[data-event-summary="${idx}"]`);
        if(el && drafts[idx]) el.textContent = eventSummaryText(drafts[idx]);
        const th = back.querySelector(`[data-event-timehint="${idx}"]`);
        if(th && drafts[idx]) th.style.display = drafts[idx].timeAdjusted ? '' : 'none';
        const rh = back.querySelector(`[data-event-remindhint="${idx}"]`);
        if(rh && drafts[idx]) rh.style.display = (drafts[idx].remindClamped && !drafts[idx].allDay) ? '' : 'none';
      };
      back.querySelectorAll('[data-draft-kind]').forEach(btn => {
        btn.onclick = () => {
          convertDraftKind(drafts[Number(btn.dataset.draftKind)], btn.dataset.kind);
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-start]').forEach(el => {
        el.onchange = () => {
          const d = drafts[Number(el.dataset.draftStart)];
          const v = el.value;
          if(!d || !v) return;
          d.startDate = v;
          if(!d.endDate || d.endDate < d.startDate) d.endDate = d.startDate;
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-end]').forEach(el => {
        el.onchange = () => {
          const d = drafts[Number(el.dataset.draftEnd)];
          const v = el.value;
          if(!d) return;
          d.endDate = (v && v > d.startDate) ? v : d.startDate;
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-cat]').forEach(btn => {
        btn.onclick = () => {
          drafts[Number(btn.dataset.draftCat)].calType = btn.dataset.cat === 'work' ? 'work' : 'personal';
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-allday]').forEach(el => {
        el.onchange = () => {
          const d = drafts[Number(el.dataset.draftAllday)];
          if(!d) return;
          const wasAllDay = d.allDay;
          d.allDay = el.checked;
          if(d.allDay){ d.startTime = ''; d.endTime = ''; d.remindOffset = 0; d.timeAdjusted = false; d.remindClamped = false; }
          else if(wasAllDay && !d.remindOffset){ d.remindOffset = 15; }
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-memo]').forEach(el => {
        el.oninput = () => {
          const d = drafts[Number(el.dataset.draftMemo)];
          if(!d) return;
          d.memo = el.value;
          d.description = composeEventDescription(d.memo, d.location);
        };
      });
      back.querySelectorAll('[data-draft-loc]').forEach(el => {
        const idx = Number(el.dataset.draftLoc);
        el.oninput = () => {
          const d = drafts[idx];
          if(!d) return;
          d.location = cleanEventLocation(el.value);
          d.description = composeEventDescription(d.memo, d.location);
          refreshEventSummary(idx);
        };
      });
      back.querySelectorAll('[data-draft-remind]').forEach(el => {
        const idx = Number(el.dataset.draftRemind);
        el.onchange = () => {
          const d = drafts[idx];
          if(!d) return;
          d.remindOffset = normalizeRemindRule(el.value, { allDay: d.allDay, defaultOffset: d.kind === 'event' ? 15 : 0 }).offset;
          d.remindClamped = false;
          refreshEventSummary(idx);
        };
      });
      back.querySelectorAll('[data-draft-ev-repeat]').forEach(el => {
        const idx = Number(el.dataset.draftEvRepeat);
        el.onchange = () => {
          const d = drafts[idx];
          if(!d) return;
          d.repeat = normalizeEventRepeat(el.value);
          refreshEventSummary(idx);
        };
      });
      back.querySelectorAll('[data-draft-stime]').forEach(el => {
        const idx = Number(el.dataset.draftStime);
        el.oninput = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].startTime = ''; return; }
          const parsed = normalizeTime24(raw);
          if(parsed){ drafts[idx].startTime = parsed; refreshEventSummary(idx); }
        };
        el.onblur = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].startTime = ''; refreshEventSummary(idx); return; }
          const parsed = normalizeTime24(raw);
          if(parsed){
            el.value = parsed;
            drafts[idx].startTime = parsed;
            if(!drafts[idx].endTime || drafts[idx].endTime <= parsed){
              if(drafts[idx].endTime && drafts[idx].endTime <= parsed) drafts[idx].timeAdjusted = true;
              drafts[idx].endTime = addOneHourTime(parsed);
              renderModal();
            }else{
              drafts[idx].timeAdjusted = false;
              refreshEventSummary(idx);
            }
          }else{
            ctx.showNotice('시간은 24시간 숫자(예: 0930, 1430)로 입력해 주세요.');
          }
        };
        el.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); el.blur(); } };
      });
      back.querySelectorAll('[data-draft-etime]').forEach(el => {
        const idx = Number(el.dataset.draftEtime);
        el.oninput = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].endTime = ''; return; }
          const parsed = normalizeTime24(raw);
          if(parsed){ drafts[idx].endTime = parsed; refreshEventSummary(idx); }
        };
        el.onblur = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].endTime = drafts[idx].startTime ? addOneHourTime(drafts[idx].startTime) : ''; el.value = drafts[idx].endTime; refreshEventSummary(idx); return; }
          const parsed = normalizeTime24(raw);
          if(parsed){
            const st = drafts[idx].startTime || '';
            // 같은 날 종료가 시작보다 빠르면 1시간 뒤로 조정하고 힌트를 띄웁니다(기간 일정은 보존).
            const isMulti = drafts[idx].endDate && drafts[idx].endDate > drafts[idx].startDate;
            const fixed = (st && parsed <= st && !isMulti) ? addOneHourTime(st) : parsed;
            if(st && parsed <= st && !isMulti) drafts[idx].timeAdjusted = true;
            else drafts[idx].timeAdjusted = false;
            el.value = fixed;
            drafts[idx].endTime = fixed;
            refreshEventSummary(idx);
          }else{
            ctx.showNotice('시간은 24시간 숫자(예: 0930, 1430)로 입력해 주세요.');
          }
        };
        el.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); el.blur(); } };
      });
      back.querySelectorAll('[data-draft-time]').forEach(el => {
        const idx = Number(el.dataset.draftTime);
        el.oninput = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].time = ''; return; }
          const parsed = normalizeTime24(raw);
          if(parsed) drafts[idx].time = parsed;
        };
        el.onblur = () => {
          const raw = (el.value || '').trim();
          if(!raw){ drafts[idx].time = ''; return; }
          const parsed = normalizeTime24(raw);
          if(parsed){
            el.value = parsed;
            drafts[idx].time = parsed;
          } else {
            ctx.showNotice('시간은 24시간 숫자(예: 0930, 1430)로 입력해 주세요.');
          }
        };
        el.onkeydown = e => {
          if(e.key === 'Enter'){
            e.preventDefault();
            el.blur();
          }
        };
      });
      back.querySelectorAll('[data-draft-list]').forEach(el => {
        el.onchange = () => { drafts[Number(el.dataset.draftList)].listId = el.value; };
      });
      back.querySelectorAll('[data-draft-rep-clear]').forEach(btn => {
        btn.onclick = () => {
          drafts[Number(btn.dataset.draftRepClear)].repeat = '';
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-rm]').forEach(btn => {
        btn.onclick = () => {
          drafts.splice(Number(btn.dataset.draftRm), 1);
          renderModal();
        };
      });
      back.querySelectorAll('[data-draft-insert]').forEach(btn => {
        btn.onclick = () => {
          const insertIdx = Number(btn.dataset.draftInsert);
          const prev = drafts[insertIdx - 1];
          const next = drafts[insertIdx];
          drafts.splice(insertIdx, 0, {
            uid: 'd_' + (nextUid++),
            checked: true,
            isCustom: true,
            title: '',
            date: calcMidDate(prev?.date, next?.date),
            time: '',
            repeat: '',
            listId: prev?.listId || (defaultList ? defaultList.id : ''),
            tagIds: defaults.defaultTagId ? [defaults.defaultTagId] : [],
            locationQuery: '',
            kind: 'task',
            startDate: '', endDate: '', allDay: false, startTime: '', endTime: '', calType: 'personal', description: '',
            memo: '', location: '', remindOffset: 0, remindClamped: false, timeAdjusted: false
          });
          renderModal(insertIdx);
        };
      });
      back.querySelectorAll('[data-draft-tag]').forEach(btn => {
        btn.onclick = () => {
          const d = drafts[Number(btn.dataset.draftTag)];
          const tgId = btn.dataset.tagId;
          if(d.tagIds.includes(tgId)) d.tagIds = d.tagIds.filter(x => x !== tgId);
          else d.tagIds.push(tgId);
          renderModal();
        };
      });
      const refineInp = back.querySelector('#aiRefineInp');
      const refineBtn = back.querySelector('#aiRefineBtn');
      if(refineBtn && refineInp){
        refineBtn.onclick = () => runRefine(refineInp.value);
        refineInp.onkeydown = e => {
          if(e.key === 'Enter'){
            e.preventDefault();
            runRefine(refineInp.value);
          }
        };
      }
      const projBtn = back.querySelector('#aiDraftProjBtn');
      if(projBtn){
        projBtn.onclick = () => {
          const chosen = drafts.filter(d => d.checked && d.title.trim() && d.kind !== 'event');
          if(!chosen.length){ ctx.showNotice('일정은 프로젝트에 넣을 수 없어요. 할 일만 프로젝트에 넣을 수 있어요.'); return; }
          const activeList = (Array.isArray(ctx.projects) ? ctx.projects : []).filter(p => p && !p.archived);
          const canAddExisting = activeList.length > 0 && typeof ctx.addDraftsToExistingProject === 'function';
          const canCreateNew = typeof ctx.createProjectFromDrafts === 'function';
          if(!canAddExisting && !canCreateNew){
            ctx.showNotice('프로젝트 연동 기능을 불러오지 못했어요.');
            return;
          }
          let pMode = canAddExisting ? 'existing' : 'new';
          let selProjId = (projectHint?.projectId && activeList.some(p => p.id === projectHint.projectId))
            ? projectHint.projectId
            : (activeList[0]?.id || '');
          let selNodeId = projectHint?.nodeId || '';
          const suggest = String(originalInput || curSummary || chosen[0]?.title || '새 AI 프로젝트')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 28);

          const pBack = document.createElement('div');
          pBack.className = 'modal-back ai-modal-back';
          pBack.style.zIndex = '105';

          const buildNodeOptionsHtml = (projId, curNodeId) => {
            const p = activeList.find(x => x.id === projId);
            const catNodes = (p && Array.isArray(p.nodes))
              ? p.nodes.filter(n => n && n.type !== 'task' && String(n.text || '').trim())
              : [];
            let opts = `<option value=""${!curNodeId ? ' selected' : ''}>프로젝트 맨 아래 (최상위)</option>`;
            catNodes.forEach(n => {
              const d = Math.max(0, Number(n.depth) || 0);
              const indent = d > 0 ? ('\u00a0'.repeat(Math.min(4, d) * 2) + '↳ ') : '';
              opts += `<option value="${ctx.esc(n.id)}"${curNodeId === n.id ? ' selected' : ''}>${indent}${ctx.esc(n.text)}</option>`;
            });
            return opts;
          };

          const renderProjPicker = () => {
            const projOpts = activeList.map(p => `<option value="${ctx.esc(p.id)}"${p.id === selProjId ? ' selected' : ''}>📁 ${ctx.esc(p.title)}</option>`).join('');
            const tabHtml = (canAddExisting && canCreateNew)
              ? `<div class="ai-proj-tabs">
                  <button type="button" class="ai-proj-tab${pMode === 'existing' ? ' active' : ''}" data-pmode="existing">기존 프로젝트에 추가</button>
                  <button type="button" class="ai-proj-tab${pMode === 'new' ? ' active' : ''}" data-pmode="new">새 프로젝트 만들기</button>
                </div>`
              : '';
            const bodyHtml = pMode === 'existing'
              ? `<p class="ai-modal-sub">선택한 ${chosen.length}개 항목을 기존 프로젝트의 원하는 위치에 추가합니다.</p>
                <label for="aiExistProjSel">대상 프로젝트</label>
                <select id="aiExistProjSel">${projOpts}</select>
                <label for="aiExistNodeSel" style="margin-top:10px">넣을 카테고리 위치</label>
                <select id="aiExistNodeSel">${buildNodeOptionsHtml(selProjId, selNodeId)}</select>`
              : `<p class="ai-modal-sub">선택한 ${chosen.length}개 항목을 날짜별 아웃라이너 프로젝트로 새로 만듭니다.</p>
                <label for="aiNewProjTitleInp">프로젝트 이름</label>
                <input type="search" id="aiNewProjTitleInp" value="${ctx.esc(suggest)}" placeholder="프로젝트 이름" required autocomplete="off" style="font-size:15px;font-weight:650">`;

            pBack.innerHTML = `<form class="modal" style="max-width:380px;width:100%" autocomplete="off">
              <h2 style="margin:0 0 10px;font-size:17px">📁 프로젝트에 넣기</h2>
              ${tabHtml}
              ${bodyHtml}
              <div class="actions" style="margin-top:14px">
                <button type="button" class="cancel" data-p-cancel>취소</button>
                <button type="submit" class="save">${pMode === 'existing' ? '여기에 추가' : '프로젝트 생성'}</button>
              </div>
            </form>`;

            pBack.querySelectorAll('[data-pmode]').forEach(tb => {
              tb.onclick = () => {
                pMode = tb.dataset.pmode;
                renderProjPicker();
              };
            });
            pBack.querySelector('[data-p-cancel]').onclick = () => pBack.remove();
            const pSel = pBack.querySelector('#aiExistProjSel');
            const nSel = pBack.querySelector('#aiExistNodeSel');
            if(pSel){
              pSel.onchange = () => {
                selProjId = pSel.value;
                selNodeId = '';
                if(nSel) nSel.innerHTML = buildNodeOptionsHtml(selProjId, '');
              };
            }
            if(nSel){
              nSel.onchange = () => { selNodeId = nSel.value; };
            }
            if(pMode === 'new'){
              const pInp = pBack.querySelector('#aiNewProjTitleInp');
              setTimeout(() => { pInp?.focus(); pInp?.select(); }, 30);
            }
            pBack.querySelector('form').onsubmit = ev => {
              ev.preventDefault();
              if(pMode === 'existing'){
                if(!selProjId) return;
                pBack.remove();
                back.remove();
                ctx.addDraftsToExistingProject(selProjId, selNodeId, chosen, defaults);
              } else {
                const pInp = pBack.querySelector('#aiNewProjTitleInp');
                const pTitle = (pInp?.value || '').trim();
                if(!pTitle){ pInp?.focus(); return; }
                pBack.remove();
                back.remove();
                ctx.createProjectFromDrafts(pTitle, chosen, defaults);
              }
            };
          };

          pBack.onclick = ev => { if(ev.target === pBack) pBack.remove(); };
          document.body.appendChild(pBack);
          renderProjPicker();
        };
      }
      const commitBtn = back.querySelector('#aiDraftCommitBtn');
      if(commitBtn){
        commitBtn.onclick = () => {
          const timeEls = back.querySelectorAll('[data-draft-time]');
          for(const el of timeEls){
            const idx = Number(el.dataset.draftTime);
            const raw = (el.value || '').trim();
            if(!raw){ drafts[idx].time = ''; continue; }
            const parsed = normalizeTime24(raw);
            if(!parsed){
              if(drafts[idx].checked){
                ctx.showNotice('시간은 24시간 숫자(예: 0930, 1430)로 입력해 주세요.');
                el.focus();
                if(typeof el.select === 'function') el.select();
                return;
              }
              drafts[idx].time = '';
            } else {
              el.value = parsed;
              drafts[idx].time = parsed;
            }
          }
          const evTimePairs = [['[data-draft-stime]', 'draftStime', 'startTime'], ['[data-draft-etime]', 'draftEtime', 'endTime']];
          for(const [sel, dataKey, field] of evTimePairs){
            for(const el of back.querySelectorAll(sel)){
              const idx = Number(el.dataset[dataKey]);
              if(!drafts[idx] || drafts[idx].allDay) continue;
              const raw = (el.value || '').trim();
              if(!raw){ drafts[idx][field] = ''; continue; }
              const parsed = normalizeTime24(raw);
              if(!parsed){
                if(drafts[idx].checked){
                  ctx.showNotice('일정 시간은 24시간 숫자(예: 1400, 1600)로 입력해 주세요.');
                  el.focus();
                  if(typeof el.select === 'function') el.select();
                  return;
                }
                drafts[idx][field] = '';
              } else {
                el.value = parsed;
                drafts[idx][field] = parsed;
              }
            }
          }
          for(const d of drafts){
            if(d.kind !== 'event'){
              d.remindOffset = (d.remindOffset === 15 || d.remindOffset === 30) ? d.remindOffset : 0;
              continue;
            }
            if(!validYmd(d.startDate)) d.startDate = todayKey();
            if(!validYmd(d.endDate) || d.endDate < d.startDate) d.endDate = d.startDate;
            if(!d.allDay){
              if(!d.startTime){
                d.allDay = true; d.endTime = ''; d.remindOffset = 0;
              }else if(!d.endTime){
                d.endTime = addOneHourTime(d.startTime);
              }else if(d.endTime <= d.startTime && !(d.endDate > d.startDate)){
                d.endTime = addOneHourTime(d.startTime);
                d.timeAdjusted = true;
              }
            }
            if(d.allDay) d.remindOffset = 0;
            d.remindOffset = normalizeRemindRule(d.remindOffset, { allDay: d.allDay, defaultOffset: 15 }).offset;
            d.repeat = normalizeEventRepeat(d.repeat);
            d.description = composeEventDescription(d.memo, d.location);
          }
          const chosen = drafts.filter(d => d.checked && d.title.trim());
          if(!chosen.length) return;
          const taskItems = chosen.filter(d => d.kind !== 'event');
          const eventItems = chosen.filter(d => d.kind === 'event');
          if(taskItems.length && eventItems.length){
            const addedTasks = typeof ctx.addTasksBulk === 'function' ? ctx.addTasksBulk(taskItems, { silent: true }) : 0;
            const addedEvents = typeof ctx.addEventsBulk === 'function' ? ctx.addEventsBulk(eventItems, { silent: true }) : 0;
            ctx.showNotice(addedTasks + '개 할 일, ' + addedEvents + '개 일정을 등록했어요.');
          }else if(taskItems.length){
            ctx.addTasksBulk(taskItems);
          }else if(eventItems.length){
            if(typeof ctx.addEventsBulk === 'function') ctx.addEventsBulk(eventItems);
            else ctx.showNotice('일정 등록 기능을 불러오지 못했어요. 앱을 새로고침해 주세요.');
          }
          back.remove();
        };
      }
      if(focusIdx >= 0){
        const focusEl = back.querySelector(`[data-draft-title="${focusIdx}"]`);
        if(focusEl){
          focusEl.scrollIntoView({ block: 'nearest' });
          focusEl.focus();
        }
      }
    };
    back.onclick = e => { if(e.target === back) back.remove(); };
    document.body.appendChild(back);
    renderModal();
  }

  // ===== 2. 컨텍스트 다이어트 (토큰 최적화) =====
  function buildCompactContext(){
    const ctx = getCtx();
    const today = new Date(ctx.now || new Date());
    today.setHours(0, 0, 0, 0);
    const todayStr = ctx.dayKey(today);
    const twoWeeksStr = ctx.dayKey(ctx.moveDay(today, 14));
    const ninetyAgoStr = ctx.dayKey(ctx.moveDay(today, -90));

    const lastYearY = today.getFullYear() - 1;
    const curM = today.getMonth() + 1;
    const lastYearSameYm = `${lastYearY}-${String(curM).padStart(2, '0')}`;
    const qStartM = Math.floor((curM - 1) / 3) * 3 + 1;
    const hStartM = curM <= 6 ? 1 : 7;
    const inLastYearSeason = ym => {
      if(!ym || !ym.startsWith(String(lastYearY) + '-')) return false;
      const m = Number(ym.slice(5, 7));
      return m >= hStartM && m <= hStartM + 5;
    };

    const tasks = ctx.tasks || [];
    const openTasks = tasks.filter(t => !t.done).slice(0, 45).map(t => ({
      title: t.title,
      date: t.date || '미정',
      time: t.time || '',
      prio: t.priority || '',
      list: ctx.getTaskListTitle(t)
    }));

    const upcomingEvents = [];
    for(let i = 0; i <= 14; i++){
      const dk = ctx.dayKey(ctx.moveDay(today, i));
      const evs = ctx.getEventsForDate(dk) || [];
      for(const ev of evs){
        if(ev.isHoliday) continue;
        upcomingEvents.push({
          date: dk,
          title: ev.title,
          time: ev.isAllDay ? '종일' : (ev.time || ''),
          cat: ctx.getEventCategory(ev) === 'work' ? '업무' : '개인'
        });
      }
    }

    const recentDone = tasks
      .filter(t => t.done && (t.completedAt || t.date))
      .filter(t => {
        const dk = t.completedAt ? String(t.completedAt).slice(0, 10) : t.date;
        return dk >= ninetyAgoStr && dk <= todayStr;
      })
      .slice(0, 50)
      .map(t => `${(t.completedAt || t.date || '').slice(0, 10)} [${ctx.getTaskListTitle(t)}] ${t.title}`);

    const logs = ctx.dailyLogs || {};
    const recentLogs = [];
    const lastYearLogs = [];
    for(const [dk, entry] of Object.entries(logs)){
      if(!entry || !entry.text) continue;
      const snippet = String(entry.text).replace(/\s+/g, ' ').slice(0, 90);
      if(dk >= ninetyAgoStr && dk <= todayStr){
        recentLogs.push(`${dk}: ${snippet}`);
      }else if(inLastYearSeason(dk.slice(0, 7))){
        lastYearLogs.push(`${dk}: ${snippet}`);
      }
    }

    const lastYearDone = tasks
      .filter(t => t.done && (t.completedAt || t.date))
      .filter(t => {
        const ym = (t.completedAt || t.date || '').slice(0, 7);
        return ym === lastYearSameYm || inLastYearSeason(ym);
      })
      .slice(0, 35)
      .map(t => `${(t.completedAt || t.date || '').slice(0, 10)} ${t.title}`);

    return {
      todayStr,
      twoWeeksStr,
      openTasks,
      upcomingEvents: upcomingEvents.slice(0, 40),
      recentDone,
      recentLogs: recentLogs.slice(0, 25),
      lastYearDone,
      lastYearLogs: lastYearLogs.slice(0, 20),
      lists: (ctx.googleTaskLists || []).map(l => l.title)
    };
  }

  // ===== 3. 과거 패턴 분석 기반 'AI 업무·일정 조언' =====
  async function openAdviceModal(){
    const ctx = getCtx();
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const c = buildCompactContext();
    const prompt = [
      `오늘: ${c.todayStr}`,
      `사용 가능한 목록: ${c.lists.join(', ') || '기본 목록'}`,
      `[미완료 할 일 (${c.openTasks.length}개)]: ${JSON.stringify(c.openTasks)}`,
      `[앞으로 2주 예정 일정]: ${JSON.stringify(c.upcomingEvents)}`,
      `[최근 3개월 완료 할 일]: ${JSON.stringify(c.recentDone)}`,
      `[최근 3개월 기록 요약]: ${JSON.stringify(c.recentLogs)}`,
      `[작년 동월·동분기·반기 완료 할 일]: ${JSON.stringify(c.lastYearDone)}`,
      `[작년 동월·동분기·반기 기록]: ${JSON.stringify(c.lastYearLogs)}`,
      '',
      '위 데이터를 바탕으로 한국어로 실용적인 조언(JSON)을 작성해 주세요.',
      '1) strategy: 지금 할 일과 일정의 우선순위 및 처리 순서 전략을 3~4줄로 핵심만 명쾌하게 제시.',
      '2) recurringSuggestions: 과거 완료/기록 패턴이나 계절·분기·반기·월말 주기상 지금쯤 챙기면 좋은 반복 업무를 최대 5개 추천 (cycle은 "주간"|"월간"|"분기"|"반기", suggestedDate는 YYYY-MM-DD).'
    ].join('\n');

    const loader = showLoadingModal('✨ AI가 패턴을 분석하고 있어요', '미완료 할 일 · 2주 일정 · 과거 3개월/작년 기록을 살펴보는 중…');
    try{
      const { data } = await runGemini({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              strategy: { type: 'STRING' },
              recurringSuggestions: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    title: { type: 'STRING' },
                    cycle: { type: 'STRING' },
                    reason: { type: 'STRING' },
                    suggestedDate: { type: 'STRING' },
                    listTitle: { type: 'STRING' }
                  },
                  required: ['title', 'cycle', 'reason']
                }
              }
            },
            required: ['strategy', 'recurringSuggestions']
          }
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      if(!parsed){
        ctx.showNotice('조언 결과를 해석하지 못했어요. 다시 시도해 주세요.');
        return;
      }
      renderAdviceModal(parsed);
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || 'AI 조언 생성 중 오류가 발생했어요.');
    }
  }

  function renderAdviceModal(parsed){
    const ctx = getCtx();
    const lists = ctx.googleTaskLists || [];
    const recs = Array.isArray(parsed.recurringSuggestions) ? parsed.recurringSuggestions : [];
    const back = document.createElement('div');
    back.className = 'modal-back ai-modal-back';
    const recHtml = recs.length
      ? recs.map((r, idx) => `<div class="ai-rec-card">
          <div class="ai-rec-main">
            <div class="ai-rec-top">
              <span class="ai-cycle-badge">${ctx.esc(r.cycle || '주기')}</span>
              <span class="ai-rec-title">${ctx.esc(r.title)}</span>
            </div>
            <div class="ai-rec-reason">${ctx.esc(r.reason || '')}${r.suggestedDate ? ` · 추천일 ${ctx.esc(r.suggestedDate)}` : ''}</div>
          </div>
          <button type="button" class="toggle-done-btn ai-rec-add-btn" data-ai-add-rec="${idx}">+ 할 일로 추가</button>
        </div>`).join('')
      : '<div style="font-size:13px;color:var(--muted);padding:10px 0">아직 감지된 주기적 반복 업무 추천이 없어요.</div>';

    back.innerHTML = `<div class="modal ai-modal" role="dialog" aria-modal="true">
      <div class="ai-modal-head">
        <h2>✨ AI 업무·일정 조언</h2>
        <button type="button" class="day-popover-close" data-ai-close aria-label="닫기">×</button>
      </div>
      <div class="ai-section-box">
        <div class="ai-section-title">🧭 지금 처리 전략 조언</div>
        <div class="ai-strategy-text">${ctx.esc(parsed.strategy || '')}</div>
      </div>
      <div class="ai-section-box">
        <div class="ai-section-title">🔁 주기적 반복 업무 추천</div>
        <div class="ai-rec-list">${recHtml}</div>
      </div>
      <div class="actions" style="margin-top:14px;justify-content:space-between">
        <button type="button" class="toggle-done-btn" id="aiOpenBriefingFromAdvice">📅 이번 주 브리핑 보기</button>
        <button type="button" class="cancel" data-ai-close>닫기</button>
      </div>
    </div>`;

    back.onclick = e => { if(e.target === back) back.remove(); };
    back.querySelectorAll('[data-ai-close]').forEach(b => b.onclick = () => back.remove());
    back.querySelector('#aiOpenBriefingFromAdvice')?.addEventListener('click', () => {
      back.remove();
      openWeeklyBriefingModal(false);
    });
    back.querySelectorAll('[data-ai-add-rec]').forEach(btn => {
      btn.onclick = () => {
        const r = recs[Number(btn.dataset.aiAddRec)];
        if(!r || btn.disabled) return;
        const matchedList = lists.find(l => l.title === r.listTitle) || lists.find(l => l.isDefault) || lists[0];
        ctx.addTasksBulk([{
          title: r.title,
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(r.suggestedDate || '')) ? r.suggestedDate : ctx.dayKey(ctx.now || new Date()),
          time: '',
          listId: matchedList ? matchedList.id : '',
          tagIds: []
        }]);
        btn.disabled = true;
        btn.textContent = '✓ 추가됨';
      };
    });
    document.body.appendChild(back);
  }

  // ===== 4. 매주 월요일 오전 '주간 AI 브리핑' =====
  function getIsoWeekKey(d){
    const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  async function openWeeklyBriefingModal(forceRefresh = false){
    const ctx = getCtx();
    const today = new Date(ctx.now || new Date());
    today.setHours(0, 0, 0, 0);
    const weekKey = getIsoWeekKey(today);

    if(!forceRefresh){
      try{
        const cached = JSON.parse(localStorage.getItem(STORAGE_BRIEFING_CACHE) || 'null');
        if(cached && cached.weekKey === weekKey && cached.data){
          renderWeeklyBriefingModal(cached.data, weekKey);
          return;
        }
      }catch(_){}
    }

    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }

    const mon = ctx.moveDay(today, -((today.getDay() + 6) % 7));
    const sun = ctx.moveDay(mon, 6);
    const monStr = ctx.dayKey(mon);
    const sunStr = ctx.dayKey(sun);
    const wdNames = ['일', '월', '화', '수', '목', '금', '토'];

    const weekDaysData = [];
    for(let i = 0; i < 7; i++){
      const d = ctx.moveDay(mon, i);
      const dk = ctx.dayKey(d);
      const evs = (ctx.getEventsForDate(dk) || []).filter(e => !e.isHoliday).map(e => `${e.isAllDay ? '종일' : (e.time || '')} ${e.title}`.trim());
      const ts = (ctx.tasks || []).filter(t => !t.done && t.date === dk).map(t => `${t.time || ''} ${t.title}`.trim());
      weekDaysData.push({ date: dk, day: wdNames[d.getDay()], events: evs, tasks: ts });
    }
    const overdueTasks = (ctx.tasks || []).filter(t => !t.done && !t.isNote && t.date && t.date < ctx.dayKey(today)).slice(0, 15).map(t => `${t.date} ${t.title}`);

    const prompt = [
      `이번 주 기간: ${monStr} (월) ~ ${sunStr} (일)`,
      `요일별 일정·할 일: ${JSON.stringify(weekDaysData)}`,
      `마감 지난 대기 할 일: ${JSON.stringify(overdueTasks)}`,
      '',
      '이번 주 AI 주간 브리핑을 한국어로 작성해 주세요.',
      '- summary: 이번 주 전체 핵심 일정 및 마감 요약 (2~3문장)',
      '- busiestDay: 가장 바쁠 것으로 예상되는 요일과 이유',
      '- lightestDay: 상대적으로 여유 있는 요일과 활용 제안',
      '- top3: 이번 주 최우선 처리 TOP 3 항목',
      '- tip: 이번 주를 잘 넘기기 위한 짧은 실행 팁'
    ].join('\n');

    const loader = showLoadingModal('📅 이번 주 AI 브리핑 생성 중', `${monStr} ~ ${sunStr} 일정과 할 일을 정리하고 있어요…`);
    try{
      const { data } = await runGemini({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              summary: { type: 'STRING' },
              busiestDay: { type: 'STRING' },
              lightestDay: { type: 'STRING' },
              top3: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    title: { type: 'STRING' },
                    reason: { type: 'STRING' }
                  },
                  required: ['title']
                }
              },
              tip: { type: 'STRING' }
            },
            required: ['summary', 'busiestDay', 'lightestDay', 'top3', 'tip']
          }
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      if(!parsed){
        ctx.showNotice('주간 브리핑 결과를 해석하지 못했어요. 다시 시도해 주세요.');
        return;
      }
      try{ localStorage.setItem(STORAGE_BRIEFING_CACHE, JSON.stringify({ weekKey, ts: Date.now(), data: parsed })); }catch(_){}
      renderWeeklyBriefingModal(parsed, weekKey);
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || '주간 브리핑 생성 중 오류가 발생했어요.');
    }
  }

  function renderWeeklyBriefingModal(b, weekKey){
    const ctx = getCtx();
    const back = document.createElement('div');
    back.className = 'modal-back ai-modal-back';
    const top3Html = (Array.isArray(b.top3) ? b.top3 : []).slice(0, 3).map((it, i) => `
      <div class="ai-top3-row">
        <span class="ai-top3-num">${i + 1}</span>
        <div>
          <div style="font-size:13.5px;font-weight:750;color:var(--ink)">${ctx.esc(it.title || '')}</div>
          ${it.reason ? `<div style="font-size:12px;color:var(--muted);margin-top:2px">${ctx.esc(it.reason)}</div>` : ''}
        </div>
      </div>`).join('');

    back.innerHTML = `<div class="modal ai-modal" role="dialog" aria-modal="true">
      <div class="ai-modal-head">
        <h2>📅 이번 주 AI 브리핑</h2>
        <button type="button" class="day-popover-close" data-ai-close aria-label="닫기">×</button>
      </div>
      <div class="ai-section-box">
        <div class="ai-section-title">📌 이번 주 요약 (${ctx.esc(weekKey)})</div>
        <div class="ai-strategy-text">${ctx.esc(b.summary || '')}</div>
      </div>
      <div class="ai-briefing-grid">
        <div class="ai-brief-mini busy">
          <div class="ai-brief-mini-lbl">🔥 가장 바쁜 날</div>
          <div class="ai-brief-mini-val">${ctx.esc(b.busiestDay || '-')}</div>
        </div>
        <div class="ai-brief-mini free">
          <div class="ai-brief-mini-lbl">🌿 여유 있는 날</div>
          <div class="ai-brief-mini-val">${ctx.esc(b.lightestDay || '-')}</div>
        </div>
      </div>
      ${top3Html ? `<div class="ai-section-box"><div class="ai-section-title">🏆 이번 주 우선순위 TOP 3</div>${top3Html}</div>` : ''}
      ${b.tip ? `<div class="ai-tip-banner">💡 ${ctx.esc(b.tip)}</div>` : ''}
      <div class="actions" style="margin-top:14px;justify-content:space-between">
        <button type="button" class="toggle-done-btn" id="aiBriefRefreshBtn">↻ 새로고침</button>
        <button type="button" class="save" data-ai-close>확인</button>
      </div>
    </div>`;

    back.onclick = e => { if(e.target === back) back.remove(); };
    back.querySelectorAll('[data-ai-close]').forEach(btn => btn.onclick = () => back.remove());
    back.querySelector('#aiBriefRefreshBtn')?.addEventListener('click', () => {
      back.remove();
      openWeeklyBriefingModal(true);
    });
    document.body.appendChild(back);
  }

  function maybeAutoOpenWeeklyBriefing(){
    const ctx = getCtx();
    const cfg = getBriefingCfg();
    if(!cfg.enabled || !getApiKey()) return;
    const today = new Date(ctx.now || new Date());
    if(today.getDay() !== 1) return; // 월요일에만 자동 노출
    const weekKey = getIsoWeekKey(today);
    try{
      if(localStorage.getItem(STORAGE_BRIEFING_SEEN) === weekKey) return;
      localStorage.setItem(STORAGE_BRIEFING_SEEN, weekKey);
    }catch(_){}
    setTimeout(() => {
      if(!document.querySelector('.modal-back')) openWeeklyBriefingModal(false);
    }, 600);
  }

  let activeVoiceSession = null;
  function startVoiceInput(opts = {}){
    const ctx = getCtx();
    const onInterim = typeof opts.onInterim === 'function' ? opts.onInterim : () => {};
    const onResult = typeof opts.onResult === 'function' ? opts.onResult : () => {};
    const onError = typeof opts.onError === 'function' ? opts.onError : () => {};
    const onEnd = typeof opts.onEnd === 'function' ? opts.onEnd : () => {};

    if(activeVoiceSession){
      try{ activeVoiceSession.stop(); }catch(_){}
      activeVoiceSession = null;
    }

    if(window.HaruNative && typeof window.HaruNative.startVoiceInput === 'function'){
      let finished = false;
      const done = (text, err) => {
        if(finished) return;
        finished = true;
        activeVoiceSession = null;
        if(window.__haruOnVoiceResult === done) window.__haruOnVoiceResult = null;
        if(text && String(text).trim()){
          onResult(String(text).trim());
        } else if(err && err !== 'cancelled'){
          onError(err === 'unavailable' ? '이 기기에서 음성 인식을 사용할 수 없어요.' : '음성 인식 중 오류가 발생했어요.');
        }
        onEnd();
      };
      window.__haruOnVoiceResult = done;
      activeVoiceSession = { stop(){ done('', 'cancelled'); } };
      try{
        window.HaruNative.startVoiceInput('ko-KR');
      }catch(_){
        done('', 'unavailable');
      }
      return activeVoiceSession;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!SpeechRec){
      const msg = '이 브라우저에서는 음성 인식을 지원하지 않아요. (Chrome 또는 APK 사용)';
      if(ctx.showNotice) ctx.showNotice(msg);
      onError(msg);
      onEnd();
      return null;
    }

    const rec = new SpeechRec();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    let finalText = '';
    let latestInterim = '';
    let ended = false;
    const finish = () => {
      if(ended) return;
      ended = true;
      activeVoiceSession = null;
      const spoken = (finalText || latestInterim || '').trim();
      if(spoken) onResult(spoken);
      onEnd();
    };

    rec.onresult = e => {
      let f = '', inter = '';
      for(let i = 0; i < e.results.length; i++){
        const res = e.results[i];
        const t = res[0]?.transcript || '';
        if(res.isFinal) f += t;
        else inter += t;
      }
      finalText = f.trim();
      latestInterim = inter.trim();
      const combined = (finalText + (latestInterim ? (' ' + latestInterim) : '')).trim();
      if(combined) onInterim(combined);
    };
    rec.onerror = e => {
      const code = String(e?.error || '');
      if(code === 'not-allowed' || code === 'service-not-allowed'){
        onError('마이크 권한을 허용해 주세요.');
      } else if(code && code !== 'no-speech' && code !== 'aborted'){
        onError('음성 인식에 실패했어요. 다시 시도해 주세요.');
      }
      finish();
    };
    rec.onend = finish;

    activeVoiceSession = {
      stop(){ try{ rec.stop(); }catch(_){ finish(); } }
    };
    try{
      rec.start();
    }catch(_){
      onError('음성 인식을 시작하지 못했어요.');
      finish();
      return null;
    }
    return activeVoiceSession;
  }

  // ===== 5. 사진/캡처 → AI 할 일 자동 추출 (멀티모달) =====
  function resizeImageToBase64(file, maxDim = 1280, quality = 0.82){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했어요.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('이미지를 불러오지 못했어요.'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if(w > maxDim || h > maxDim){
            if(w >= h){
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const c2d = canvas.getContext('2d');
          c2d.fillStyle = '#ffffff';
          c2d.fillRect(0, 0, canvas.width, canvas.height);
          c2d.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const b64 = dataUrl.split(',')[1] || '';
          resolve({ mimeType: 'image/jpeg', data: b64 });
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function analyzeImageAndPropose(file, defaults = {}, userInstruction = ''){
    const ctx = getCtx();
    if(!file) return;
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const instruction = String(userInstruction || '').trim();
    const normKey = s => String(s || '').replace(/[\s#]+/g, '').toLowerCase();
    const normInstr = normKey(instruction);
    const nowObj = ctx.now ? new Date(ctx.now) : new Date();
    const dowKo = ['일', '월', '화', '수', '목', '금', '토'];
    const todayStr = ctx.dayKey(nowObj);
    const todayWithDow = `${todayStr} (${dowKo[nowObj.getDay()]})`;
    const lists = (ctx.googleTaskLists || []).map(l => ({ id: l.id, title: l.title }));
    const tags = (ctx.userTags || []).map(t => ({ id: t.id, name: t.name }));
    const activeProjs = (Array.isArray(ctx.projects) ? ctx.projects : []).filter(p => p && !p.archived);
    let fallbackProjId = '';
    let fallbackNodeId = '';
    const projLines = activeProjs.slice(0, 20).map(p => {
      const catNodes = (Array.isArray(p.nodes) ? p.nodes : []).filter(n => n && n.type !== 'task' && String(n.text || '').trim());
      const pMatch = normInstr && normKey(p.title) && normInstr.includes(normKey(p.title));
      if(pMatch && !fallbackProjId) fallbackProjId = p.id;
      const catsStr = catNodes.slice(0, 30).map(n => {
        const nt = String(n.text || '').trim();
        if(pMatch && !fallbackNodeId && normKey(nt) && normInstr.includes(normKey(nt))) fallbackNodeId = n.id;
        return `${n.id}:${nt}`;
      }).join(', ');
      return `- id="${p.id}" 제목="${p.title}"${catsStr ? ` | 카테고리=[${catsStr}]` : ''}`;
    });

    const loader = showLoadingModal('📷 이미지를 분석하고 있어요', instruction ? `"${instruction.slice(0, 22)}" 요청에 맞춰 분석 중입니다…` : '사진 속 날짜·시간·장소·준비물을 할 일로 추출 중입니다…');
    try{
      const imgData = await resizeImageToBase64(file);
      const prompt = [
        `오늘 날짜: ${todayWithDow}`,
        `사용 가능한 목록: ${lists.map(l => l.title).join(', ') || '기본 목록'}`,
        `사용 가능한 태그: ${tags.map(t => '#' + t.name).join(', ') || '없음'}`,
        projLines.length ? `[사용 가능한 기존 프로젝트]\n${projLines.join('\n')}` : '',
        `기본 예정일(날짜가 없을 때만 참고): ${defaults.defaultDate || '없음'}`,
        instruction ? `\n[중요 · 사용자 요청 명령어]\n"""${instruction}"""\n위 사용자 요청을 최우선으로 따라 첨부 이미지에서 필요한 부분만 선별·분석해 실행 가능한 할 일 또는 일정 목록 초안(JSON)으로 만들어 주세요.` : '',
        '',
        '첨부된 사진/캡처(예약 확인 문자, 안내문, 공문, 포스터, 메모, 영수증 등)의 내용을 읽고 실행 가능한 할 일(task) 또는 일정(event) 목록 초안(JSON)으로 추출해 주세요.',
        ...EVENT_PROMPT_RULES,
        '- 날짜·시간·장소·마감일·준비물·예약번호 등 핵심 정보를 놓치지 말고 구체적인 제목(title)에 반영하세요.',
        '- [중요 · 이미지 속 표 형식 — 위 A/B 모드 구분을 먼저 적용] "기간 요약표"(B: 구분·회수·기간·일수·주요안건·비고 열이 있고 행마다 시각이 없는 표)의 각 행은 일정 1건(type="event")으로 만드세요: title=회수/구분(예: "제287회 임시회"), startDate·endDate=기간 열의 시작일·종료일, allDay=true, startTime="", endTime="", memo=주요안건·주요내용(항목별 줄바꿈, 원문 그대로). 표/제목의 연도(예: "2027년도")를 연도 없는 날짜에 적용하세요. 반면 이미지에 "□ 세부일정"·"시간표"처럼 일자별로 시각("09:30~10:00", "19:00")이 적힌 표(A)가 있으면 각 행을 하루짜리 timed 일정으로 하나도 빠뜨리지 말고 전부 추출하세요(세부일정 표를 기간 요약 일정 1건으로 묶지 마세요).',
        '- [중요 · 날짜·기간] task의 date와 event의 startDate·date는 YYYY-MM-DD 형식(연도가 생략되어 있으면 오늘 날짜 기준 가장 가까운 미래 연도, 이미지 제목에 "2027년도"처럼 연도가 있으면 그 연도). 이미지·표에 기간(시작일~종료일)이 있고 그것이 기간 요약표(B)의 행이거나 전체 기간을 나타내는 일정이면 절대 첫날만 넣지 말고 event 1건의 startDate=시작일, endDate=종료일(포함), date=startDate로 전체 기간을 넣으세요. 기간 요약표(B)를 날짜별로 여러 항목으로 쪼개지 마세요. 단, 세부일정·시간표(A)의 시각 있는 행은 한 행이 그 날짜 하루의 일정이므로 endDate=startDate로 두고 이미지 머리글의 전체 기간을 적용하지 마세요. 날짜가 전혀 없는 할 일(task)은 기본 예정일 또는 오늘부터 흐름에 맞게 배정하세요.',
        '- [중요 · 시간 규칙] task의 time은 이미지에 구체적인 시각이 명시된 경우 그 시각을 24시간제 HH:MM(예: "09:30", "14:00")으로 적으세요. event는 이미지에 시각이 명시된 경우에만 startTime·endTime을 HH:MM으로 채우고 allDay=false로 하며(세부일정·시간표(A) 각 행의 "시간" 칸 포함), 시각이 없거나 여러 날 기간 일정(B)이면 절대 시각을 지어내지 말고 allDay=true, startTime="", endTime=""로 두세요. (task용 time 자동 배분은 event에 적용하지 않습니다.)',
        '- [중요 · 목록/태그 정확 매칭 규칙 — task 전용] listTitle은 위 "사용 가능한 목록" 중 각 항목의 성격(업무/개인/여행/장보기 등)에 가장 잘 어울리는 이름 하나를 반드시 정확히 그대로 선택하세요. tagNames는 위 "사용 가능한 태그" 중 내용·분야·장소·성격과 어울리는 태그를 빠짐없이 골라 이름(# 제외)으로 넣으세요(정말 어울리는 태그가 없을 때만 []). event 항목에는 listTitle="", tagNames=[], locationQuery=""로 두세요.',
        TASK_REPEAT_RULE_COMPACT,
        ...DRAFT_SHARED_RULES,
        '- 요청 또는 이미지 내용과 가장 잘 맞는 기존 프로젝트/카테고리가 있으면 targetProjectId, targetNodeId에 정확한 id를 넣고, 없으면 "".',
        '- 이미지의 핵심 내용 요약(예약 일시·장소·주의사항 등)을 summary에 1~2문장으로 정리해 주세요.'
      ].filter(Boolean).join('\n');

      const { data } = await runGemini({
        contents: [{
          parts: [
            { text: prompt },
            { inlineData: { mimeType: imgData.mimeType, data: imgData.data } }
          ]
        }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
          responseSchema: buildDraftResponseSchema(true)
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      const items = Array.isArray(parsed?.items)
        ? parsed.items.filter(it => it && String(it.title || it.name || it.task || '').trim())
        : [];
      if(!items.length){
        ctx.showNotice('이미지에서 추출할 할 일을 찾지 못했어요.');
        return;
      }
      const aiProjId = String(parsed?.targetProjectId || '').trim();
      const aiNodeId = String(parsed?.targetNodeId || '').trim();
      const validProj = activeProjs.find(p => p.id === aiProjId) || activeProjs.find(p => p.id === fallbackProjId) || null;
      let validNodeId = '';
      if(validProj){
        const pNodes = Array.isArray(validProj.nodes) ? validProj.nodes : [];
        if(aiNodeId && pNodes.some(n => n && n.id === aiNodeId && n.type !== 'task')) validNodeId = aiNodeId;
        else if(fallbackNodeId && pNodes.some(n => n && n.id === fallbackNodeId && n.type !== 'task')) validNodeId = fallbackNodeId;
      }
      openDraftApprovalModal(items, parsed?.summary || '이미지에서 추출한 할 일입니다.', defaults, instruction || '첨부 이미지에서 추출한 일정', {
        projectId: validProj ? validProj.id : '',
        nodeId: validNodeId
      });
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || '이미지 분석 중 오류가 발생했어요.');
    }
  }

  function fileToBase64(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
      reader.onload = () => {
        const res = String(reader.result || '');
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        resolve(b64);
      };
      reader.readAsDataURL(file);
    });
  }

  async function analyzeFileAndPropose(file, defaults = {}, userInstruction = ''){
    const ctx = getCtx();
    if(!file) return;
    const fName = String(file.name || '첨부파일');
    const fType = String(file.type || '').toLowerCase();
    const isImage = fType.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(fName);
    if(isImage){
      return analyzeImageAndPropose(file, defaults, userInstruction);
    }
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const isPdf = fType === 'application/pdf' || /\.pdf$/i.test(fName);
    const isText = fType.startsWith('text/') || fType === 'application/json' || /\.(txt|md|markdown|csv|json|ics|log|xml)$/i.test(fName);
    if(!isPdf && !isText){
      ctx.showNotice('지원하지 않는 파일 형식이에요. (PDF, 이미지, TXT, MD, CSV, JSON, ICS 지원)');
      return;
    }
    if(file.size > 15 * 1024 * 1024){
      ctx.showNotice('파일 크기가 너무 커요. 15MB 이하의 파일을 선택해 주세요.');
      return;
    }

    const instruction = String(userInstruction || '').trim();
    const normKey = s => String(s || '').replace(/[\s#]+/g, '').toLowerCase();
    const normInstr = normKey(instruction);
    const nowObj = ctx.now ? new Date(ctx.now) : new Date();
    const dowKo = ['일', '월', '화', '수', '목', '금', '토'];
    const todayStr = ctx.dayKey(nowObj);
    const todayWithDow = `${todayStr} (${dowKo[nowObj.getDay()]})`;
    const lists = (ctx.googleTaskLists || []).map(l => ({ id: l.id, title: l.title }));
    const tags = (ctx.userTags || []).map(t => ({ id: t.id, name: t.name }));
    const activeProjs = (Array.isArray(ctx.projects) ? ctx.projects : []).filter(p => p && !p.archived);
    let fallbackProjId = '';
    let fallbackNodeId = '';
    const projLines = activeProjs.slice(0, 20).map(p => {
      const catNodes = (Array.isArray(p.nodes) ? p.nodes : []).filter(n => n && n.type !== 'task' && String(n.text || '').trim());
      const pMatch = normInstr && normKey(p.title) && normInstr.includes(normKey(p.title));
      if(pMatch && !fallbackProjId) fallbackProjId = p.id;
      const catsStr = catNodes.slice(0, 30).map(n => {
        const nt = String(n.text || '').trim();
        if(pMatch && !fallbackNodeId && normKey(nt) && normInstr.includes(normKey(nt))) fallbackNodeId = n.id;
        return `${n.id}:${nt}`;
      }).join(', ');
      return `- id="${p.id}" 제목="${p.title}"${catsStr ? ` | 카테고리=[${catsStr}]` : ''}`;
    });

    const loader = showLoadingModal('📄 문서를 분석하고 있어요', instruction ? `"${instruction.slice(0, 22)}" 요청에 맞춰 분석 중입니다…` : `"${fName.slice(0, 24)}"에서 날짜·일정·할 일을 추출 중입니다…`);
    try{
      const prompt = [
        `오늘 날짜: ${todayWithDow}`,
        `파일 이름: ${fName}`,
        `사용 가능한 목록: ${lists.map(l => l.title).join(', ') || '기본 목록'}`,
        `사용 가능한 태그: ${tags.map(t => '#' + t.name).join(', ') || '없음'}`,
        projLines.length ? `[사용 가능한 기존 프로젝트]\n${projLines.join('\n')}` : '',
        `기본 예정일(문서에 날짜가 없을 때만 참고): ${defaults.defaultDate || '없음'}`,
        instruction ? `\n[중요 · 사용자 요청 명령어]\n"""${instruction}"""\n위 사용자 요청을 최우선으로 따라 첨부 문서에서 필요한 부분만 선별·분석해 실행 가능한 할 일 또는 일정 목록 초안(JSON)으로 만들어 주세요.` : '',
        '',
        '첨부된 문서(PDF 공문, 안내문, 계획서, 일정표, 체크리스트, 메모, 계약서 등)의 내용을 읽고 실행 가능한 할 일(task) 또는 일정(event) 목록 초안(JSON)으로 추출해 주세요.',
        ...EVENT_PROMPT_RULES,
        '- 문서 속 마감일, 예약 일시, 제출 서류, 준비물, 행사 일정, 핵심 액션 아이템을 놓치지 말고 구체적인 제목(title)에 반영하세요.',
        '- 항목이 많을 경우 가장 중요하고 실행 가능한 항목 위주로 최대 20개까지 정리하되, 세부일정·시간표(A) 표는 행이 20개 이내이면 모든 행을 하나도 빠뜨리지 말고 전부 추출하세요 (예: 2일 14행 → 14개).',
        '- [중요 · 표 형식 문서 — 위 A/B 모드 구분을 먼저 적용] 표(예: "2027년도 중구의회 회기운영 계획")의 각 행에 구분·회수·기간·일수·주요안건·비고 같은 열이 있는 "기간 요약표"(B)는 한 행을 기간 일정 1건(type="event")으로 만드세요. title=회수/구분(예: "제287회 임시회"), startDate·endDate=기간 열의 시작일·종료일(예: "2.16(화) ~ 2.23.(화)" → 2027-02-16 ~ 2027-02-23, "9. 1.(수) ~ 9.9.(목)" → 2027-09-01 ~ 2027-09-09), allDay=true, startTime="", endTime="", memo=주요안건(항목별 줄바꿈, 원문 그대로) + 필요하면 비고. 문서 제목·머리글의 연도(예: "2027년도")를 표의 연도 없는 날짜에 적용하세요. 반면 "□ 세부일정"·"시간표"처럼 일자별로 시각("09:30~10:00", "19:00")이 적힌 표(A)는 각 행을 하루짜리 timed 일정으로 하나씩 모두 추출하세요(기간 요약표 규칙 적용 금지).',
        '- [중요 · 날짜·기간] task의 date와 event의 startDate·date는 YYYY-MM-DD 형식(연도가 생략되어 있으면 오늘 날짜 기준 가장 가까운 미래 연도, 문서 제목에 "2027년도"처럼 연도가 있으면 그 연도). 문서·표에 기간(시작일~종료일)이 있고 그것이 기간 요약표(B)의 행이거나 전체 기간을 나타내는 일정이면 절대 첫날만 넣지 말고 event 1건의 startDate=시작일, endDate=종료일(포함), date=startDate로 전체 기간을 넣으세요. 기간 요약표(B)를 날짜별로 여러 항목으로 쪼개지 마세요. 단, 세부일정·시간표(A)의 시각 있는 행은 한 행이 그 날짜 하루의 일정이므로 endDate=startDate로 두고 문서 머리글의 전체 기간을 적용하지 마세요. 날짜가 전혀 없는 할 일(task)은 기본 예정일 또는 오늘부터 흐름에 맞게 현실적으로 배정하세요.',
        '- [중요 · 시간 규칙] task의 time은 문서에 구체적인 시각이 명시된 경우 그 시각을 24시간제 HH:MM(예: "09:30", "14:00")으로 적으세요. event는 문서에 시각이 명시된 경우에만 startTime·endTime을 HH:MM으로 채우고 allDay=false로 하며(세부일정·시간표(A) 각 행의 "시간" 칸 포함), 시각이 없거나 여러 날 기간 일정(B)이면 절대 시각을 지어내지 말고 allDay=true, startTime="", endTime=""로 두세요. (task용 time 자동 배분은 event에 적용하지 않습니다.)',
        '- [중요 · 목록/태그 정확 매칭 규칙 — task 전용] listTitle은 위 "사용 가능한 목록" 중 각 항목의 성격(업무/개인/여행/장보기 등)에 가장 잘 어울리는 이름 하나를 반드시 정확히 그대로 선택하세요. tagNames는 위 "사용 가능한 태그" 중 내용·분야·장소·성격과 어울리는 태그를 빠짐없이 골라 이름(# 제외)으로 넣으세요(정말 어울리는 태그가 없을 때만 []). event 항목에는 listTitle="", tagNames=[], locationQuery=""로 두세요.',
        TASK_REPEAT_RULE_COMPACT,
        ...DRAFT_SHARED_RULES,
        '- 문서 내용 또는 사용자 요청과 가장 잘 맞는 기존 프로젝트/카테고리가 있으면 targetProjectId, targetNodeId를 채우고 아니면 "".',
        '- 문서의 핵심 내용 요약(주제·주요 일시·주의사항)을 summary에 1~2문장으로 정리해 주세요.'
      ].filter(Boolean).join('\n');

      const parts = [{ text: prompt }];
      if(isPdf){
        const b64 = await fileToBase64(file);
        parts.push({ inlineData: { mimeType: 'application/pdf', data: b64 } });
      } else {
        const rawTxt = await file.text();
        const clipped = rawTxt.length > 40000 ? (rawTxt.slice(0, 40000) + '\n...(이하 생략)') : rawTxt;
        parts.push({ text: `\n[문서 내용]\n${clipped}` });
      }

      const { data } = await runGemini({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
          responseSchema: buildDraftResponseSchema(true)
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      const items = Array.isArray(parsed?.items)
        ? parsed.items.filter(it => it && String(it.title || it.name || it.task || '').trim())
        : [];
      if(!items.length){
        ctx.showNotice('문서에서 추출할 할 일을 찾지 못했어요.');
        return;
      }
      const aiProjId = String(parsed?.targetProjectId || '').trim();
      const aiNodeId = String(parsed?.targetNodeId || '').trim();
      const validProj = activeProjs.find(p => p.id === aiProjId) || activeProjs.find(p => p.id === fallbackProjId) || null;
      let validNodeId = '';
      if(validProj){
        const pNodes = Array.isArray(validProj.nodes) ? validProj.nodes : [];
        if(aiNodeId && pNodes.some(n => n && n.id === aiNodeId && n.type !== 'task')) validNodeId = aiNodeId;
        else if(fallbackNodeId && pNodes.some(n => n && n.id === fallbackNodeId && n.type !== 'task')) validNodeId = fallbackNodeId;
      }
      // v489: 문서 항목 상한(최대 20개)에 딱 맞게 추출됐으면 잘렸을 수 있음을 분명히 알림
      let fileSummary = String(parsed?.summary || `"${fName}"에서 추출한 할 일입니다.`);
      if(items.length >= 20){
        fileSummary += ' (문서 분량이 많아 최대 20개까지만 정리했어요 — 나머지는 나눠서 다시 요청해 주세요.)';
      }
      openDraftApprovalModal(items, fileSummary, defaults, instruction || fName, {
        projectId: validProj ? validProj.id : '',
        nodeId: validNodeId
      });
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || '문서 분석 중 오류가 발생했어요.');
    }
  }

  // ===== 6. 할 일 상세 → AI 하위 할 일(체크리스트) 자동 생성 =====
  async function generateSubtasksForTask(task, onDone){
    const ctx = getCtx();
    if(!task || !String(task.title || '').trim()){
      ctx.showNotice('할 일 제목이 비어 있어요.');
      return;
    }
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const existing = Array.isArray(task.subtasks) ? task.subtasks.map(s => String(s.title || '').trim()).filter(Boolean) : [];
    const loader = showLoadingModal('✨ 체크리스트를 채우고 있어요', `"${String(task.title).slice(0, 22)}"에 맞는 세부 항목을 구성 중입니다…`);
    const prompt = [
      `할 일 제목: ${task.title}`,
      task.description ? `설명: ${task.description}` : '',
      task.date ? `예정일: ${task.date}` : '',
      existing.length ? `이미 등록된 하위 할 일(중복 금지): ${existing.join(', ')}` : '',
      '',
      '위 할 일을 실제로 끝내거나 준비하는 데 필요한 구체적인 체크리스트(하위 할 일) 4~8개를 JSON으로 제안해 주세요.',
      '- 여행·준비물성 할 일이면 실제 챙길 필수 물품·앱·서류를 구체적으로 나열하세요(예: 여권, eSIM/로밍, 알리페이 설치, 멀티어댑터 등).',
      '- 업무·프로젝트성 할 일이면 바로 실행 가능한 짧은 단계로 작성하세요.',
      '- "정보 검색하기", "준비물 알아보기" 같은 막연한 문구는 금지합니다.',
      '- 각 항목은 간결하게(25자 이내 권장) 작성하고 이미 등록된 항목과 겹치지 않게 하세요.'
    ].filter(Boolean).join('\n');
    try{
      const { data } = await runGemini({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.55,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              items: { type: 'ARRAY', items: { type: 'STRING' } }
            },
            required: ['items']
          }
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      const raw = Array.isArray(parsed?.items) ? parsed.items : [];
      const existSet = new Set(existing.map(s => s.toLowerCase()));
      const newTitles = raw
        .map(s => String(s || '').trim())
        .filter(s => s && !existSet.has(s.toLowerCase()));
      if(!newTitles.length){
        ctx.showNotice('추가할 새 체크리스트 항목을 찾지 못했어요.');
        return;
      }
      if(typeof onDone === 'function') onDone(newTitles);
      ctx.showNotice(`✨ 체크리스트 ${newTitles.length}개를 추가했어요.`);
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || '체크리스트 생성 중 오류가 발생했어요.');
    }
  }

  // ===== 8. 밀린 할 일 → AI 자동 재배치(리스케줄링) =====
  async function openRescheduleModal(onApply){
    const ctx = getCtx();
    if(!getApiKey()){
      ctx.showNotice('설정에서 Gemini API 키를 먼저 입력해 주세요.');
      return;
    }
    const today = new Date(ctx.now || new Date());
    today.setHours(0, 0, 0, 0);
    const todayStr = ctx.dayKey(today);
    const overdue = (ctx.tasks || [])
      .filter(t => t && !t.done && !t.isNote && t.date && t.date < todayStr)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if(!overdue.length){
      ctx.showNotice('기한이 지난 할 일이 없어요!');
      return;
    }

    const dowKo = ['일', '월', '화', '수', '목', '금', '토'];
    const weekLoad = [];
    for(let i = 0; i < 8; i++){
      const d = ctx.moveDay(today, i);
      const dk = ctx.dayKey(d);
      const evs = typeof ctx.getEventsForDate === 'function' ? (ctx.getEventsForDate(dk) || []).filter(e => !e.isHoliday) : [];
      const tCnt = (ctx.tasks || []).filter(t => t && !t.done && !t.isNote && t.date === dk).length;
      weekLoad.push(`${dk}(${dowKo[d.getDay()]}) 일정${evs.length}·할일${tCnt}${evs.length ? ' [' + evs.slice(0, 3).map(e => e.title).join(',') + ']' : ''}`);
    }

    const loader = showLoadingModal('✨ 밀린 일정을 정리하고 있어요', `기한 지난 ${overdue.length}개를 캘린더 여유 날짜에 재배치 중입니다…`);
    const overduePayload = overdue.slice(0, 25).map(t => ({
      id: t.id,
      title: t.title,
      oldDate: t.date,
      starred: Boolean(t.starred),
      priority: t.priority || ''
    }));
    const prompt = [
      `오늘 날짜: ${todayStr}`,
      '앞으로 8일간 일정/할 일 혼잡도:',
      weekLoad.join('\n'),
      '',
      `밀린(기한 지난) 할 일 목록: ${JSON.stringify(overduePayload)}`,
      '',
      '위 밀린 할 일들을 오늘부터 7일 후 사이의 날짜(YYYY-MM-DD)로 현실적으로 분산 재배치해 주세요(JSON).',
      '- 중요 표시(starred)·우선순위가 높은 일·오래 밀린 일은 오늘~내일 우선 배치하세요.',
      '- 이미 일정·할 일이 많은 날은 피하고 여유 있는 날로 나누세요.',
      '- 각 항목에 짧은 재배치 이유(reason, 20자 이내)를 적고, 전체 요약을 summary에 1문장으로 적어 주세요.'
    ].join('\n');

    try{
      const { data } = await runGemini({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              summary: { type: 'STRING' },
              plan: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    id: { type: 'STRING' },
                    newDate: { type: 'STRING' },
                    reason: { type: 'STRING' }
                  },
                  required: ['id', 'newDate']
                }
              }
            },
            required: ['plan']
          }
        }
      });
      loader.remove();
      const parsed = extractJson(data);
      const planMap = new Map();
      (Array.isArray(parsed?.plan) ? parsed.plan : []).forEach(p => {
        if(p && p.id && /^\d{4}-\d{2}-\d{2}$/.test(String(p.newDate || ''))) planMap.set(p.id, p);
      });
      const rows = overdue.slice(0, 25).map(t => {
        const p = planMap.get(t.id);
        return {
          id: t.id,
          title: t.title,
          oldDate: t.date,
          newDate: p ? p.newDate : todayStr,
          reason: p ? String(p.reason || '').trim() : '오늘로 이동',
          checked: true
        };
      });

      const back = document.createElement('div');
      back.className = 'modal-back ai-modal-back';
      const renderR = () => {
        const cnt = rows.filter(r => r.checked && /^\d{4}-\d{2}-\d{2}$/.test(r.newDate)).length;
        const rowsHtml = rows.map((r, idx) => `<div class="ai-draft-card${r.checked ? '' : ' unchecked'}">
          <div class="ai-draft-top">
            <input type="checkbox" class="ai-draft-chk" data-rs-chk="${idx}"${r.checked ? ' checked' : ''}>
            <span class="ai-rs-title">${ctx.esc(r.title)}</span>
          </div>
          <div class="ai-rs-meta">
            <span class="ai-rs-old">${ctx.esc(r.oldDate.slice(5))}</span>
            <span class="ai-rs-arrow">→</span>
            <input type="date" class="ai-draft-date ai-rs-date" data-rs-date="${idx}" value="${ctx.esc(r.newDate)}">
            ${r.reason ? `<span class="ai-rs-reason">${ctx.esc(r.reason)}</span>` : ''}
          </div>
        </div>`).join('');

        back.innerHTML = `<div class="modal ai-modal" role="dialog" aria-modal="true">
          <div class="ai-modal-head">
            <h2>✨ 밀린 일정 자동 정리 (${cnt}개 선택)</h2>
            <button type="button" class="day-popover-close" data-ai-close aria-label="닫기">×</button>
          </div>
          <p class="ai-modal-sub">${ctx.esc(parsed?.summary || '캘린더와 할 일 혼잡도를 고려해 날짜를 분산했어요.')}</p>
          <div class="ai-draft-list-wrap">${rowsHtml}</div>
          <div class="actions" style="margin-top:14px">
            <button type="button" class="cancel" data-ai-close>취소</button>
            <button type="button" class="save" id="aiRsCommitBtn"${cnt ? '' : ' disabled'}>선택 항목 날짜 적용 (${cnt})</button>
          </div>
        </div>`;

        back.querySelectorAll('[data-ai-close]').forEach(b => b.onclick = () => back.remove());
        back.querySelectorAll('[data-rs-chk]').forEach(el => {
          el.onchange = () => { rows[Number(el.dataset.rsChk)].checked = el.checked; renderR(); };
        });
        back.querySelectorAll('[data-rs-date]').forEach(el => {
          el.onchange = () => { rows[Number(el.dataset.rsDate)].newDate = el.value; };
        });
        const cBtn = back.querySelector('#aiRsCommitBtn');
        if(cBtn){
          cBtn.onclick = () => {
            const updates = rows.filter(r => r.checked && /^\d{4}-\d{2}-\d{2}$/.test(r.newDate));
            if(!updates.length) return;
            if(typeof onApply === 'function') onApply(updates);
            back.remove();
          };
        }
      };
      back.onclick = e => { if(e.target === back) back.remove(); };
      document.body.appendChild(back);
      renderR();
    }catch(err){
      loader.remove();
      ctx.showNotice(err?.message || '일정 재배치 중 오류가 발생했어요.');
    }
  }

  window.HaruAI = {
    init(ctxFn){ getCtx = ctxFn; },
    isAiMode(){ return aiMode; },
    setAiMode(v){ aiMode = Boolean(v); },
    toggleAiMode(){ aiMode = !aiMode; return aiMode; },
    getApiKey,
    setApiKey,
    getPreferredModel,
    setPreferredModel,
    getBriefingCfg,
    setBriefingCfg,
    testGeminiKey,
    analyzeAndPropose,
    analyzeImageAndPropose,
    analyzeFileAndPropose,
    generateSubtasksForTask,
    openRescheduleModal,
    openAdviceModal,
    openWeeklyBriefingModal,
    maybeAutoOpenWeeklyBriefing,
    startVoiceInput
  };
})();
