/* HaruTodo Journal Module (기록 탭) */
(function(){
  let getState = () => ({});

  const STATE_KEY = 'haru-journal-ui-v1';
  let mode = 'daily'; // 'daily' | 'weekly' | 'monthly' | 'yearly'
  let cursorDate = ''; // YYYY-MM-DD
  let catFilter = ''; // '' | 'work' | 'personal'
  let starFilter = 0; // 0 | 1 | 2 | 3
  let searchQuery = '';
  let draftCategory = 'work';

  function loadUiState(){
    try{
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
      if(['daily','weekly','monthly','yearly'].includes(raw.mode)) mode = raw.mode;
      if(raw.draftCategory === 'work' || raw.draftCategory === 'personal') draftCategory = raw.draftCategory;
    }catch(_){}
  }
  function saveUiState(){
    try{ localStorage.setItem(STATE_KEY, JSON.stringify({ mode, draftCategory })); }catch(_){}
  }

  function ensureCursor(){
    const st = getState();
    const todayKey = st.dayKey ? st.dayKey(st.now || new Date()) : new Date().toISOString().slice(0,10);
    if(!cursorDate || !/^\d{4}-\d{2}-\d{2}$/.test(cursorDate)) cursorDate = todayKey;
    return todayKey;
  }

  function parseYmd(ymd){
    const p = String(ymd || '').split('-').map(Number);
    return new Date(p[0] || 2026, (p[1] || 1) - 1, p[2] || 1);
  }
  function toYmd(d){
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  function addDays(ymd, n){
    const d = parseYmd(ymd);
    d.setDate(d.getDate() + n);
    return toYmd(d);
  }
  function addMonths(ymd, n){
    const d = parseYmd(ymd);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, maxDay));
    return toYmd(d);
  }
  function addYears(ymd, n){
    const d = parseYmd(ymd);
    const day = d.getDate();
    d.setDate(1);
    d.setFullYear(d.getFullYear() + n);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, maxDay));
    return toYmd(d);
  }
  function getWeekRange(ymd){
    const d = parseYmd(ymd);
    const dow = d.getDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMon);
    const days = [];
    for(let i = 0; i < 7; i++){
      const cur = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      days.push(toYmd(cur));
    }
    return days;
  }

  const DOW_KO = ['일','월','화','수','목','금','토'];
  function fmtDateFull(ymd){
    const d = parseYmd(ymd);
    return `${d.getFullYear()}년 ${d.getMonth()+1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
  }
  function fmtDateShort(ymd){
    const d = parseYmd(ymd);
    return `${d.getMonth()+1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
  }
  function starsText(n){
    const s = Math.max(1, Math.min(3, Number(n) || 1));
    return '★'.repeat(s);
  }

  function getLogsMap(){
    const st = getState();
    return (st.dailyLogs && typeof st.dailyLogs === 'object') ? st.dailyLogs : {};
  }
  function getLogsForDate(ymd){
    const map = getLogsMap();
    const arr = map[ymd];
    return Array.isArray(arr) ? arr : [];
  }
  function matchesFilter(item){
    if(catFilter && item.category !== catFilter) return false;
    if(starFilter && (Number(item.stars) || 1) !== starFilter) return false;
    return true;
  }

  function addLogEntry(ymd, text, category, sourceType){
    const st = getState();
    const clean = String(text || '').trim();
    if(!clean) return false;
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? [...map[ymd]] : [];
    if(cur.length >= 3){
      if(st.showNotice) st.showNotice('하루 핵심 기록은 최대 3개까지 작성할 수 있어요.');
      return false;
    }
    const entry = {
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text: clean,
      category: category === 'personal' ? 'personal' : 'work',
      stars: 1,
      sourceType: sourceType === 'event' || sourceType === 'todo' ? sourceType : 'manual',
      createdAt: new Date().toISOString()
    };
    cur.push(entry);
    map[ymd] = cur;
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(st.render) st.render();
    return true;
  }

  function updateLogEntry(ymd, id, patch){
    const st = getState();
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? map[ymd] : [];
    const idx = cur.findIndex(x => x.id === id);
    if(idx < 0) return;
    const next = { ...cur[idx], ...patch };
    next.text = String(next.text || '').trim();
    if(!next.text){
      deleteLogEntry(ymd, id);
      return;
    }
    next.category = next.category === 'personal' ? 'personal' : 'work';
    next.stars = [1, 2, 3].includes(Number(next.stars)) ? Number(next.stars) : 1;
    cur[idx] = next;
    map[ymd] = cur;
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(st.render) st.render();
  }

  function deleteLogEntry(ymd, id){
    const st = getState();
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? map[ymd] : [];
    const filtered = cur.filter(x => x.id !== id);
    if(filtered.length) map[ymd] = filtered;
    else delete map[ymd];
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(st.render) st.render();
  }

  function cycleStars(ymd, id){
    const cur = getLogsForDate(ymd);
    const item = cur.find(x => x.id === id);
    if(!item) return;
    const nextStar = (Number(item.stars) || 1) >= 3 ? 1 : (Number(item.stars) || 1) + 1;
    updateLogEntry(ymd, id, { stars: nextStar });
  }

  function toggleCategory(ymd, id){
    const cur = getLogsForDate(ymd);
    const item = cur.find(x => x.id === id);
    if(!item) return;
    updateLogEntry(ymd, id, { category: item.category === 'work' ? 'personal' : 'work' });
  }

  function stepPeriod(dir){
    if(mode === 'daily') cursorDate = addDays(cursorDate, dir);
    else if(mode === 'weekly') cursorDate = addDays(cursorDate, dir * 7);
    else if(mode === 'monthly') cursorDate = addMonths(cursorDate, dir);
    else if(mode === 'yearly') cursorDate = addYears(cursorDate, dir);
    const st = getState();
    if(st.render) st.render();
  }

  function jumpToDate(ymd, nextMode){
    cursorDate = ymd;
    if(nextMode) mode = nextMode;
    searchQuery = '';
    saveUiState();
    const st = getState();
    if(st.render) st.render();
  }

  function renderFilterChipsHtml(){
    const cats = [
      { id: '', label: '전체' },
      { id: 'work', label: '업무' },
      { id: 'personal', label: '개인' }
    ];
    const stars = [
      { id: 0, label: '전체' },
      { id: 1, label: '★' },
      { id: 2, label: '★★' },
      { id: 3, label: '★★★' }
    ];
    return `<div class="journal-filters">
      <div class="journal-chip-group" role="group" aria-label="구분 필터">
        ${cats.map(c => `<button type="button" class="journal-chip${catFilter===c.id?' active':''}${c.id==='work'?' is-work':c.id==='personal'?' is-personal':''}" data-j-cat="${c.id}">${c.label}</button>`).join('')}
      </div>
      <div class="journal-chip-group" role="group" aria-label="별점 필터">
        ${stars.map(s => `<button type="button" class="journal-chip journal-chip-star${starFilter===s.id?' active':''}" data-j-star="${s.id}">${s.label}</button>`).join('')}
      </div>
    </div>`;
  }

  function renderStatsCardHtml(items, periodLabel){
    const total = items.length;
    let s1 = 0, s2 = 0, s3 = 0, workCnt = 0, personalCnt = 0;
    for(const it of items){
      const st = Number(it.stars) || 1;
      if(st === 3) s3++;
      else if(st === 2) s2++;
      else s1++;
      if(it.category === 'personal') personalCnt++;
      else workCnt++;
    }
    const workPct = total ? Math.round((workCnt / total) * 100) : 0;
    const personalPct = total ? (100 - workPct) : 0;

    return `<section class="journal-stats-card" aria-label="기록 통계">
      <div class="journal-stats-head">
        <span class="journal-stats-title">${periodLabel} 기록 요약</span>
        <span class="journal-stats-total">총 <b>${total}</b>건</span>
      </div>
      <div class="journal-stats-stars">
        <span class="jstat-pill s1">★ ${s1}건</span>
        <span class="jstat-pill s2">★★ ${s2}건</span>
        <span class="jstat-pill s3">★★★ ${s3}건</span>
      </div>
      <div class="journal-balance-wrap">
        <div class="journal-balance-labels">
          <span class="jbal-work">업무 ${workPct}% <small>(${workCnt})</small></span>
          <span class="jbal-personal">개인 ${personalPct}% <small>(${personalCnt})</small></span>
        </div>
        <div class="journal-balance-bar">
          ${total ? `<div class="jbal-seg work" style="width:${workPct}%"></div><div class="jbal-seg personal" style="width:${personalPct}%"></div>` : `<div class="jbal-seg empty" style="width:100%"></div>`}
        </div>
      </div>
    </section>`;
  }

  function renderSlotsEditorHtml(ymd, opts = {}){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const logs = getLogsForDate(ymd);
    const compact = Boolean(opts.compact);
    let html = `<div class="journal-slots${compact?' compact':''}" data-j-slots-date="${esc(ymd)}">`;
    for(let i = 0; i < 3; i++){
      const item = logs[i];
      if(item){
        const isWork = item.category !== 'personal';
        const sVal = Number(item.stars) || 1;
        html += `<div class="journal-slot filled" data-j-slot-id="${esc(item.id)}" data-j-slot-date="${esc(ymd)}">
          <span class="journal-slot-num">${i+1}</span>
          <button type="button" class="jcat-badge ${isWork?'work':'personal'}" data-j-toggle-cat="${esc(item.id)}" data-j-date="${esc(ymd)}" title="구분 전환 (업무/개인)">${isWork?'업무':'개인'}</button>
          <input type="text" class="journal-slot-inp" value="${esc(item.text)}" data-j-edit-id="${esc(item.id)}" data-j-date="${esc(ymd)}" placeholder="기록 내용 입력" aria-label="핵심 기록 ${i+1}">
          <button type="button" class="jstar-btn s${sVal}" data-j-cycle-star="${esc(item.id)}" data-j-date="${esc(ymd)}" title="별점 변경 (★→★★→★★★)">${starsText(sVal)}</button>
          <button type="button" class="jslot-del-btn" data-j-del-id="${esc(item.id)}" data-j-date="${esc(ymd)}" aria-label="기록 삭제" title="삭제">×</button>
        </div>`;
      } else {
        const isNextEmpty = i === logs.length;
        html += `<div class="journal-slot empty${isNextEmpty?' next-empty':''}">
          <span class="journal-slot-num">${i+1}</span>
          ${isNextEmpty ? `
            <button type="button" class="jcat-badge ${draftCategory==='work'?'work':'personal'}" data-j-draft-cat title="새 기록 구분 전환">${draftCategory==='work'?'업무':'개인'}</button>
            <input type="text" class="journal-slot-add-inp" data-j-add-date="${esc(ymd)}" placeholder="오늘의 핵심 기록을 입력하세요..." aria-label="새 핵심 기록 입력">
            <button type="button" class="jslot-add-btn" data-j-add-submit="${esc(ymd)}">추가</button>
          ` : `<span class="journal-slot-placeholder">핵심 기록 ${i+1} (비어 있음)</span>`}
        </div>`;
      }
    }
    html += `</div>`;
    return html;
  }

  function getCompletedTodosForDate(ymd){
    const st = getState();
    const tasks = Array.isArray(st.tasks) ? st.tasks : [];
    const dk = st.dayKey || toYmd;
    return tasks.filter(t => {
      if(!t || !t.done) return false;
      if(t.completedAt){
        const cd = new Date(t.completedAt);
        if(!isNaN(cd.getTime())) return dk(cd) === ymd;
      }
      return t.date === ymd;
    });
  }

  function renderDailyViewHtml(todayKey){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const logs = getLogsForDate(cursorDate);
    const events = st.getEventsForDate ? st.getEventsForDate(cursorDate) : [];
    const doneTodos = getCompletedTodosForDate(cursorDate);
    const isToday = cursorDate === todayKey;

    const eventsHtml = events.length ? events.map((ev, idx) => {
      const cat = st.getEventCategory ? st.getEventCategory(ev) : 'work';
      const timeStr = ev.allDay ? '종일' : (ev.time ? (ev.endTime ? `${ev.time}~${ev.endTime}` : ev.time) : '');
      return `<div class="journal-import-row">
        <div class="journal-import-main">
          <span class="jcat-mini ${cat==='personal'?'personal':'work'}">${cat==='personal'?'개인':'업무'}</span>
          <span class="journal-import-title">${esc(ev.title || '(제목 없음)')}</span>
          ${timeStr ? `<span class="journal-import-meta">${esc(timeStr)}</span>` : ''}
        </div>
        <button type="button" class="journal-import-btn" data-j-import-text="${esc(ev.title||'')}" data-j-import-cat="${cat==='personal'?'personal':'work'}" data-j-import-src="event">+ 기록</button>
      </div>`;
    }).join('') : `<div class="journal-import-empty">이 날 예정된 캘린더 일정이 없어요.</div>`;

    const todosHtml = doneTodos.length ? doneTodos.map(t => {
      const cat = st.getTaskCategory ? st.getTaskCategory(t) : 'work';
      return `<div class="journal-import-row">
        <div class="journal-import-main">
          <span class="jcat-mini ${cat==='personal'?'personal':'work'}">${cat==='personal'?'개인':'업무'}</span>
          <span class="journal-import-title">${esc(t.title || '(제목 없음)')}</span>
        </div>
        <button type="button" class="journal-import-btn" data-j-import-text="${esc(t.title||'')}" data-j-import-cat="${cat==='personal'?'personal':'work'}" data-j-import-src="todo">+ 기록</button>
      </div>`;
    }).join('') : `<div class="journal-import-empty">이 날 완료된 할 일이 없어요.</div>`;

    return `<div class="journal-daily-wrap">
      <section class="journal-card">
        <div class="journal-card-head">
          <span class="journal-card-title">✨ 하루 핵심 기록 <small>${logs.length} / 3</small></span>
          ${isToday ? '<span class="journal-today-pill">오늘</span>' : ''}
        </div>
        ${renderSlotsEditorHtml(cursorDate)}
      </section>

      <section class="journal-card journal-import-card">
        <div class="journal-import-block">
          <div class="journal-import-head">
            <span>📅 이 날의 일정</span>
            <small>${events.length}건</small>
          </div>
          <div class="journal-import-list">${eventsHtml}</div>
        </div>
        <div class="journal-import-divider"></div>
        <div class="journal-import-block">
          <div class="journal-import-head">
            <span>✅ 완료된 할 일</span>
            <small>${doneTodos.length}건</small>
          </div>
          <div class="journal-import-list">${todosHtml}</div>
        </div>
      </section>

      ${renderStatsCardHtml(logs, '일간')}
    </div>`;
  }

  function renderWeeklyViewHtml(todayKey){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const weekDays = getWeekRange(cursorDate);
    const allWeekItems = [];
    const cardsHtml = weekDays.map(ymd => {
      const d = parseYmd(ymd);
      const dow = d.getDay();
      const rawLogs = getLogsForDate(ymd);
      const filtered = rawLogs.filter(matchesFilter);
      filtered.forEach(x => allWeekItems.push(x));
      const isToday = ymd === todayKey;
      const dowCls = dow === 0 ? ' is-sun' : dow === 6 ? ' is-sat' : '';
      return `<div class="journal-week-day-card${isToday?' is-today':''}${filtered.length?' has-logs':''}">
        <div class="journal-week-day-head" data-j-jump-day="${ymd}" role="button" tabindex="0">
          <div class="journal-week-day-left">
            <span class="journal-week-dow${dowCls}">${DOW_KO[dow]}</span>
            <span class="journal-week-date">${d.getMonth()+1}월 ${d.getDate()}일</span>
            ${isToday ? '<span class="journal-today-pill">오늘</span>' : ''}
          </div>
          <span class="journal-week-cnt">${filtered.length ? filtered.length + '건 ›' : '+ 작성'}</span>
        </div>
        ${filtered.length ? `<div class="journal-week-log-list">${filtered.map(item => {
          const isWork = item.category !== 'personal';
          const sVal = Number(item.stars) || 1;
          return `<div class="journal-log-line">
            <button type="button" class="jcat-badge ${isWork?'work':'personal'}" data-j-toggle-cat="${esc(item.id)}" data-j-date="${ymd}">${isWork?'업무':'개인'}</button>
            <span class="journal-log-text" data-j-jump-day="${ymd}">${esc(item.text)}</span>
            <button type="button" class="jstar-btn s${sVal}" data-j-cycle-star="${esc(item.id)}" data-j-date="${ymd}">${starsText(sVal)}</button>
          </div>`;
        }).join('')}</div>` : ''}
      </div>`;
    }).join('');

    return `<div class="journal-weekly-wrap">
      ${renderFilterChipsHtml()}
      <div class="journal-week-list">${cardsHtml}</div>
      ${renderStatsCardHtml(allWeekItems, '주간')}
    </div>`;
  }

  function renderMonthlyViewHtml(todayKey){
    const st = getState();
    const d = parseYmd(cursorDate);
    const y = d.getFullYear(), m = d.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const ymPrefix = `${y}-${String(m+1).padStart(2,'0')}-`;
    const allMonthItems = [];

    const cells = [];
    for(let i = 0; i < firstDow; i++) cells.push('<div class="jcal-cell empty"></div>');
    for(let day = 1; day <= daysInMonth; day++){
      const ymd = ymPrefix + String(day).padStart(2, '0');
      const dow = (firstDow + day - 1) % 7;
      const filtered = getLogsForDate(ymd).filter(matchesFilter);
      filtered.forEach(x => allMonthItems.push(x));
      let maxStar = 0;
      for(const it of filtered){
        const sv = Number(it.stars) || 1;
        if(sv > maxStar) maxStar = sv;
      }
      const isSelected = ymd === cursorDate;
      const isToday = ymd === todayKey;
      const dowCls = dow === 0 ? ' is-sun' : dow === 6 ? ' is-sat' : '';
      let markHtml = '<span class="jcal-mark-empty"></span>';
      if(maxStar === 3) markHtml = '<span class="jcal-mark jcal-mark-3" title="★★★ 핵심 기록">★</span>';
      else if(maxStar === 2) markHtml = '<span class="jcal-mark jcal-mark-2" title="★★ 중요 기록"></span>';
      else if(maxStar === 1) markHtml = '<span class="jcal-mark jcal-mark-1" title="★ 기록"></span>';

      cells.push(`<button type="button" class="jcal-cell${isSelected?' selected':''}${isToday?' today':''}${dowCls}" data-j-select-day="${ymd}">
        <span class="jcal-day-num">${day}</span>
        ${markHtml}
      </button>`);
    }

    return `<div class="journal-monthly-wrap">
      ${renderFilterChipsHtml()}
      <section class="journal-card jcal-card">
        <div class="jcal-weekdays">
          <span class="is-sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="is-sat">토</span>
        </div>
        <div class="jcal-grid">${cells.join('')}</div>
        <div class="jcal-legend">
          <span><i class="jcal-mark jcal-mark-1"></i> ★</span>
          <span><i class="jcal-mark jcal-mark-2"></i> ★★</span>
          <span><i class="jcal-mark jcal-mark-3">★</i> ★★★</span>
        </div>
      </section>

      <section class="journal-card journal-month-detail">
        <div class="journal-card-head">
          <span class="journal-card-title">${fmtDateFull(cursorDate)}</span>
          <button type="button" class="journal-link-btn" data-j-jump-day="${cursorDate}">일정·할일 불러오기 ›</button>
        </div>
        ${renderSlotsEditorHtml(cursorDate, { compact: true })}
      </section>

      ${renderStatsCardHtml(allMonthItems, '월간')}
    </div>`;
  }

  function renderYearlyViewHtml(){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const y = parseYmd(cursorDate).getFullYear();
    const yearPrefix = `${y}-`;
    const map = getLogsMap();
    const monthStats = Array.from({ length: 12 }, () => ({ total: 0, star3: 0 }));
    const timelineItems = [];

    Object.keys(map).sort().reverse().forEach(ymd => {
      if(!ymd.startsWith(yearPrefix)) return;
      const mIdx = Number(ymd.slice(5, 7)) - 1;
      if(mIdx < 0 || mIdx > 11) return;
      const arr = Array.isArray(map[ymd]) ? map[ymd] : [];
      arr.forEach(item => {
        if(!matchesFilter(item)) return;
        monthStats[mIdx].total++;
        if((Number(item.stars) || 1) === 3) monthStats[mIdx].star3++;
        timelineItems.push({ ymd, item });
      });
    });

    const curMonthIdx = parseYmd(cursorDate).getMonth();
    const gridHtml = monthStats.map((ms, idx) => {
      const mStr = String(idx + 1).padStart(2, '0');
      const density = ms.total === 0 ? 0 : ms.total <= 5 ? 1 : ms.total <= 15 ? 2 : 3;
      return `<button type="button" class="jyear-month-card density-${density}${idx===curMonthIdx?' is-cur':''}" data-j-jump-month="${y}-${mStr}-01">
        <div class="jyear-m-name">${idx + 1}월</div>
        <div class="jyear-m-cnt">${ms.total}건</div>
        <div class="jyear-m-star3">${ms.star3 > 0 ? '★★★ ' + ms.star3 : '&nbsp;'}</div>
      </button>`;
    }).join('');

    const timelineTitle = starFilter === 3
      ? `🏆 ${y}년 핵심 사건 연표 (★★★)`
      : `📜 ${y}년 기록 타임라인`;

    const timelineHtml = timelineItems.length ? timelineItems.map(({ ymd, item }) => {
      const isWork = item.category !== 'personal';
      const sVal = Number(item.stars) || 1;
      return `<div class="jtimeline-row" data-j-jump-day="${ymd}" role="button" tabindex="0">
        <div class="jtimeline-date">${fmtDateShort(ymd)}</div>
        <div class="jtimeline-body">
          <span class="jcat-mini ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
          <span class="jtimeline-text">${esc(item.text)}</span>
          <span class="jstar-mini s${sVal}">${starsText(sVal)}</span>
        </div>
      </div>`;
    }).join('') : `<div class="journal-import-empty">${starFilter === 3 ? '아직 ★★★ 핵심 사건 기록이 없어요.' : '조건에 맞는 연간 기록이 없어요.'}</div>`;

    return `<div class="journal-yearly-wrap">
      ${renderFilterChipsHtml()}
      <section class="journal-card">
        <div class="journal-card-head">
          <span class="journal-card-title">${y}년 월별 기록</span>
          <small style="color:var(--muted)">월을 누르면 월간 보기로 이동</small>
        </div>
        <div class="jyear-grid">${gridHtml}</div>
      </section>

      ${renderStatsCardHtml(timelineItems.map(x => x.item), `${y}년`)}

      <section class="journal-card">
        <div class="journal-card-head">
          <span class="journal-card-title">${timelineTitle}</span>
          <small style="color:var(--muted)">${timelineItems.length}건</small>
        </div>
        <div class="jtimeline-list">${timelineHtml}</div>
      </section>
    </div>`;
  }

  function buildSearchResultsHtml(q){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const clean = String(q || '').trim().toLowerCase();
    if(!clean) return '';
    const map = getLogsMap();
    const hits = [];
    Object.keys(map).sort().reverse().forEach(ymd => {
      const arr = Array.isArray(map[ymd]) ? map[ymd] : [];
      arr.forEach(item => {
        if(String(item.text || '').toLowerCase().includes(clean)){
          hits.push({ ymd, item });
        }
      });
    });
    if(!hits.length){
      return `<div class="journal-search-empty">“${esc(q)}”에 해당하는 기록이 없어요.</div>`;
    }
    return `<div class="journal-search-count">검색 결과 ${hits.length}건</div>` + hits.slice(0, 80).map(({ ymd, item }) => {
      const isWork = item.category !== 'personal';
      const sVal = Number(item.stars) || 1;
      return `<button type="button" class="journal-search-hit" data-j-jump-day="${ymd}">
        <div class="jhit-top">
          <span class="jhit-date">${fmtDateFull(ymd)}</span>
          <span class="jhit-badges">
            <span class="jcat-mini ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
            <span class="jstar-mini s${sVal}">${starsText(sVal)}</span>
          </span>
        </div>
        <div class="jhit-text">${esc(item.text)}</div>
      </button>`;
    }).join('');
  }

  function getPeriodHeading(){
    if(mode === 'daily') return fmtDateFull(cursorDate);
    if(mode === 'weekly'){
      const days = getWeekRange(cursorDate);
      const a = parseYmd(days[0]), b = parseYmd(days[6]);
      return `${a.getMonth()+1}월 ${a.getDate()}일 ~ ${b.getMonth()+1}월 ${b.getDate()}일`;
    }
    if(mode === 'monthly'){
      const d = parseYmd(cursorDate);
      return `${d.getFullYear()}년 ${d.getMonth()+1}월`;
    }
    const d = parseYmd(cursorDate);
    return `${d.getFullYear()}년`;
  }

  function renderView(){
    const st = getState();
    const isActive = st.view === 'journal';
    const todayKey = ensureCursor();
    const esc = st.esc || (s => String(s || ''));
    const ico = st.THINGS_ICONS?.journal ? st.THINGS_ICONS.journal(22) : '';

    if(!isActive) return '<section class="view journal-view" id="journalView"></section>';

    const modes = [
      { id: 'daily', label: '일간' },
      { id: 'weekly', label: '주간' },
      { id: 'monthly', label: '월간' },
      { id: 'yearly', label: '연간' }
    ];

    let bodyHtml = '';
    if(mode === 'daily') bodyHtml = renderDailyViewHtml(todayKey);
    else if(mode === 'weekly') bodyHtml = renderWeeklyViewHtml(todayKey);
    else if(mode === 'monthly') bodyHtml = renderMonthlyViewHtml(todayKey);
    else bodyHtml = renderYearlyViewHtml();

    const searchResHtml = searchQuery.trim() ? buildSearchResultsHtml(searchQuery) : '';

    return `<section class="view journal-view active" id="journalView">
      <div class="heading journal-heading">
        <div><h1><span class="heading-ico">${ico}</span>기록</h1></div>
        <button type="button" class="journal-today-btn" data-j-today>오늘</button>
      </div>

      <div class="journal-top-controls">
        <div class="journal-search-box">
          <span class="journal-search-ico" aria-hidden="true">🔍</span>
          <input type="search" id="journalSearchInp" class="journal-search-inp" value="${esc(searchQuery)}" placeholder="과거 기록 키워드 검색..." autocomplete="off">
          <button type="button" class="journal-search-clear" id="journalSearchClear" ${searchQuery ? '' : 'hidden'} aria-label="검색어 지우기">×</button>
        </div>

        <div class="journal-seg" role="tablist" aria-label="기록 기간 선택">
          ${modes.map(m => `<button type="button" role="tab" aria-selected="${mode===m.id?'true':'false'}" class="journal-seg-btn${mode===m.id?' active':''}" data-j-mode="${m.id}">${m.label}</button>`).join('')}
        </div>

        <div class="journal-period-nav">
          <button type="button" class="journal-nav-arrow" data-j-step="-1" aria-label="이전 기간">‹</button>
          <div class="journal-period-label">${getPeriodHeading()}</div>
          <button type="button" class="journal-nav-arrow" data-j-step="1" aria-label="다음 기간">›</button>
        </div>
      </div>

      <div class="tab-scroll-area journal-swipe-area" id="journalSwipeArea">
        <div class="journal-search-results" id="journalSearchResults" ${searchQuery.trim() ? '' : 'hidden'}>${searchResHtml}</div>
        <div class="journal-body-content" id="journalBodyContent" ${searchQuery.trim() ? 'hidden' : ''}>${bodyHtml}</div>
      </div>
    </section>`;
  }

  function bindSearchResultClicks(container){
    container.querySelectorAll('[data-j-jump-day]').forEach(el => {
      el.onclick = () => jumpToDate(el.dataset.jJumpDay, 'daily');
    });
  }

  function bind(){
    const root = document.getElementById('journalView');
    if(!root || !root.classList.contains('active')) return;
    const st = getState();

    // Today button
    const todayBtn = root.querySelector('[data-j-today]');
    if(todayBtn) todayBtn.onclick = () => {
      const todayKey = st.dayKey ? st.dayKey(st.now || new Date()) : toYmd(new Date());
      cursorDate = todayKey;
      searchQuery = '';
      if(st.render) st.render();
    };

    // Mode tabs
    root.querySelectorAll('[data-j-mode]').forEach(btn => {
      btn.onclick = () => {
        mode = btn.dataset.jMode;
        saveUiState();
        if(st.render) st.render();
      };
    });

    // Prev/Next arrows
    root.querySelectorAll('[data-j-step]').forEach(btn => {
      btn.onclick = () => stepPeriod(Number(btn.dataset.jStep) || 0);
    });

    // Search input (IME-safe live update without re-rendering input)
    const searchInp = root.querySelector('#journalSearchInp');
    const searchClear = root.querySelector('#journalSearchClear');
    const searchResBox = root.querySelector('#journalSearchResults');
    const bodyBox = root.querySelector('#journalBodyContent');
    const syncSearchUi = () => {
      const q = searchInp ? searchInp.value : '';
      searchQuery = q;
      if(searchClear) searchClear.hidden = !q;
      if(q.trim()){
        if(searchResBox){
          searchResBox.innerHTML = buildSearchResultsHtml(q);
          searchResBox.hidden = false;
          bindSearchResultClicks(searchResBox);
        }
        if(bodyBox) bodyBox.hidden = true;
      } else {
        if(searchResBox){ searchResBox.innerHTML = ''; searchResBox.hidden = true; }
        if(bodyBox) bodyBox.hidden = false;
      }
    };
    if(searchInp){
      searchInp.addEventListener('input', syncSearchUi);
    }
    if(searchClear){
      searchClear.onclick = () => {
        if(searchInp){ searchInp.value = ''; searchInp.focus(); }
        syncSearchUi();
      };
    }
    if(searchResBox && !searchResBox.hidden) bindSearchResultClicks(searchResBox);

    // Filter chips
    root.querySelectorAll('[data-j-cat]').forEach(btn => {
      btn.onclick = () => { catFilter = btn.dataset.jCat || ''; if(st.render) st.render(); };
    });
    root.querySelectorAll('[data-j-star]').forEach(btn => {
      btn.onclick = () => { starFilter = Number(btn.dataset.jStar) || 0; if(st.render) st.render(); };
    });

    // Draft category toggle
    root.querySelectorAll('[data-j-draft-cat]').forEach(btn => {
      btn.onclick = () => {
        draftCategory = draftCategory === 'work' ? 'personal' : 'work';
        saveUiState();
        btn.classList.toggle('work', draftCategory === 'work');
        btn.classList.toggle('personal', draftCategory === 'personal');
        btn.textContent = draftCategory === 'work' ? '업무' : '개인';
      };
    });

    // Add new log entry
    root.querySelectorAll('[data-j-add-submit]').forEach(btn => {
      btn.onclick = () => {
        const ymd = btn.dataset.jAddSubmit;
        const inp = root.querySelector(`.journal-slot-add-inp[data-j-add-date="${ymd}"]`);
        if(inp && inp.value.trim()) addLogEntry(ymd, inp.value, draftCategory, 'manual');
      };
    });
    root.querySelectorAll('.journal-slot-add-inp').forEach(inp => {
      inp.addEventListener('keydown', e => {
        if(e.key === 'Enter' && !e.isComposing){
          e.preventDefault();
          const ymd = inp.dataset.jAddDate;
          if(inp.value.trim()) addLogEntry(ymd, inp.value, draftCategory, 'manual');
        }
      });
    });

    // Inline edit existing log entry
    root.querySelectorAll('.journal-slot-inp').forEach(inp => {
      let orig = inp.value;
      const commit = () => {
        const val = inp.value.trim();
        if(val === orig) return;
        orig = val;
        updateLogEntry(inp.dataset.jDate, inp.dataset.jEditId, { text: val });
      };
      inp.addEventListener('blur', commit);
      inp.addEventListener('keydown', e => {
        if(e.key === 'Enter' && !e.isComposing){
          e.preventDefault();
          inp.blur();
        }
      });
    });

    // Category badge toggle, star cycle, delete
    root.querySelectorAll('[data-j-toggle-cat]').forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); toggleCategory(btn.dataset.jDate, btn.dataset.jToggleCat); };
    });
    root.querySelectorAll('[data-j-cycle-star]').forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); cycleStars(btn.dataset.jDate, btn.dataset.jCycleStar); };
    });
    root.querySelectorAll('[data-j-del-id]').forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); deleteLogEntry(btn.dataset.jDate, btn.dataset.jDelId); };
    });

    // Import event or completed todo
    root.querySelectorAll('[data-j-import-text]').forEach(btn => {
      btn.onclick = () => {
        addLogEntry(cursorDate, btn.dataset.jImportText, btn.dataset.jImportCat, btn.dataset.jImportSrc);
      };
    });

    // Jump to day (from weekly / monthly / yearly timeline)
    root.querySelectorAll('[data-j-jump-day]').forEach(el => {
      el.onclick = () => jumpToDate(el.dataset.jJumpDay, 'daily');
    });

    // Select day in monthly mini calendar (stay in monthly view)
    root.querySelectorAll('[data-j-select-day]').forEach(btn => {
      btn.onclick = () => {
        cursorDate = btn.dataset.jSelectDay;
        if(st.render) st.render();
      };
    });

    // Jump to month from yearly 12-month grid
    root.querySelectorAll('[data-j-jump-month]').forEach(btn => {
      btn.onclick = () => jumpToDate(btn.dataset.jJumpMonth, 'monthly');
    });

    // Touch swipe left/right (angle-guarded against vertical scroll)
    const swipeEl = root.querySelector('#journalSwipeArea');
    if(swipeEl){
      let sx = 0, sy = 0, tracking = false;
      swipeEl.addEventListener('touchstart', e => {
        if(e.touches.length !== 1) return;
        const tag = (e.target && e.target.tagName) || '';
        if(tag === 'INPUT' || tag === 'TEXTAREA') return;
        sx = e.touches[0].clientX;
        sy = e.touches[0].clientY;
        tracking = true;
      }, { passive: true });
      swipeEl.addEventListener('touchend', e => {
        if(!tracking || !e.changedTouches.length) return;
        tracking = false;
        if(searchQuery.trim()) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        if(Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.45){
          stepPeriod(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    }
  }

  window.HaruJournal = {
    init(stateGetter){
      getState = stateGetter;
      loadUiState();
      ensureCursor();
    },
    renderView,
    bind
  };
})();
