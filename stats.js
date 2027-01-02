window.HaruStats=(()=>{'use strict';
const DELETED_STATS_KEY='haru-deleted-stats-v1';
let deletedStatsLog={};
let getCtx=()=>({tasks:[],now:new Date(),dayKey:d=>'',moveDay:(d,n)=>d,esc:s=>String(s||'')});
try{const raw=JSON.parse(localStorage.getItem(DELETED_STATS_KEY)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))deletedStatsLog=raw}catch(_){deletedStatsLog={}}
/* v518: 앱 사용일 — 할 일·일정·프로젝트·로그 등 앱에서 한 활동이 있던 날짜(로컬 YYYY-MM-DD)의 누적 */
const ACTIVITY_DAYS_KEY='haru-activity-days-v1';
/* v519: 하루투두 첫 배포일(2026-11-17) 이전 날짜는 앱 사용일로 세지 않는다 — 가져온 옛 일정·할 일의 타임스탬프로 97일처럼 과대 집계되던 문제 수정 */
const APP_LAUNCH_DAY='2026-11-17';
/* v519: 외부에서 동기화·가져온 일정(Google Calendar 실시간 동기화·iCal/ics 구독·파일 가져오기)은 사용일에서 제외하고 앱에서 직접 만든 일정만 센다 */
const LOCAL_EVENT_CAL_IDS=['work','personal','local','primary'];
function isSyncedExternalEvent_(ev){
  if(!ev)return true;
  if(ev.isHoliday)return true;
  if(ev.isExternal===true||ev.isExternal==='true'||ev.fromSync===true||ev.synced===true)return true;
  if(ev.gcalId||ev.googleEventId||ev.googleId||ev.icalUid||ev.icsUid)return true;
  const src=String(ev.source||ev.origin||'').trim().toLowerCase();
  if(src&&/^(gcal|google|ical|ics|webcal|external|sync)/.test(src))return true;
  if(ev.calType==='work'||ev.calType==='personal')return false;
  const cid=typeof ev.calendarId==='string'?ev.calendarId.trim().toLowerCase():'';
  if(LOCAL_EVENT_CAL_IDS.includes(cid))return false;
  return true;
}
function isValidActivityDayKey_(k){
  if(typeof k!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(k))return false;
  const p=k.split('-').map(Number);
  if(p[0]<2020||p[0]>2100||p[1]<1||p[1]>12||p[2]<1||p[2]>31)return false;
  const d=new Date(p[0],p[1]-1,p[2]);
  if(d.getFullYear()!==p[0]||d.getMonth()!==p[1]-1||d.getDate()!==p[2])return false;
  if(k<APP_LAUNCH_DAY)return false;
  return true;
}
let activityDays=[];
try{const rawAct=JSON.parse(localStorage.getItem(ACTIVITY_DAYS_KEY)||'[]');if(Array.isArray(rawAct))activityDays=normalizeActivityDayList_(rawAct)}catch(_){activityDays=[]}
function normalizeActivityDayList_(arr){
  const out=[],seen=new Set();
  if(!Array.isArray(arr))return out;
  for(const v of arr){
    const k=String(v||'').trim().slice(0,10);
    if(!isValidActivityDayKey_(k)||seen.has(k))continue;
    seen.add(k);out.push(k);
  }
  out.sort();
  return out;
}
function currentDayKey_(){
  try{const {dayKey}=getCtx();const k=dayKey(new Date());return isValidActivityDayKey_(k)?k:''}catch(_){return ''}
}
function saveActivityDays_(){try{localStorage.setItem(ACTIVITY_DAYS_KEY,JSON.stringify(activityDays))}catch(_){}}
function recordActivityDay(k){
  const today=currentDayKey_();
  const key=String(k||'').trim()||today;
  if(!isValidActivityDayKey_(key))return false;
  if(today&&key>today)return false;
  if(activityDays.includes(key))return false;
  activityDays=normalizeActivityDayList_([...activityDays,key]);
  saveActivityDays_();
  return true;
}
function recordActivityToday(){return recordActivityDay(currentDayKey_())}
function getActivityDays(){return normalizeActivityDayList_(activityDays)}
/* 다른 기기에서 합쳐진 활동 날짜를 로컬에 합집합 병합. changed=로컬에 새 날짜가 생김, localWon=원격에 없는 로컬 날짜가 있어 다시 올려야 함 */
function mergeActivityDays(remoteArr){
  const res={changed:false,localWon:false};
  if(!Array.isArray(remoteArr))return res;
  const today=currentDayKey_();
  const remote=normalizeActivityDayList_(remoteArr).filter(k=>!today||k<=today);
  const localSet=new Set(normalizeActivityDayList_(activityDays));
  const remoteSet=new Set(remote);
  let added=false;
  for(const k of remote){if(!localSet.has(k)){localSet.add(k);added=true}}
  for(const k of localSet){if(!remoteSet.has(k)){res.localWon=true;break}}
  if(added){activityDays=[...localSet].sort();saveActivityDays_();res.changed=true}
  return res;
}
function init(fn){if(typeof fn==='function')getCtx=fn}
function getTaskCreatedDayKey(t){
  const {now,dayKey}=getCtx();
  const ms=Number(t?.createdAt);
  if(Number.isFinite(ms)&&ms>0)return dayKey(new Date(ms));
  if(t?.date&&/^\d{4}-\d{2}-\d{2}$/.test(t.date))return t.date;
  return dayKey(now);
}
function getTaskCompletedDayKey(t){
  const {dayKey}=getCtx();
  if(!t||!t.done)return '';
  const raw=t.completedAt||t.localUpdated||'';
  if(raw){
    const ms=typeof raw==='number'?raw:Date.parse(raw);
    if(Number.isFinite(ms)&&ms>0)return dayKey(new Date(ms));
  }
  if(t.date&&/^\d{4}-\d{2}-\d{2}$/.test(t.date))return t.date;
  return getTaskCreatedDayKey(t);
}
function saveDeletedStatsLog(){
  try{localStorage.setItem(DELETED_STATS_KEY,JSON.stringify(deletedStatsLog))}catch(_){}
}
function recordDeletedTasksStats(removedList){
  if(!Array.isArray(removedList)||!removedList.length)return;
  for(const t of removedList){
    if(!t||!t.done)continue;
    const ck=getTaskCreatedDayKey(t);
    if(ck){
      if(!deletedStatsLog[ck])deletedStatsLog[ck]={c:0,d:0};
      deletedStatsLog[ck].c=(Number(deletedStatsLog[ck].c)||0)+1;
    }
    const dk=getTaskCompletedDayKey(t);
    if(dk){
      if(!deletedStatsLog[dk])deletedStatsLog[dk]={c:0,d:0};
      deletedStatsLog[dk].d=(Number(deletedStatsLog[dk].d)||0)+1;
    }
  }
  saveDeletedStatsLog();
}
function mergeDeletedStatsLog(remoteLog){
  if(!remoteLog||typeof remoteLog!=='object'||Array.isArray(remoteLog))return;
  let changed=false;
  for(const [k,v] of Object.entries(remoteLog)){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(k)||!v||typeof v!=='object')continue;
    const cur=deletedStatsLog[k]||{c:0,d:0};
    const nc=Math.max(Number(cur.c)||0,Number(v.c)||0);
    const nd=Math.max(Number(cur.d)||0,Number(v.d)||0);
    if(nc!==cur.c||nd!==cur.d){
      deletedStatsLog[k]={c:nc,d:nd};
      changed=true;
    }
  }
  if(changed)saveDeletedStatsLog();
}
function buildTaskStatsByDay(){
  const {tasks}=getCtx();
  const map=new Map();
  const add=(k,dc,dd)=>{
    if(!k)return;
    const cur=map.get(k)||{c:0,d:0};
    cur.c+=dc;cur.d+=dd;
    map.set(k,cur);
  };
  for(const [k,v] of Object.entries(deletedStatsLog||{})){
    if(/^\d{4}-\d{2}-\d{2}$/.test(k)&&v)add(k,Number(v.c)||0,Number(v.d)||0);
  }
  for(const t of (tasks||[])){
    add(getTaskCreatedDayKey(t),1,0);
    if(t.done)add(getTaskCompletedDayKey(t),0,1);
  }
  return map;
}
function collectActiveUsageDays(){
  const {tasks,calendarEvents,projects,dailyLogs,dayKey}=getCtx();
  const todayStr=currentDayKey_();
  const days=new Set();
  const addKey=k=>{
    if(!isValidActivityDayKey_(k))return;
    if(todayStr&&k>todayStr)return;
    days.add(k);
  };
  const addTs=raw=>{
    if(raw===undefined||raw===null||raw==='')return;
    let ms=NaN;
    if(typeof raw==='number')ms=raw;
    else if(typeof raw==='string'){
      const s=raw.trim();
      if(!s)return;
      ms=/^\d+$/.test(s)?Number(s):Date.parse(s);
    }
    if(!Number.isFinite(ms)||ms<=0)return;
    const d=new Date(ms);
    if(isNaN(d.getTime()))return;
    addKey(dayKey(d));
  };
  for(const k of activityDays)addKey(k);
  for(const t of (tasks||[])){
    if(!t)continue;
    addTs(t.createdAt);
    addTs(t.localUpdated);
    if(t.done)addTs(t.completedAt);
  }
  for(const ev of (calendarEvents||[])){
    if(isSyncedExternalEvent_(ev))continue;
    addTs(ev.createdAt);
    addTs(ev.updatedAt);
  }
  for(const p of (projects||[])){
    if(!p)continue;
    addTs(p.createdAt);
    addTs(p.updatedAt);
    addTs(p.archivedAt);
  }
  if(dailyLogs&&typeof dailyLogs==='object'){
    for(const [dk,arr] of Object.entries(dailyLogs)){
      if(Array.isArray(arr)&&arr.length)addKey(dk);
    }
  }
  for(const [k,v] of Object.entries(deletedStatsLog||{})){
    if(v&&((Number(v.c)||0)>0||(Number(v.d)||0)>0))addKey(k);
  }
  return days;
}
function buildStatsBuckets(mode,byDay){
  const {now,dayKey,moveDay}=getCtx();
  const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const buckets=[];
  if(mode==='daily'){
    for(let i=6;i>=0;i--){
      const d=moveDay(today,-i);
      const k=dayKey(d);
      const v=byDay.get(k)||{c:0,d:0};
      buckets.push({label:i===0?'오늘':((d.getMonth()+1)+'/'+d.getDate()),sub:['일','월','화','수','목','금','토'][d.getDay()],c:v.c,d:v.d});
    }
  }else if(mode==='weekly'){
    const thisMon=moveDay(today,-((today.getDay()+6)%7));
    for(let w=4;w>=0;w--){
      const ws=moveDay(thisMon,-w*7);
      let c=0,d=0;
      for(let i=0;i<7;i++){
        const v=byDay.get(dayKey(moveDay(ws,i)));
        if(v){c+=v.c;d+=v.d}
      }
      buckets.push({label:w===0?'이번 주':((ws.getMonth()+1)+'/'+ws.getDate()+'주'),c,d});
    }
  }else if(mode==='monthly'){
    for(let m=5;m>=0;m--){
      const dt=new Date(today.getFullYear(),today.getMonth()-m,1);
      const ym=dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0');
      let c=0,d=0;
      for(const [k,v] of byDay.entries()){
        if(k.startsWith(ym)){c+=v.c;d+=v.d}
      }
      buckets.push({label:(dt.getMonth()+1)+'월',c,d});
    }
  }else{
    const curY=today.getFullYear();
    let minY=curY;
    for(const k of byDay.keys()){
      const y=parseInt(k.slice(0,4),10);
      if(Number.isFinite(y)&&y>=2020&&y<minY)minY=y;
    }
    for(let y=minY;y<=curY;y++){
      const yp=String(y);
      let c=0,d=0;
      for(const [k,v] of byDay.entries()){
        if(k.startsWith(yp)){c+=v.c;d+=v.d}
      }
      buckets.push({label:y+'년',c,d});
    }
  }
  return buckets;
}
function buildStatsSvgChart(buckets){
  const {esc}=getCtx();
  const isMob=typeof window!=='undefined'&&window.innerWidth<=680;
  const W=460,H=isMob?258:248,padL=isMob?44:40,padR=24,padT=isMob?36:30,padB=38;
  const yFont=isMob?17:14;
  const valFont=isMob?20:16;
  const xFont=isMob?13.5:13;
  const plotW=W-padL-padR,plotH=H-padT-padB;
  const maxVal=Math.max(4,...buckets.map(b=>Math.max(b.c,b.d)));
  const n=buckets.length;
  const xAt=i=>n<=1?(padL+plotW/2):(padL+(plotW*i)/(n-1));
  const yAt=v=>padT+plotH-(v/maxVal)*plotH;
  const gridVals=[0,Math.round(maxVal/2),maxVal];
  const gridHtml=gridVals.map(v=>{
    const y=yAt(v).toFixed(1);
    return '<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" stroke="var(--line)" stroke-dasharray="3 3"/><text x="'+(padL-8)+'" y="'+(Number(y)+5)+'" text-anchor="end" font-size="'+yFont+'" font-weight="700" fill="var(--muted)">'+v+'</text>';
  }).join('');
  const cPts=buckets.map((b,i)=>xAt(i).toFixed(1)+','+yAt(b.c).toFixed(1)).join(' ');
  const dPts=buckets.map((b,i)=>xAt(i).toFixed(1)+','+yAt(b.d).toFixed(1)).join(' ');
  const areaPts=n>1?(dPts+' '+xAt(n-1).toFixed(1)+','+(padT+plotH)+' '+xAt(0).toFixed(1)+','+(padT+plotH)):'';
  const dotsHtml=buckets.map((b,i)=>{
    const x=xAt(i).toFixed(1),yc=yAt(b.c).toFixed(1),yd=yAt(b.d).toFixed(1);
    const lblY=Math.max(isMob?21:17,Number(yd)-(isMob?12:11)).toFixed(1);
    const xLbl=b.sub?(b.label+'('+b.sub+')'):b.label;
    return '<circle cx="'+x+'" cy="'+yc+'" r="4" fill="#f59e0b"/>'
      +'<circle cx="'+x+'" cy="'+yd+'" r="5.5" fill="#2d7ff9" stroke="#fff" stroke-width="1.8"/>'
      +'<text x="'+x+'" y="'+lblY+'" text-anchor="middle" font-size="'+valFont+'" font-weight="800" fill="#2d7ff9">'+b.d+'</text>'
      +'<text x="'+x+'" y="'+(H-11)+'" text-anchor="middle" font-size="'+xFont+'" font-weight="700" fill="var(--muted)">'+esc(xLbl)+'</text>';
  }).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="할 일 완료 추세 그래프">'
    +'<defs><linearGradient id="statsAreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2d7ff9" stop-opacity="0.26"/><stop offset="100%" stop-color="#2d7ff9" stop-opacity="0.01"/></linearGradient></defs>'
    +gridHtml
    +(areaPts?'<polygon points="'+areaPts+'" fill="url(#statsAreaGrad)"/>':'')
    +(n>1?'<polyline fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round" stroke-linejoin="round" points="'+cPts+'"/>':'')
    +(n>1?'<polyline fill="none" stroke="#2d7ff9" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="'+dPts+'"/>':'')
    +dotsHtml+'</svg>';
}
function openStatsModal(){
  const {tasks:initTasks,now,dayKey,moveDay,esc,googleTaskLists,getListIcon,viewTask,toggleTask,render}=getCtx();
  document.querySelector('.stats-modal-back')?.remove();
  const byDay=buildTaskStatsByDay();
  const todayStr=dayKey(now);
  const todayEntry=byDay.get(todayStr)||{c:0,d:0};
  let totalDone=0,deletedDoneTotal=0;
  for(const v of byDay.values()){totalDone+=v.d}
  for(const [k,v] of Object.entries(deletedStatsLog||{})){
    if(/^\d{4}-\d{2}-\d{2}$/.test(k)&&v)deletedDoneTotal+=(Number(v.d)||0);
  }
  const totalCreated=(initTasks||[]).length+deletedDoneTotal;
  const overallRate=totalCreated?Math.round((totalDone/totalCreated)*100):0;
  const activeUsageDays=collectActiveUsageDays().size;
  let mode='daily';
  let subView='overview';
  let allMonthsLimit=1;
  const collapsedDays=new Set();
  const wdNames=['일','월','화','수','목','금','토'];
  const formatDoneDateHead=dk=>{
    if(!dk||!/^\d{4}-\d{2}-\d{2}$/.test(dk))return '날짜 미지정';
    const d=new Date(dk+'T00:00:00');
    const yrPrefix=d.getFullYear()!==now.getFullYear()?(d.getFullYear()+'년 '):'';
    const base=yrPrefix+(d.getMonth()+1)+'월 '+d.getDate()+'일 ('+wdNames[d.getDay()]+')';
    if(dk===todayStr)return '오늘 · '+base;
    if(dk===dayKey(moveDay(now,-1)))return '어제 · '+base;
    return base;
  };
  const getTaskDoneMs=t=>{
    const r=t?.completedAt||t?.localUpdated||'';
    const ms=typeof r==='number'?r:Date.parse(r);
    return Number.isFinite(ms)&&ms>0?ms:(Number(t?.createdAt)||0);
  };
  const renderCompletedListHtml=filterToday=>{
    const {tasks:curTasks}=getCtx();
    const list=(curTasks||[]).filter(t=>t&&t.done&&!t.isNote&&(!filterToday||getTaskCompletedDayKey(t)===todayStr));
    if(!list.length){
      return '<div class="stats-done-empty">'+(filterToday?'오늘 완료한 할 일이 아직 없어요.':'완료한 할 일이 아직 없어요.')+'</div>';
    }
    const groups=new Map();
    for(const t of list){
      const dk=getTaskCompletedDayKey(t)||todayStr;
      if(!groups.has(dk))groups.set(dk,[]);
      groups.get(dk).push(t);
    }
    const sortedKeys=[...groups.keys()].sort((a,b)=>b.localeCompare(a));
    let visibleKeys=sortedKeys;
    let hiddenKeys=[];
    let latestD=null;
    if(!filterToday&&sortedKeys.length){
      latestD=new Date(sortedKeys[0]+'T00:00:00');
      const cutoffD=new Date(latestD.getFullYear(),latestD.getMonth()-allMonthsLimit,latestD.getDate());
      const cutoffKey=dayKey(cutoffD);
      visibleKeys=sortedKeys.filter(dk=>dk>=cutoffKey);
      hiddenKeys=sortedKeys.filter(dk=>dk<cutoffKey);
    }
    const listsArr=Array.isArray(googleTaskLists)?googleTaskLists:[];
    const cardsHtml=visibleKeys.map(dk=>{
      const items=groups.get(dk).slice().sort((a,b)=>getTaskDoneMs(b)-getTaskDoneMs(a));
      const isCol=!filterToday&&collapsedDays.has(dk);
      const rowsHtml=items.map(t=>{
        let rightTxt='';
        if(filterToday&&t.completedAt){
          const cd=new Date(t.completedAt);
          if(!isNaN(cd.getTime()))rightTxt=String(cd.getHours()).padStart(2,'0')+':'+String(cd.getMinutes()).padStart(2,'0');
        }else if(t.date&&/^\d{4}-\d{2}-\d{2}$/.test(t.date)&&t.date!==dk){
          const dd=new Date(t.date+'T00:00:00');
          rightTxt=(dd.getMonth()+1)+'월 '+dd.getDate()+'일';
        }else{
          const lst=listsArr.find(x=>x.id===t.googleListId)||listsArr.find(x=>x.isDefault)||listsArr[0];
          if(lst&&lst.title)rightTxt=lst.title;
        }
        const subs=Array.isArray(t.subtasks)?t.subtasks:[];
        const subsHtml=subs.length?('<div class="stats-done-sublist">'+subs.map(s=>'<div class="stats-done-subrow"><span class="stats-done-chk'+(s.done?'':' unchecked')+'">'+(s.done?'✓':'')+'</span><span class="stats-done-sub-title">'+esc(s.title)+'</span></div>').join('')+'</div>'):'';
        return '<div class="stats-done-item"><div class="stats-done-row" data-stats-task-id="'+esc(t.id)+'"><button type="button" class="stats-done-chk" data-stats-toggle-task="'+esc(t.id)+'" aria-label="완료 해제" title="완료 해제">✓</button><span class="stats-done-title">'+esc(t.title)+'</span>'+(rightTxt?'<span class="stats-done-right">'+esc(rightTxt)+'</span>':'')+'</div>'+subsHtml+'</div>';
      }).join('');
      return '<div class="stats-done-card'+(isCol?' collapsed':'')+'" data-stats-day-card="'+esc(dk)+'">'
        +'<div class="stats-done-card-head" data-stats-day-toggle="'+esc(dk)+'"><span class="stats-done-date">'+esc(formatDoneDateHead(dk))+'</span><span class="stats-done-meta"><span>'+items.length+'</span>'+(filterToday?'':'<span class="stats-done-chev">⌄</span>')+'</span></div>'
        +(isCol?'':'<div class="stats-done-list">'+rowsHtml+'</div>')
        +'</div>';
    }).join('');
    const hiddenCount=hiddenKeys.reduce((s,dk)=>s+(groups.get(dk)?.length||0),0);
    const moreBtnHtml=(!filterToday&&hiddenKeys.length)?('<button type="button" class="stats-done-more-btn" data-stats-done-more>이전 1개월 더보기 (남은 '+hiddenKeys.length+'일 · '+hiddenCount+'개)</button>'):'';
    const deletedExtra=(!filterToday&&totalDone>list.length)?('<div class="stats-done-note">삭제된 완료 기록 '+(totalDone-list.length)+'개는 통계 수치에만 포함됩니다.</div>'):'';
    return '<div class="stats-done-groups">'+cardsHtml+'</div>'+moreBtnHtml+deletedExtra;
  };
  const back=document.createElement('div');
  back.className='modal-back stats-modal-back';
  const renderModal=()=>{
    if(subView==='today'||subView==='all'){
      const isTodayView=subView==='today';
      const {tasks:curTasks}=getCtx();
      const cnt=(curTasks||[]).filter(t=>t&&t.done&&!t.isNote&&(!isTodayView||getTaskCompletedDayKey(t)===todayStr)).length;
      back.innerHTML='<div class="modal stats-modal" role="dialog" aria-modal="true">'
        +'<div class="stats-head"><div class="stats-head-left"><button type="button" class="stats-back" data-stats-back aria-label="통계로 돌아가기">‹</button><h2>'+(isTodayView?'✅ 오늘 완료한 일':'✅ 완료')+' <span class="stats-head-cnt">'+cnt+'개</span></h2></div><button type="button" class="stats-close" data-stats-close aria-label="닫기">×</button></div>'
        +renderCompletedListHtml(isTodayView)
        +'</div>';
      back.querySelector('[data-stats-close]').onclick=()=>back.remove();
      back.querySelector('[data-stats-back]').onclick=()=>{subView='overview';renderModal()};
      if(!isTodayView){
        back.querySelectorAll('[data-stats-day-toggle]').forEach(h=>h.onclick=()=>{
          const dk=h.dataset.statsDayToggle;
          if(collapsedDays.has(dk))collapsedDays.delete(dk);
          else collapsedDays.add(dk);
          renderModal();
        });
        const moreBtn=back.querySelector('[data-stats-done-more]');
        if(moreBtn)moreBtn.onclick=()=>{
          const modalEl=back.querySelector('.stats-modal');
          const prevScroll=modalEl?modalEl.scrollTop:0;
          const allDone=(curTasks||[]).filter(t=>t&&t.done&&!t.isNote);
          const keys=[...new Set(allDone.map(t=>getTaskCompletedDayKey(t)||todayStr))].sort((a,b)=>b.localeCompare(a));
          if(keys.length){
            const lD=new Date(keys[0]+'T00:00:00');
            allMonthsLimit++;
            let cKey=dayKey(new Date(lD.getFullYear(),lD.getMonth()-allMonthsLimit,lD.getDate()));
            const nextHidden=keys.find(dk=>dk<cKey);
            // If stepping 1 month didn't uncover any new dates due to a gap, advance to include the next date's month
            const prevCKey=dayKey(new Date(lD.getFullYear(),lD.getMonth()-(allMonthsLimit-1),lD.getDate()));
            const firstHidden=keys.find(dk=>dk<prevCKey);
            if(firstHidden&&firstHidden<cKey){
              while(cKey>firstHidden&&allMonthsLimit<120){
                allMonthsLimit++;
                cKey=dayKey(new Date(lD.getFullYear(),lD.getMonth()-allMonthsLimit,lD.getDate()));
              }
            }
          }else{
            allMonthsLimit++;
          }
          renderModal();
          const newModalEl=back.querySelector('.stats-modal');
          if(newModalEl)newModalEl.scrollTop=prevScroll;
        };
      }
      back.querySelectorAll('[data-stats-toggle-task]').forEach(b=>b.onclick=e=>{
        e.stopPropagation();
        const tid=b.dataset.statsToggleTask;
        if(typeof toggleTask==='function'){toggleTask(tid);if(typeof render==='function')render();renderModal()}
      });
      back.querySelectorAll('[data-stats-task-id]').forEach(r=>r.onclick=e=>{
        if(e.target.closest('[data-stats-toggle-task]'))return;
        const tid=r.dataset.statsTaskId;
        back.remove();
        if(typeof viewTask==='function')viewTask(tid);
      });
      return;
    }
    const buckets=buildStatsBuckets(mode,byDay);
    const pC=buckets.reduce((s,b)=>s+b.c,0),pD=buckets.reduce((s,b)=>s+b.d,0);
    const pRate=pC?Math.round((pD/pC)*100):(pD?100:0);
    const pAvg=(pD/Math.max(1,buckets.length)).toFixed(1);
    const unitLbl={daily:'일',weekly:'주',monthly:'월',yearly:'년'}[mode];
    const titleLbl={daily:'최근 7일 완료 추세',weekly:'최근 5주 완료 추세',monthly:'최근 6개월 완료 추세',yearly:'연도별 완료 추세'}[mode];
    const rateRowsHtml=buckets.slice().reverse().map(b=>{
      const r=b.c?Math.round((b.d/b.c)*100):(b.d?100:0);
      const w=Math.min(100,r);
      const rowLbl=b.sub?(b.label+'('+b.sub+')'):b.label;
      return '<div class="stats-rate-row"><span class="stats-rate-lbl">'+esc(rowLbl)+'</span><div class="stats-rate-track"><div class="stats-rate-fill" style="width:'+w+'%"></div></div><span class="stats-rate-num">'+b.d+'/'+b.c+' ('+r+'%)</span></div>';
    }).join('');
    back.innerHTML='<div class="modal stats-modal" role="dialog" aria-modal="true">'
      +'<div class="stats-head"><h2>📊 할 일 완료 통계</h2><button type="button" class="stats-close" data-stats-close aria-label="닫기">×</button></div>'
      +'<div class="stats-kpis">'
        +'<div class="stats-kpi stats-kpi-clickable" data-stats-open="today" role="button" tabindex="0"><div class="stats-kpi-lbl">오늘 완료 ›</div><div class="stats-kpi-val">'+todayEntry.d+'개</div><div class="stats-kpi-sub">오늘 생성 '+todayEntry.c+'개</div></div>'
        +'<div class="stats-kpi"><div class="stats-kpi-lbl">앱 사용일</div><div class="stats-kpi-val">'+activeUsageDays+'일</div><div class="stats-kpi-sub">할 일·일정·프로젝트 등 활동일 누적</div></div>'
        +'<div class="stats-kpi stats-kpi-clickable" data-stats-open="all" role="button" tabindex="0"><div class="stats-kpi-lbl">누적 완료 ›</div><div class="stats-kpi-val">'+totalDone+'개</div><div class="stats-kpi-sub">날짜별 내역 보기</div></div>'
        +'<div class="stats-kpi"><div class="stats-kpi-lbl">전체 완료율</div><div class="stats-kpi-val">'+overallRate+'%</div><div class="stats-kpi-sub">생성 '+totalCreated+'개</div></div>'
      +'</div>'
      +'<div class="stats-tabs">'
        +'<button type="button" class="stats-tab'+(mode==='daily'?' active':'')+'" data-stats-mode="daily">일간(7일)</button>'
        +'<button type="button" class="stats-tab'+(mode==='weekly'?' active':'')+'" data-stats-mode="weekly">주간(5주)</button>'
        +'<button type="button" class="stats-tab'+(mode==='monthly'?' active':'')+'" data-stats-mode="monthly">월간(6개월)</button>'
        +'<button type="button" class="stats-tab'+(mode==='yearly'?' active':'')+'" data-stats-mode="yearly">연간</button>'
      +'</div>'
      +'<div class="stats-card">'
        +'<div class="stats-card-head"><span class="stats-card-title">'+titleLbl+'</span><div class="stats-legend"><span class="stats-leg-item"><span class="stats-leg-dot" style="background:#2d7ff9"></span>완료</span><span class="stats-leg-item"><span class="stats-leg-dot" style="background:#f59e0b"></span>생성</span></div></div>'
        +'<div class="stats-svg-wrap">'+buildStatsSvgChart(buckets)+'</div>'
        +'<div class="stats-foot-summary"><span>기간 생성 <b>'+pC+'개</b></span><span>기간 완료 <b>'+pD+'개</b></span><span>평균 <b>'+pAvg+'개/'+unitLbl+'</b></span></div>'
      +'</div>'
      +'<div class="stats-card">'
        +'<div class="stats-card-head"><span class="stats-card-title">생성 대비 완료율</span><span style="font-size:12px;font-weight:800;color:var(--blue)">'+pD+'/'+pC+' ('+pRate+'%)</span></div>'
        +'<div class="stats-rate-list">'+rateRowsHtml+'</div>'
      +'</div>'
      +'</div>';
    back.querySelector('[data-stats-close]').onclick=()=>back.remove();
    back.querySelectorAll('[data-stats-open]').forEach(card=>{
      const openSub=()=>{subView=card.dataset.statsOpen;allMonthsLimit=1;renderModal()};
      card.onclick=openSub;
      card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openSub()}};
    });
    back.querySelectorAll('[data-stats-mode]').forEach(btn=>btn.onclick=()=>{mode=btn.dataset.statsMode;renderModal()});
  };
  back.onclick=e=>{if(e.target===back)back.remove()};
  document.body.appendChild(back);
  renderModal();
}
return {init,getDeletedStatsLog:()=>deletedStatsLog,recordDeletedTasksStats,mergeDeletedStatsLog,openStatsModal,recordActivityDay,recordActivityToday,getActivityDays,mergeActivityDays,getActiveUsageDays:()=>[...collectActiveUsageDays()].sort()};
})();
