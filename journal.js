/* HaruTodo Journal Module (기록 탭) */
(function(){
  let getState = () => ({});

  const STATE_KEY = 'haru-journal-ui-v1';
  let mode = 'daily'; // 'daily' | 'weekly' | 'monthly' | 'yearly' | 'past'
  let cursorDate = ''; // YYYY-MM-DD
  let catFilter = ''; // '' | 'work' | 'personal'
  let starFilter = 0; // 0 | 1 | 2 | 3
  let searchQuery = '';
  let draftCategory = 'work';
  let monthSelectedDay = '';
  let yearChartMode = 'stars'; // 'stars' | 'category'
  let yearStar3Cat = ''; // '' | 'work' | 'personal'
  let switching = false;

  function loadUiState(){
    try{
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
      if(['daily','weekly','monthly','yearly','past'].includes(raw.mode)) mode = raw.mode;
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
  function shiftCursor(ymd, m, dir){
    if(m === 'daily' || m === 'past') return addDays(ymd, dir);
    if(m === 'weekly') return addDays(ymd, dir * 7);
    if(m === 'monthly') return addMonths(ymd, dir);
    return addYears(ymd, dir);
  }
  function getWeekRange(ymd){
    const d = parseYmd(ymd);
    const dow = d.getDay();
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

  function addLogEntry(ymd, text, category, sourceType, skipRender){
    const st = getState();
    const clean = String(text || '').trim();
    if(!clean) return false;
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? [...map[ymd]] : [];
    if(cur.length >= 3){
      if(!skipRender && st.showNotice) st.showNotice('하루 핵심 기록은 최대 3개까지 작성할 수 있어요.');
      return false;
    }
    const entry = {
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text: clean,
      category: category === 'personal' ? 'personal' : 'work',
      stars: 1,
      sourceType: sourceType === 'event' || sourceType === 'todo' ? sourceType : 'manual',
      createdAt: Date.now()
    };
    cur.push(entry);
    map[ymd] = cur;
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(!skipRender && st.render) st.render();
    return true;
  }

  function updateLogEntry(ymd, id, patch, skipRender){
    const st = getState();
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? map[ymd] : [];
    const idx = cur.findIndex(x => x.id === id);
    if(idx < 0) return;
    const next = { ...cur[idx], ...patch };
    next.text = String(next.text || '').trim();
    if(!next.text){
      deleteLogEntry(ymd, id, skipRender);
      return;
    }
    next.category = next.category === 'personal' ? 'personal' : 'work';
    next.stars = [1, 2, 3].includes(Number(next.stars)) ? Number(next.stars) : 1;
    cur[idx] = next;
    map[ymd] = cur;
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(!skipRender && st.render) st.render();
  }

  function deleteLogEntry(ymd, id, skipRender){
    const st = getState();
    const map = getLogsMap();
    const cur = Array.isArray(map[ymd]) ? map[ymd] : [];
    const filtered = cur.filter(x => x.id !== id);
    if(filtered.length) map[ymd] = filtered;
    else delete map[ymd];
    if(st.saveDailyLogs) st.saveDailyLogs();
    if(!skipRender && st.render) st.render();
  }

  function openLogDetailModal(ymd, id){
    flushPendingDrafts();
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const logs = getLogsForDate(ymd);
    const item = logs.find(x => x.id === id);
    if(!item) return;

    let editCat = item.category === 'personal' ? 'personal' : 'work';
    let editStars = [1, 2, 3].includes(Number(item.stars)) ? Number(item.stars) : 1;

    document.querySelector('.journal-detail-back')?.remove();
    const back = document.createElement('div');
    back.className = 'modal-back journal-detail-back';
    back.innerHTML = `<div class="modal journal-detail-modal" role="dialog" aria-modal="true" aria-label="기록 상세정보">
      <div class="jmodal-head">
        <div>
          <div class="jmodal-date">${esc(fmtDateFull(ymd))}</div>
          <h2>기록 상세정보</h2>
        </div>
        <button type="button" class="jmodal-close" data-jmodal-close aria-label="닫기">×</button>
      </div>
      <div class="jmodal-controls">
        <div class="jmodal-ctrl-row">
          <span class="jmodal-lbl">구분</span>
          <div class="jmodal-seg">
            <button type="button" class="jmodal-pill work${editCat==='work'?' active':''}" data-jm-cat="work">업무</button>
            <button type="button" class="jmodal-pill personal${editCat==='personal'?' active':''}" data-jm-cat="personal">개인</button>
          </div>
        </div>
        <div class="jmodal-ctrl-row">
          <span class="jmodal-lbl">중요도</span>
          <div class="jmodal-seg">
            <button type="button" class="jmodal-pill star${editStars===1?' active':''}" data-jm-star="1">★</button>
            <button type="button" class="jmodal-pill star${editStars===2?' active':''}" data-jm-star="2">★★</button>
            <button type="button" class="jmodal-pill star${editStars===3?' active':''}" data-jm-star="3">★★★</button>
          </div>
        </div>
      </div>
      <label class="jmodal-lbl" for="journalDetailText" style="display:block;margin-bottom:6px">기록 내용</label>
      <textarea id="journalDetailText" class="jmodal-textarea" rows="5" placeholder="기록 내용을 입력하세요...">${esc(item.text)}</textarea>
      <div class="jmodal-actions">
        <button type="button" class="danger jmodal-del-btn" data-jm-delete>삭제</button>
        <div class="jmodal-actions-right">
          <button type="button" class="cancel" data-jmodal-close>취소</button>
          <button type="button" class="save" data-jm-save>저장</button>
        </div>
      </div>
    </div>`;

    document.body.appendChild(back);
    const closeModal = () => {
      document.removeEventListener('keydown', onKey);
      back.remove();
    };
    const onKey = e => { if(e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', onKey);
    back.onclick = e => { if(e.target === back) closeModal(); };
    back.querySelectorAll('[data-jmodal-close]').forEach(b => b.onclick = closeModal);

    back.querySelectorAll('[data-jm-cat]').forEach(b => {
      b.onclick = () => {
        editCat = b.dataset.jmCat === 'personal' ? 'personal' : 'work';
        back.querySelectorAll('[data-jm-cat]').forEach(x => x.classList.toggle('active', x.dataset.jmCat === editCat));
      };
    });
    back.querySelectorAll('[data-jm-star]').forEach(b => {
      b.onclick = () => {
        editStars = Number(b.dataset.jmStar) || 1;
        back.querySelectorAll('[data-jm-star]').forEach(x => x.classList.toggle('active', Number(x.dataset.jmStar) === editStars));
      };
    });

    const ta = back.querySelector('#journalDetailText');
    const saveBtn = back.querySelector('[data-jm-save]');
    if(saveBtn){
      saveBtn.onclick = () => {
        const nextText = String(ta?.value || '').trim();
        if(!nextText){
          if(st.showNotice) st.showNotice('기록 내용을 입력해 주세요.');
          return;
        }
        updateLogEntry(ymd, id, { text: nextText, category: editCat, stars: editStars });
        closeModal();
      };
    }
    const delBtn = back.querySelector('[data-jm-delete]');
    if(delBtn){
      delBtn.onclick = () => {
        if(!confirm('이 기록을 삭제할까요?')) return;
        deleteLogEntry(ymd, id);
        closeModal();
      };
    }
  }

  function flushPendingDrafts(){
    const root = document.getElementById('journalView');
    if(!root) return false;
    let savedAny = false;
    root.querySelectorAll('.journal-panel.current .journal-slot-add-inp').forEach(inp => {
      const val = inp.value.trim();
      if(val){
        inp.value = '';
        if(addLogEntry(inp.dataset.jAddDate, val, draftCategory, 'manual', true)) savedAny = true;
      }
    });
    return savedAny;
  }

  function cycleStars(ymd, id){
    flushPendingDrafts();
    const cur = getLogsForDate(ymd);
    const item = cur.find(x => x.id === id);
    if(!item) return;
    const nextStar = (Number(item.stars) || 1) >= 3 ? 1 : (Number(item.stars) || 1) + 1;
    updateLogEntry(ymd, id, { stars: nextStar });
  }

  function toggleCategory(ymd, id){
    flushPendingDrafts();
    const cur = getLogsForDate(ymd);
    const item = cur.find(x => x.id === id);
    if(!item) return;
    updateLogEntry(ymd, id, { category: item.category === 'work' ? 'personal' : 'work' });
  }

  function animateStepPeriod(dir){
    if(switching || !dir) return;
    flushPendingDrafts();
    monthSelectedDay = '';
    const track = document.querySelector('#journalView .journal-track');
    const nextDate = shiftCursor(cursorDate, mode, dir);
    const st = getState();
    if(!track){
      cursorDate = nextDate;
      if(st.render) st.render();
      return;
    }
    switching = true;
    track.style.transition = 'transform .24s cubic-bezier(.22,.8,.36,1)';
    track.style.transform = dir > 0 ? 'translate3d(-66.666667%,0,0)' : 'translate3d(0,0,0)';
    setTimeout(() => {
      cursorDate = nextDate;
      switching = false;
      if(st.render) st.render();
    }, 245);
  }

  function blurActiveInput(){
    try{
      const ae = document.activeElement;
      if(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) ae.blur();
    }catch(_){}
    document.body.classList.remove('kb-open');
  }

  function jumpToDate(ymd, nextMode){
    flushPendingDrafts();
    blurActiveInput();
    monthSelectedDay = '';
    cursorDate = ymd;
    if(nextMode) mode = nextMode;
    searchQuery = '';
    saveUiState();
    const st = getState();
    if(st.render) st.render();
    setTimeout(() => document.body.classList.remove('kb-open'), 60);
  }

  function getMode(){ return mode; }
  function setMode(nextMode){
    if(!['daily','weekly','monthly','yearly','past'].includes(nextMode)) return false;
    if(mode === nextMode) return false;
    flushPendingDrafts();
    blurActiveInput();
    mode = nextMode;
    monthSelectedDay = '';
    saveUiState();
    return true;
  }

  function goToday(){
    flushPendingDrafts();
    blurActiveInput();
    const st = getState();
    const todayKey = st.dayKey ? st.dayKey(st.now || new Date()) : toYmd(new Date());
    cursorDate = todayKey;
    monthSelectedDay = '';
    searchQuery = '';
    if(st.render) st.render();
    const panel = document.querySelector('#journalView .journal-panel.current');
    if(panel) panel.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderFilterChipsHtml(){
    const cats = [
      { id: 'work', label: '업무' },
      { id: 'personal', label: '개인' }
    ];
    const stars = [
      { id: 1, label: '★' },
      { id: 2, label: '★★' },
      { id: 3, label: '★★★' }
    ];
    return `<div class="journal-filters">
      <div class="journal-chip-group" role="group" aria-label="구분 필터">
        ${cats.map(c => `<button type="button" class="journal-chip${catFilter===c.id?' active':''}${c.id==='work'?' is-work':' is-personal'}" data-j-cat="${c.id}">${c.label}</button>`).join('')}
      </div>
      <span class="journal-filter-sep" aria-hidden="true"></span>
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
    const readonly = Boolean(opts.readonly);
    let html = `<div class="journal-slots${compact?' compact':''}" data-j-slots-date="${esc(ymd)}">`;
    for(let i = 0; i < 3; i++){
      const item = logs[i];
      if(item){
        const isWork = item.category !== 'personal';
        const sVal = Number(item.stars) || 1;
        html += `<div class="journal-slot filled" data-j-open-detail="${esc(item.id)}" data-j-date="${esc(ymd)}" role="button" tabindex="0">
          <span class="journal-slot-num">${i+1}</span>
          <span class="jcat-badge ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
          <div class="journal-slot-text">${esc(item.text)}</div>
          <span class="jstar-btn s${sVal}">${starsText(sVal)}</span>
        </div>`;
      } else {
        const isNextEmpty = i === logs.length;
        html += `<div class="journal-slot empty${isNextEmpty?' next-empty':''}">
          <span class="journal-slot-num">${i+1}</span>
          ${isNextEmpty ? `
            <button type="button" class="jcat-badge ${draftCategory==='work'?'work':'personal'}" data-j-draft-cat title="새 기록 구분 전환">${draftCategory==='work'?'업무':'개인'}</button>
            <input type="text" class="journal-slot-add-inp" data-j-add-date="${esc(ymd)}" placeholder="오늘의 핵심 기록을 입력하세요..." aria-label="새 핵심 기록 입력"${readonly?' tabindex="-1"':''}>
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

  function renderDailyViewHtml(targetDate, todayKey, readonly){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const logs = getLogsForDate(targetDate);
    const events = st.getEventsForDate ? st.getEventsForDate(targetDate) : [];
    const doneTodos = getCompletedTodosForDate(targetDate);
    const isToday = targetDate === todayKey;

    const eventsHtml = events.length ? events.map(ev => {
      const cat = st.getEventCategory ? st.getEventCategory(ev) : 'personal';
      const isWork = cat === 'work';
      const timeStr = ev.allDay ? '종일' : (ev.time ? (ev.endTime ? `${ev.time}~${ev.endTime}` : ev.time) : '');
      return `<div class="journal-import-row">
        <div class="journal-import-main">
          <span class="jcat-mini ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
          <span class="journal-import-title">${esc(ev.title || '(제목 없음)')}</span>
          ${timeStr ? `<span class="journal-import-meta">${esc(timeStr)}</span>` : ''}
        </div>
        <button type="button" class="journal-import-btn" data-j-import-date="${esc(targetDate)}" data-j-import-text="${esc(ev.title||'')}" data-j-import-cat="${isWork?'work':'personal'}" data-j-import-src="event">+ 기록</button>
      </div>`;
    }).join('') : `<div class="journal-import-empty">이 날 예정된 캘린더 일정이 없어요.</div>`;

    const todosHtml = doneTodos.length ? doneTodos.map(t => {
      const cat = st.getTaskCategory ? st.getTaskCategory(t) : '';
      const listTitle = st.getTaskListTitle ? st.getTaskListTitle(t) : '';
      let badgeCls = 'neutral';
      let badgeTxt = listTitle || '기본함';
      let importCat = 'personal';
      if(cat === 'work'){
        badgeCls = 'work';
        badgeTxt = '업무';
        importCat = 'work';
      } else if(cat === 'personal'){
        badgeCls = 'personal';
        badgeTxt = '개인';
        importCat = 'personal';
      }
      return `<div class="journal-import-row">
        <div class="journal-import-main">
          <span class="jcat-mini ${badgeCls}">${esc(badgeTxt)}</span>
          <span class="journal-import-title">${esc(t.title || '(제목 없음)')}</span>
        </div>
        <button type="button" class="journal-import-btn" data-j-import-date="${esc(targetDate)}" data-j-import-text="${esc(t.title||'')}" data-j-import-cat="${importCat}" data-j-import-src="todo">+ 기록</button>
      </div>`;
    }).join('') : `<div class="journal-import-empty">이 날 완료된 할 일이 없어요.</div>`;

    return `<div class="journal-daily-wrap">
      <section class="journal-card">
        <div class="journal-card-head">
          <span class="journal-card-title">✨ 하루 핵심 기록 <small>${logs.length} / 3</small></span>
          ${isToday ? '<span class="journal-today-pill">오늘</span>' : `<span class="journal-sub-date">${fmtDateShort(targetDate)}</span>`}
        </div>
        ${renderSlotsEditorHtml(targetDate, { readonly })}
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

  function renderWeeklyViewHtml(targetDate, todayKey){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const weekDays = getWeekRange(targetDate);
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
          return `<div class="journal-log-line" data-j-open-detail="${esc(item.id)}" data-j-date="${ymd}" role="button" tabindex="0">
            <span class="jcat-badge ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
            <span class="journal-log-text">${esc(item.text)}</span>
            <span class="jstar-btn s${sVal}">${starsText(sVal)}</span>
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

  function renderMonthlyViewHtml(targetDate, todayKey, readonly){
    const d = parseYmd(targetDate);
    const y = d.getFullYear(), m = d.getMonth();
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const ymPrefix = `${y}-${String(m+1).padStart(2,'0')}-`;
    const allMonthItems = [];
    const filteredMonthEntries = [];
    const hasFilter = Boolean(catFilter || starFilter);
    const activeSelDay = (!readonly && monthSelectedDay && monthSelectedDay.startsWith(ymPrefix)) ? monthSelectedDay : '';

    const cells = [];
    for(let i = 0; i < firstDow; i++) cells.push('<div class="jcal-cell empty"></div>');
    for(let day = 1; day <= daysInMonth; day++){
      const ymd = ymPrefix + String(day).padStart(2, '0');
      const dow = (firstDow + day - 1) % 7;
      const filtered = getLogsForDate(ymd).filter(matchesFilter);
      filtered.forEach(x => {
        allMonthItems.push(x);
        filteredMonthEntries.push({ ymd, item: x });
      });
      let maxStar = 0;
      for(const it of filtered){
        const sv = Number(it.stars) || 1;
        if(sv > maxStar) maxStar = sv;
      }
      const isSelected = Boolean(activeSelDay && ymd === activeSelDay);
      const isToday = ymd === todayKey;
      const dowCls = dow === 0 ? ' is-sun' : dow === 6 ? ' is-sat' : '';
      const matchCls = (hasFilter && filtered.length) ? ' has-match' : '';
      let markHtml = '<span class="jcal-mark-empty"></span>';
      if(maxStar === 3) markHtml = '<span class="jcal-mark jcal-mark-3" title="★★★ 핵심 기록">★</span>';
      else if(maxStar === 2) markHtml = '<span class="jcal-mark jcal-mark-2" title="★★ 중요 기록"></span>';
      else if(maxStar === 1) markHtml = '<span class="jcal-mark jcal-mark-1" title="★ 기록"></span>';

      cells.push(`<button type="button" class="jcal-cell${isSelected?' selected':''}${isToday?' today':''}${dowCls}${matchCls}" data-j-select-day="${ymd}">
        <span class="jcal-day-num">${day}</span>
        ${markHtml}
      </button>`);
    }

    let detailSectionHtml = '';
    if(activeSelDay){
      detailSectionHtml = `<section class="journal-card journal-month-detail">
        <div class="journal-card-head">
          <span class="journal-card-title">${fmtDateFull(activeSelDay)}</span>
          <div style="display:inline-flex;align-items:center;gap:8px">
            <button type="button" class="journal-link-btn" data-j-clear-month-day>월 전체</button>
            <button type="button" class="journal-link-btn" data-j-jump-day="${activeSelDay}">일간 ›</button>
          </div>
        </div>
        ${renderSlotsEditorHtml(activeSelDay, { compact: true, readonly })}
      </section>`;
    } else {
      const filterDesc = [catFilter === 'work' ? '업무' : catFilter === 'personal' ? '개인' : '', starFilter ? starsText(starFilter) : ''].filter(Boolean).join(' · ');
      const ordered = filteredMonthEntries;
      const rowsHtml = ordered.length ? ordered.map(({ ymd, item }) => {
        const isWork = item.category !== 'personal';
        const sVal = Number(item.stars) || 1;
        return `<div class="jtimeline-row">
          <div class="jtimeline-date" data-j-jump-day="${ymd}" role="button" tabindex="0">${fmtDateShort(ymd)}</div>
          <div class="jtimeline-body" data-j-open-detail="${esc(item.id)}" data-j-date="${ymd}" role="button" tabindex="0">
            <span class="jcat-mini ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
            <span class="jtimeline-text">${esc(item.text)}</span>
            <span class="jstar-mini s${sVal}">${starsText(sVal)}</span>
          </div>
        </div>`;
      }).join('') : `<div class="journal-import-empty">${hasFilter ? `${m+1}월에 조건(${esc(filterDesc)})에 맞는 기록이 없어요.` : `${m+1}월에 등록된 기록이 없어요. 날짜를 눌러 기록을 추가해 보세요.`}</div>`;

      detailSectionHtml = `<section class="journal-card journal-month-detail">
        <div class="journal-card-head">
          <span class="journal-card-title">${m+1}월 ${hasFilter ? esc(filterDesc) + ' ' : '전체 '}기록 <small>${ordered.length}건</small></span>
          ${hasFilter ? '<button type="button" class="journal-link-btn" data-j-clear-filter>필터 해제</button>' : '<small style="color:var(--muted)">날짜 터치 시 해당일만 보기</small>'}
        </div>
        <div class="jtimeline-list">${rowsHtml}</div>
      </section>`;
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

      ${detailSectionHtml}

      ${renderStatsCardHtml(allMonthItems, '월간')}
    </div>`;
  }

  function renderYearlyViewHtml(targetDate){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const y = parseYmd(targetDate).getFullYear();
    const yearPrefix = `${y}-`;
    const map = getLogsMap();
    const nowDate = st.now || new Date();
    const nowYear = nowDate.getFullYear();
    const nowMonth = nowDate.getMonth();

    const monthStats = Array.from({ length: 12 }, () => ({ total: 0, s1: 0, s2: 0, s3: 0, work: 0, personal: 0 }));
    const allYearItems = [];
    const star3Entries = [];

    Object.keys(map).sort().forEach(ymd => {
      if(!ymd.startsWith(yearPrefix)) return;
      const mIdx = Number(ymd.slice(5, 7)) - 1;
      if(mIdx < 0 || mIdx > 11) return;
      const arr = Array.isArray(map[ymd]) ? map[ymd] : [];
      arr.forEach(item => {
        const sv = Number(item.stars) || 1;
        const isPersonal = item.category === 'personal';
        const ms = monthStats[mIdx];
        ms.total++;
        if(sv === 3) ms.s3++;
        else if(sv === 2) ms.s2++;
        else ms.s1++;
        if(isPersonal) ms.personal++;
        else ms.work++;
        allYearItems.push(item);
        if(sv === 3) star3Entries.push({ ymd, item });
      });
    });

    const maxTotal = Math.max(1, ...monthStats.map(ms => ms.total));
    const MAX_BAR_H = 104;
    const isCatMode = yearChartMode === 'category';

    const legendHtml = isCatMode
      ? `<div class="jychart-legend">
          <span class="jychart-leg-item"><i class="jychart-leg-dot work"></i>업무</span>
          <span class="jychart-leg-item"><i class="jychart-leg-dot personal"></i>개인</span>
        </div>`
      : `<div class="jychart-legend">
          <span class="jychart-leg-item"><i class="jychart-leg-dot s1"></i>★</span>
          <span class="jychart-leg-item"><i class="jychart-leg-dot s2"></i>★★</span>
          <span class="jychart-leg-item"><i class="jychart-leg-dot s3"></i>★★★</span>
        </div>`;

    const barsHtml = monthStats.map((ms, idx) => {
      const mStr = String(idx + 1).padStart(2, '0');
      const isNowMonth = (y === nowYear && idx === nowMonth);
      let stackHtml = '<div class="jychart-stack is-empty"></div>';
      if(ms.total > 0){
        const totalH = Math.max(8, Math.round((ms.total / maxTotal) * MAX_BAR_H));
        if(isCatMode){
          const wPct = (ms.work / ms.total) * 100;
          const pPct = (ms.personal / ms.total) * 100;
          stackHtml = `<div class="jychart-stack" style="height:${totalH}px">
            ${ms.work ? `<div class="jychart-seg-bar work" style="height:${wPct.toFixed(2)}%"></div>` : ''}
            ${ms.personal ? `<div class="jychart-seg-bar personal" style="height:${pPct.toFixed(2)}%"></div>` : ''}
          </div>`;
        } else {
          const p1 = (ms.s1 / ms.total) * 100;
          const p2 = (ms.s2 / ms.total) * 100;
          const p3 = (ms.s3 / ms.total) * 100;
          stackHtml = `<div class="jychart-stack" style="height:${totalH}px">
            ${ms.s1 ? `<div class="jychart-seg-bar s1" style="height:${p1.toFixed(2)}%"></div>` : ''}
            ${ms.s2 ? `<div class="jychart-seg-bar s2" style="height:${p2.toFixed(2)}%"></div>` : ''}
            ${ms.s3 ? `<div class="jychart-seg-bar s3" style="height:${p3.toFixed(2)}%"></div>` : ''}
          </div>`;
        }
      }
      return `<button type="button" class="jychart-col${isNowMonth?' is-now-month':''}" data-j-jump-month="${y}-${mStr}-01" aria-label="${idx+1}월 ${ms.total}건">
        <div class="jychart-plot">
          <span class="jychart-cnt">${ms.total > 0 ? ms.total : ''}</span>
          ${stackHtml}
        </div>
        <span class="jychart-lbl">${idx + 1}${isNowMonth ? '<i class="jychart-now-dot"></i>' : ''}</span>
      </button>`;
    }).join('');

    const shownStar3 = star3Entries.filter(({ item }) => {
      if(!yearStar3Cat) return true;
      return yearStar3Cat === 'personal' ? item.category === 'personal' : item.category !== 'personal';
    });

    const star3Html = shownStar3.length ? shownStar3.map(({ ymd, item }) => {
      const isWork = item.category !== 'personal';
      const mmdd = `${ymd.slice(5, 7)}.${ymd.slice(8, 10)}`;
      return `<div class="jy3-row" data-j-jump-day="${ymd}" role="button" tabindex="0">
        <span class="jy3-date">${mmdd}</span>
        <span class="jcat-mini ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
        <span class="jy3-text">${esc(item.text)}</span>
      </div>`;
    }).join('') : `<div class="jy3-empty">${star3Entries.length ? '선택한 구분에 해당하는 ★★★ 핵심 사건이 없어요.' : '별 3개(★★★)로 표시한 올해의 핵심 사건이 여기에 모입니다.'}</div>`;

    return `<div class="journal-yearly-wrap">
      <section class="journal-card">
        <div class="jychart-head">
          <span class="journal-card-title">${y}년 월별 기록 흐름</span>
          <div class="jychart-seg" role="group" aria-label="차트 기준 선택">
            <button type="button" class="jychart-seg-btn${!isCatMode?' active':''}" data-j-ychart-mode="stars">별점별</button>
            <button type="button" class="jychart-seg-btn${isCatMode?' active':''}" data-j-ychart-mode="category">업무·개인</button>
          </div>
        </div>
        ${legendHtml}
        <div class="jychart-bars">${barsHtml}</div>
      </section>

      ${renderStatsCardHtml(allYearItems, `${y}년`)}

      <section class="journal-card">
        <div class="jy3-head">
          <span class="journal-card-title">🏆 ★★★ 핵심 사건 연표 <small>${shownStar3.length}건</small></span>
          <div class="jy3-chips" role="group" aria-label="핵심 사건 구분 필터">
            <button type="button" class="jy3-chip${yearStar3Cat===''?' active':''}" data-j-y3-cat="">전체</button>
            <button type="button" class="jy3-chip work${yearStar3Cat==='work'?' active':''}" data-j-y3-cat="work">업무</button>
            <button type="button" class="jy3-chip personal${yearStar3Cat==='personal'?' active':''}" data-j-y3-cat="personal">개인</button>
          </div>
        </div>
        <div class="jtimeline-list">${star3Html}</div>
      </section>
    </div>`;
  }

  function renderPastViewHtml(targetDate, todayKey){
    const st = getState();
    const esc = st.esc || (s => String(s || ''));
    const mmdd = String(targetDate || '').slice(5, 10);
    const tDate = parseYmd(targetDate);
    const mNum = tDate.getMonth() + 1;
    const dNum = tDate.getDate();
    const curYear = parseYmd(todayKey).getFullYear();
    const map = getLogsMap();
    const hasFilter = Boolean(catFilter || starFilter);

    const groups = [];
    Object.keys(map)
      .filter(ymd => ymd.length >= 10 && ymd.slice(5, 10) === mmdd)
      .sort()
      .reverse()
      .forEach(ymd => {
        const rawLogs = Array.isArray(map[ymd]) ? map[ymd] : [];
        const filtered = rawLogs.filter(matchesFilter);
        if(!filtered.length) return;
        const y = Number(ymd.slice(0, 4)) || 0;
        groups.push({ ymd, year: y, items: filtered });
      });

    const totalItems = groups.reduce((acc, g) => acc + g.items.length, 0);
    const filterDesc = [catFilter === 'work' ? '업무' : catFilter === 'personal' ? '개인' : '', starFilter ? starsText(starFilter) : ''].filter(Boolean).join(' · ');

    const summaryHtml = groups.length
      ? `<div class="journal-past-summary">
          <span class="journal-past-summary-txt">🕰️ <b>${mNum}월 ${dNum}일</b>의 기록 · <b>${groups.length}개 연도</b> · 총 <b>${totalItems}건</b></span>
          ${hasFilter ? '<button type="button" class="journal-link-btn" data-j-clear-filter>필터 해제</button>' : ''}
        </div>`
      : '';

    const cardsHtml = groups.length ? groups.map(g => {
      const diff = curYear - g.year;
      let relBadge = '';
      if(diff === 0) relBadge = '<span class="jpast-rel is-now">올해</span>';
      else if(diff > 0) relBadge = `<span class="jpast-rel">${diff}년 전</span>`;
      else relBadge = `<span class="jpast-rel is-future">${Math.abs(diff)}년 후</span>`;
      const dow = parseYmd(g.ymd).getDay();
      const dowCls = dow === 0 ? ' is-sun' : dow === 6 ? ' is-sat' : '';

      const linesHtml = g.items.map(item => {
        const isWork = item.category !== 'personal';
        const sVal = Number(item.stars) || 1;
        return `<div class="journal-log-line" data-j-open-detail="${esc(item.id)}" data-j-date="${esc(g.ymd)}" role="button" tabindex="0">
          <span class="jcat-badge ${isWork?'work':'personal'}">${isWork?'업무':'개인'}</span>
          <span class="journal-log-text">${esc(item.text)}</span>
          <span class="jstar-btn s${sVal}">${starsText(sVal)}</span>
        </div>`;
      }).join('');

      return `<section class="journal-past-year-card${diff === 0 ? ' is-this-year' : ''}">
        <div class="journal-past-year-head" data-j-jump-day="${esc(g.ymd)}" role="button" tabindex="0">
          <div class="journal-past-year-left">
            <span class="jpast-year">${g.year}년</span>
            ${relBadge}
            <span class="jpast-dow${dowCls}">${DOW_KO[dow]}요일</span>
          </div>
          <span class="journal-week-cnt">${g.items.length}건 ›</span>
        </div>
        <div class="journal-week-log-list">${linesHtml}</div>
      </section>`;
    }).join('') : `<section class="journal-card journal-past-empty-card">
      <div class="journal-past-empty-ico">🕰️</div>
      <div class="journal-past-empty-title">${mNum}월 ${dNum}일에 ${hasFilter ? `조건(${esc(filterDesc)})에 맞는 ` : ''}기록이 없어요</div>
      <div class="journal-past-empty-sub">좌우로 스와이프해 과거의 어제·그저께 기록도 둘러보세요.</div>
      <div class="journal-past-empty-actions">
        ${hasFilter ? '<button type="button" class="journal-link-btn" data-j-clear-filter>필터 해제</button>' : ''}
        <button type="button" class="journal-past-write-btn" data-j-jump-day="${esc(targetDate)}">${targetDate === todayKey ? '오늘 기록 작성하기' : `${mNum}월 ${dNum}일 일간으로`}</button>
      </div>
    </section>`;

    return `<div class="journal-past-wrap">
      ${renderFilterChipsHtml()}
      ${summaryHtml}
      <div class="journal-past-list">${cardsHtml}</div>
    </div>`;
  }

  function renderPanelBody(targetDate, todayKey, readonly){
    if(mode === 'daily') return renderDailyViewHtml(targetDate, todayKey, readonly);
    if(mode === 'weekly') return renderWeeklyViewHtml(targetDate, todayKey);
    if(mode === 'monthly') return renderMonthlyViewHtml(targetDate, todayKey, readonly);
    if(mode === 'past') return renderPastViewHtml(targetDate, todayKey);
    return renderYearlyViewHtml(targetDate);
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

  function getPeriodHeading(targetDate, todayKey){
    if(mode === 'daily') return fmtDateFull(targetDate);
    if(mode === 'weekly'){
      const days = getWeekRange(targetDate);
      const a = parseYmd(days[0]), b = parseYmd(days[6]);
      return `${a.getMonth()+1}월 ${a.getDate()}일 ~ ${b.getMonth()+1}월 ${b.getDate()}일`;
    }
    if(mode === 'monthly'){
      const d = parseYmd(targetDate);
      return `${d.getFullYear()}년 ${d.getMonth()+1}월`;
    }
    if(mode === 'past'){
      const d = parseYmd(targetDate);
      const mmdd = targetDate.slice(5, 10);
      const todayMmdd = todayKey ? todayKey.slice(5, 10) : '';
      const suffix = mmdd === todayMmdd ? ' · 과거의 오늘' : ' · 과거 기록';
      return `${d.getMonth()+1}월 ${d.getDate()}일${suffix}`;
    }
    const d = parseYmd(targetDate);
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
      { id: 'yearly', label: '연간' },
      { id: 'past', label: '과거' }
    ];

    const prevDate = shiftCursor(cursorDate, mode, -1);
    const nextDate = shiftCursor(cursorDate, mode, 1);
    const prevHtml = renderPanelBody(prevDate, todayKey, true);
    const curHtml = renderPanelBody(cursorDate, todayKey, false);
    const nextHtml = renderPanelBody(nextDate, todayKey, true);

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
          <div class="journal-period-label">${getPeriodHeading(cursorDate, todayKey)}</div>
          <button type="button" class="journal-nav-arrow" data-j-step="1" aria-label="다음 기간">›</button>
        </div>
      </div>

      <div class="journal-search-results tab-scroll-area" id="journalSearchResults" ${searchQuery.trim() ? '' : 'hidden'}>${searchResHtml}</div>
      <div class="journal-pager" id="journalPager" ${searchQuery.trim() ? 'hidden' : ''}>
        <div class="journal-track" id="journalTrack">
          <div class="journal-panel prev" aria-hidden="true">${prevHtml}</div>
          <div class="journal-panel current">${curHtml}</div>
          <div class="journal-panel next" aria-hidden="true">${nextHtml}</div>
        </div>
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
    switching = false;

    const todayBtn = root.querySelector('[data-j-today]');
    if(todayBtn) todayBtn.onclick = () => goToday();

    root.querySelectorAll('[data-j-mode]').forEach(btn => {
      btn.onclick = () => {
        flushPendingDrafts();
        blurActiveInput();
        mode = btn.dataset.jMode;
        monthSelectedDay = '';
        saveUiState();
        if(st.render) st.render();
      };
    });

    root.querySelectorAll('[data-j-step]').forEach(btn => {
      btn.onclick = () => animateStepPeriod(Number(btn.dataset.jStep) || 0);
    });

    // Search input (IME-safe live update)
    const searchInp = root.querySelector('#journalSearchInp');
    const searchClear = root.querySelector('#journalSearchClear');
    const searchResBox = root.querySelector('#journalSearchResults');
    const pagerBox = root.querySelector('#journalPager');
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
        if(pagerBox) pagerBox.hidden = true;
      } else {
        if(searchResBox){ searchResBox.innerHTML = ''; searchResBox.hidden = true; }
        if(pagerBox) pagerBox.hidden = false;
      }
    };
    if(searchInp){
      searchInp.addEventListener('input', syncSearchUi);
      searchInp.addEventListener('keydown', e => {
        if(e.key === 'Enter' && !e.isComposing){
          e.preventDefault();
          blurActiveInput();
        }
      });
    }
    if(searchClear){
      searchClear.onclick = () => {
        if(searchInp) searchInp.value = '';
        syncSearchUi();
        blurActiveInput();
      };
    }
    if(searchResBox && !searchResBox.hidden) bindSearchResultClicks(searchResBox);

    // Bind only inside .journal-panel.current
    const curPanel = root.querySelector('.journal-panel.current');
    if(curPanel){
      curPanel.querySelectorAll('[data-j-cat]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          const v = btn.dataset.jCat || '';
          catFilter = (catFilter === v) ? '' : v;
          monthSelectedDay = '';
          if(st.render) st.render();
        };
      });
      curPanel.querySelectorAll('[data-j-star]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          const v = Number(btn.dataset.jStar) || 0;
          starFilter = (starFilter === v) ? 0 : v;
          monthSelectedDay = '';
          if(st.render) st.render();
        };
      });
      curPanel.querySelectorAll('[data-j-clear-filter]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          catFilter = '';
          starFilter = 0;
          monthSelectedDay = '';
          if(st.render) st.render();
        };
      });
      curPanel.querySelectorAll('[data-j-clear-month-day]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          monthSelectedDay = '';
          if(st.render) st.render();
        };
      });

      curPanel.querySelectorAll('[data-j-draft-cat]').forEach(btn => {
        btn.addEventListener('pointerdown', e => e.preventDefault());
        btn.onclick = () => {
          draftCategory = draftCategory === 'work' ? 'personal' : 'work';
          saveUiState();
          btn.classList.toggle('work', draftCategory === 'work');
          btn.classList.toggle('personal', draftCategory === 'personal');
          btn.textContent = draftCategory === 'work' ? '업무' : '개인';
        };
      });

      curPanel.querySelectorAll('[data-j-add-submit]').forEach(btn => {
        btn.addEventListener('pointerdown', e => e.preventDefault());
        btn.onclick = () => {
          const ymd = btn.dataset.jAddSubmit;
          const inp = curPanel.querySelector(`.journal-slot-add-inp[data-j-add-date="${ymd}"]`);
          if(inp && inp.value.trim()){
            const val = inp.value;
            inp.value = '';
            addLogEntry(ymd, val, draftCategory, 'manual');
          }
        };
      });
      curPanel.querySelectorAll('.journal-slot-add-inp').forEach(inp => {
        let committed = false;
        const commitAdd = () => {
          if(committed) return;
          const val = inp.value.trim();
          if(!val) return;
          committed = true;
          inp.value = '';
          addLogEntry(inp.dataset.jAddDate, val, draftCategory, 'manual');
        };
        inp.addEventListener('keydown', e => {
          if(e.key === 'Enter' && !e.isComposing){
            e.preventDefault();
            commitAdd();
          }
        });
        inp.addEventListener('blur', () => {
          setTimeout(commitAdd, 0);
        });
      });

      curPanel.querySelectorAll('[data-j-open-detail]').forEach(el => {
        el.onclick = e => {
          e.stopPropagation();
          openLogDetailModal(el.dataset.jDate, el.dataset.jOpenDetail);
        };
      });

      curPanel.querySelectorAll('[data-j-toggle-cat]').forEach(btn => {
        btn.onclick = e => { e.stopPropagation(); toggleCategory(btn.dataset.jDate, btn.dataset.jToggleCat); };
      });
      curPanel.querySelectorAll('[data-j-cycle-star]').forEach(btn => {
        btn.onclick = e => { e.stopPropagation(); cycleStars(btn.dataset.jDate, btn.dataset.jCycleStar); };
      });
      curPanel.querySelectorAll('[data-j-del-id]').forEach(btn => {
        btn.onclick = e => { e.stopPropagation(); flushPendingDrafts(); deleteLogEntry(btn.dataset.jDate, btn.dataset.jDelId); };
      });

      curPanel.querySelectorAll('[data-j-import-text]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          addLogEntry(btn.dataset.jImportDate || cursorDate, btn.dataset.jImportText, btn.dataset.jImportCat, btn.dataset.jImportSrc);
        };
      });

      curPanel.querySelectorAll('[data-j-jump-day]').forEach(el => {
        el.onclick = () => jumpToDate(el.dataset.jJumpDay, 'daily');
      });

      curPanel.querySelectorAll('[data-j-select-day]').forEach(btn => {
        btn.onclick = () => {
          flushPendingDrafts();
          const clicked = btn.dataset.jSelectDay || '';
          if(monthSelectedDay === clicked){
            monthSelectedDay = '';
          } else {
            monthSelectedDay = clicked;
            cursorDate = clicked;
          }
          if(st.render) st.render();
        };
      });

      curPanel.querySelectorAll('[data-j-jump-month]').forEach(btn => {
        btn.onclick = () => jumpToDate(btn.dataset.jJumpMonth, 'monthly');
      });

      curPanel.querySelectorAll('[data-j-ychart-mode]').forEach(btn => {
        btn.onclick = () => {
          yearChartMode = btn.dataset.jYchartMode === 'category' ? 'category' : 'stars';
          if(st.render) st.render();
        };
      });

      curPanel.querySelectorAll('[data-j-y3-cat]').forEach(btn => {
        btn.onclick = () => {
          yearStar3Cat = btn.dataset.jY3Cat || '';
          if(st.render) st.render();
        };
      });
    }

    // Smooth 3-panel swipe (matching Calendar pager feel)
    const pager = root.querySelector('#journalPager');
    const track = root.querySelector('#journalTrack');
    if(pager && track){
      let swipeStart = null, swiping = false, lastDx = 0, lastDy = 0;
      pager.addEventListener('touchstart', e => {
        if(switching || e.touches.length !== 1 || searchQuery.trim()) return;
        const tag = (e.target && e.target.tagName) || '';
        if(tag === 'INPUT' || tag === 'TEXTAREA') return;
        const t = e.touches[0];
        swipeStart = { x: t.clientX, y: t.clientY, time: Date.now() };
        swiping = false;
        lastDx = 0;
        lastDy = 0;
      }, { passive: true });

      pager.addEventListener('touchmove', e => {
        if(!swipeStart || e.touches.length !== 1) return;
        const t = e.touches[0];
        lastDx = t.clientX - swipeStart.x;
        lastDy = t.clientY - swipeStart.y;
        if(!swiping){
          if(Math.abs(lastDx) > 8 && Math.abs(lastDx) > Math.abs(lastDy) * 1.15){
            swiping = true;
          } else if(Math.abs(lastDy) > 8 && Math.abs(lastDy) >= Math.abs(lastDx)){
            swipeStart = null;
            return;
          }
        }
        if(swiping){
          if(e.cancelable) e.preventDefault();
          track.style.transition = 'none';
          track.style.transform = `translate3d(calc(-33.333333% + ${lastDx}px),0,0)`;
        }
      }, { passive: false });

      const finishSwipe = () => {
        if(!swipeStart) return;
        const dt = Date.now() - swipeStart.time;
        const vx = Math.abs(lastDx) / Math.max(1, dt);
        const shouldSwitch = swiping && (Math.abs(lastDx) >= 40 || (Math.abs(lastDx) >= 18 && vx > 0.28)) && Math.abs(lastDx) > Math.abs(lastDy);
        const dir = lastDx < 0 ? 1 : -1;
        swipeStart = null;
        if(shouldSwitch){
          swiping = false;
          animateStepPeriod(dir);
          return;
        }
        if(swiping){
          swiping = false;
          track.style.transition = 'transform .22s ease-out';
          track.style.transform = 'translate3d(-33.333333%,0,0)';
        }
      };

      pager.addEventListener('touchend', finishSwipe, { passive: true });
      pager.addEventListener('touchcancel', () => {
        swipeStart = null;
        swiping = false;
        track.style.transition = 'transform .2s ease';
        track.style.transform = 'translate3d(-33.333333%,0,0)';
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
    bind,
    goToday,
    getMode,
    setMode
  };
})();
