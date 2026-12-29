/**
 * 양식14 기존 meeting_minutes.html의 추가 연결 스크립트.
 * 기존 서명/임시저장/인쇄 코드 삭제 및 교체 금지.
 * 1) 아래 F14_WEB_APP_URL만 실제 새 웹앱 /exec URL로 바꾸세요.
 * 2) 기존 </body> 직전에 아래 한 줄을 추가하세요.
 *    <script src="./meeting_minutes_submit_patch.js"></script>
 */
(() => {
  'use strict';
  const F14_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwd3l5KjYmrwdbzscXGAke1nTZJ1TqCnONhL-GfZB2DKTCmeNDnSFSXRvZi29Ip54iSUQ/exec';
  const F14_RESULT_TYPE = 'F14_SUBMIT_RESULT';
  const F14_SERVER_VERSION = 'F14-STANDALONE-20261229-NK1';
  const ccTestMode = new URLSearchParams(location.search).get('cc_test') === '1';
  const $ = id => document.getElementById(id);
  const form = $('minutesForm');
  const btn = $('submitBtn');
  const status = $('status');
  if (!form || !btn || !status) return;

  // ① 기존 작성화면과 관리자 취합시트 사이에 필요한 입력란만 추가.
  const insertBefore = $('meetingAt').closest('.form-row');
  // 회의 시작·종료 입력은 HTML 본문에서 출장신청서처럼 나란히 표시합니다.
  // 브라우저 시계의 1분 단위 선택을 사용하지 않습니다.
  // 각 날짜 입력과 30분 단위 시간 목록을 합쳐 기존 서버용 필드에 저장합니다.
  const meetingTimeControls = [];
  for (const id of ['meetingAt','meetingEndAt']) {
    const original = $(id);
    const host = original.parentElement;
    const controls = document.createElement('div');
    controls.className = 'meeting-time-controls editor';
    const date = document.createElement('input');
    date.type = 'date';
    date.className = 'editor';
    date.required = true;
    date.setAttribute('aria-label', id === 'meetingAt' ? '회의 시작 날짜' : '회의 종료 날짜');
    const slot = document.createElement('select');
    slot.className = 'editor';
    slot.required = true;
    slot.setAttribute('aria-label', id === 'meetingAt' ? '회의 시작 시간' : '회의 종료 시간');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '시간 선택';
    slot.append(placeholder);
    for (let h=0;h<24;h++) for (const m of ['00','30']) {
      const option = document.createElement('option');
      option.value = String(h).padStart(2,'0') + ':' + m;
      option.textContent = option.value;
      slot.append(option);
    }
    original.type = 'hidden';
    original.required = false;
    controls.append(date,slot);
    host.insertBefore(controls,original);
    function sync() {
      original.value = date.value && slot.value ? date.value + 'T' + slot.value : '';
      original.dispatchEvent(new Event('input',{bubbles:true}));
    }
    date.addEventListener('change',sync);
    slot.addEventListener('change',sync);
    meetingTimeControls.push({original,date,slot});
  }
  function restoreMeetingTimeControls() {
    for (const {original,date,slot} of meetingTimeControls) {
      const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:(?:00|30))$/.exec(original.value);
      date.value = match ? match[1] : '';
      slot.value = match ? match[2] : '';
    }
  }
  $('loadDraftBtn')?.addEventListener('click',()=>setTimeout(restoreMeetingTimeControls,0));
  form.addEventListener('reset',()=>setTimeout(()=>{
    for (const {original,date,slot} of meetingTimeControls) {
      date.value='';slot.value='';original.value='';
    }
  },0));
  function addInputRow(id, label, element) {
    const row = document.createElement('div');
    row.className = 'form-row';
    const lab = document.createElement('label');
    lab.className = 'cell-label';
    lab.htmlFor = id;
    lab.textContent = label;
    const cell = document.createElement('div');
    cell.className = 'cell-body';
    element.id = id;
    element.classList.add('editor');
    element.style.cssText = 'width:100%;min-width:0;padding:7px 8px;border:1px solid #c4d1ca;border-radius:4px;background:#fff;color:#213b32';
    const print = document.createElement('span');
    print.className = 'print-only';
    print.dataset.out = id; // 기존 syncPrint()가 PDF 인쇄에도 적용
    cell.append(element, print);
    row.append(lab, cell);
    insertBefore.parentElement.insertBefore(row, insertBefore);
  }
  const professor = document.createElement('input');
  professor.type = 'text';
  professor.maxLength = 100;
  professor.required = true;
  professor.placeholder = '담당교수 성명';
  addInputRow('professorName', '담당교수', professor);

  const expense = document.createElement('select');
  for (const [value, label] of [['','선택'],['식대','식대'],['다과','다과']]) {
    const option=document.createElement('option');
    option.value=value; option.textContent=label;
    expense.append(option);
  }
  addInputRow('expenseType', '지출구분', expense);

  const note = document.querySelector('.test-note');
  if (note) note.textContent = ccTestMode
    ? '사업비 집행 TEST에서는 이 화면에서 서버로 직접 제출하지 않습니다. PDF로 저장 후 해당 집행건에 첨부하세요.'
    : /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(F14_WEB_APP_URL)
    ? '작성 후 저장 및 제출을 누르세요.'
    : '사업단 PDF 자동접수 서버는 아직 연결 전입니다. 기존 PDF 저장·인쇄 기능은 사용할 수 있습니다.';

  // 기존 임시저장 및 불러오기 기능은 유지하면서 추가한 2개 입력값도 복원.
  const extraDraftKey = 'airobotics.form14.minutes.extra.v1';
  const extraIds = ['professorName','expenseType','meetingEndAt'];
  const saveExtras = () => {
    const data = Object.fromEntries(extraIds.map(id => [id, $(id).value]));
    try { localStorage.setItem(extraDraftKey, JSON.stringify(data)); } catch(err) {}
  };
  const loadExtras = () => {
    try {
      const data = JSON.parse(localStorage.getItem(extraDraftKey) || '{}');
      for (const id of extraIds) if (typeof data[id] === 'string') $(id).value = data[id];
    } catch(err) {}
  };
  // 기존 임시저장/불러오기 버튼과 새 종료시간을 일반 접수 모드에서도 연결합니다.
  $('saveDraftBtn')?.addEventListener('click', saveExtras);
  $('loadDraftBtn')?.addEventListener('click', () => setTimeout(loadExtras, 0));
  if (ccTestMode) loadExtras();
  // 교과목 집행 TEST에서 연 회의록만 사전 입력합니다. 민감한 접속키나 지출 토큰은 전달하지 않습니다.
  if (ccTestMode) {
    const param = new URLSearchParams(location.search);
    const course = String(param.get('courseName') || '').slice(0,150);
    const professorName = String(param.get('professorName') || '').slice(0,100);
    const fee = String(param.get('meetingFee') || '');
    if (course) {
      const category = form.querySelector('input[name="meetingCategory"][value="기업협업교과목"]');
      if (category) { category.checked = true; category.dispatchEvent(new Event('change',{bubbles:true})); }
      $('courseName').value = course;
    }
    if (professorName) $('professorName').value = professorName;
    if (/^\d{1,10}$/.test(fee) && Number(fee)<=1000000000) $('meetingFee').value=fee;
    const guidance = document.createElement('div');
    guidance.className='test-note no-print';
    guidance.style.cssText='background:#fff3d6;color:#76551e;border:1px solid #e4c479;border-radius:6px;padding:10px;margin:12px 0';
    guidance.textContent='사업비 집행 TEST: 회의 일시와 세부 내용을 작성한 뒤 「PDF로 저장」을 사용하고, 이전 화면에서 이 집행건의 「양식 14 회의록」 요청으로 파일을 제출하세요. 이 화면의 서버 제출 기능은 비활성화되어 있습니다.';
    const sheet = document.querySelector('.sheet');
    if (sheet) sheet.prepend(guidance);
  }
  if (ccTestMode) {
    form.addEventListener('input', event => { if (extraIds.includes(event.target.id)) saveExtras(); });
    form.addEventListener('change', event => { if (extraIds.includes(event.target.id)) saveExtras(); });
  }

  // ② Apps Script는 일반 form POST로 호출: 브라우저 CORS 문제 방지.
  const iframe = document.createElement('iframe');
  iframe.name = 'f14SubmissionFrame';
  iframe.title = '회의록 제출 처리';
  iframe.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;border:0';
  document.body.appendChild(iframe);

  const configured = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(F14_WEB_APP_URL);
  btn.textContent = ccTestMode ? 'TEST: 직접 서버 제출 불가' : (configured ? '저장 및 제출' : '저장 및 제출 (서버 연결 필요)');
  btn.title = ccTestMode ? 'TEST에서는 PDF로 저장 후 해당 집행건에 별도 제출하세요.' : (configured ? '단독 회의록을 사업단 구글시트에 접수합니다.' : '새로 배포한 양식14 웹앱 URL을 스크립트에 입력하세요.');
  btn.disabled = !configured || ccTestMode;
  btn.setAttribute('aria-disabled', String(!configured || ccTestMode));
  if (!configured || ccTestMode) return;

  const report = (text, isError=false) => {
    status.textContent=text;
    status.className = 'status submit-status no-print' + (isError ? ' error' : '');
  };
  let submissionId = '', attemptNonce = '', pendingPayload = null;
  let inFlight = false, completed = false, timeoutId = null;
  const reset = $('resetBtn');
  const disabledBefore = new Map();
  const canvas = $('writerSignature');
  const originalPointerEvents = canvas.style.pointerEvents;
  form.addEventListener('submit', e => e.preventDefault());
  function freeze(on) {
    if (on) {
      for (const el of form.querySelectorAll('input,select,textarea,button')) {
        if (!disabledBefore.has(el)) disabledBefore.set(el, el.disabled);
        el.disabled = true;
      }
      canvas.style.pointerEvents = 'none';
    } else {
      for (const [el,old] of disabledBefore) el.disabled=old;
      disabledBefore.clear();
      canvas.style.pointerEvents=originalPointerEvents;
    }
  }
  function submitState(on, label='저장 및 제출') {
    btn.disabled=on;btn.setAttribute('aria-disabled',String(on));btn.textContent=label;
  }
  function waitRetry(message) {
    clearTimeout(timeoutId);inFlight=false;reset.disabled=false;
    submitState(false,'다시 제출');report(message,true);
  }
  // 같은 제출번호·같은 내용을 유지하여 응답 지연 시 중복 접수를 막는다.
  function selectValue(name) {
    const selected=form.querySelector('input[name="'+name+'"]:checked');
    return selected ? selected.value : '';
  }
  function text(id) { return ($(id)?.value || '').trim(); }
  function collectAttendees() {
    return [...$('attendeeRows').querySelectorAll('tr')]
      .map(tr => Object.fromEntries(['org','name','rank','dept','studentNo'].map(key => [
        key, (tr.querySelector('input[data-key="'+key+'"]')?.value || '').trim()
      ])))
      .filter(row => row.name);
  }
  function validate() {
    const category=selectValue('meetingCategory');
    if (!category) return report('회의 구분을 선택하세요.',true),false;
    if (category==='기업협업교과목'&&!text('courseName')) return report('기업협업교과목명을 입력하세요.',true),false;
    if (category==='비교과프로그램'&&(!text('programName')||!selectValue('programType'))) return report('비교과프로그램명 및 구분을 입력하세요.',true),false;
    if (category==='그 외 기타'&&!text('categoryOther')) return report('기타 구분을 입력하세요.',true),false;
    if (category==='비교과프로그램'&&selectValue('programType')==='기타'&&!text('programTypeOther')) return report('비교과프로그램의 기타 내용을 입력하세요.',true),false;
    const start = text('meetingAt'), end = text('meetingEndAt');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)$/.test(start) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)$/.test(end) || end <= start) {
      return report('회의 시작·종료시간은 30분 단위이며 종료는 시작 이후여야 합니다.',true),false;
    }
    if (!form.reportValidity()) return report('필수 입력란을 확인하세요.',true),false;
    if (text('meetingFee')!=='' && (!/^\d+$/.test(text('meetingFee')) || Number(text('meetingFee'))>1000000000)) return report('회의비 금액을 확인하세요.',true),false;
    if (Number(text('meetingFee')||0)>0&&!text('expenseType')) return report('지출구분(식대/다과)을 선택하세요.',true),false;
    if (!collectAttendees().length) return report('회의 참석자를 한 명 이상 입력하세요.',true),false;
    return true;
  }
  function mkReceipt() {
    if (!submissionId) submissionId='F14-'+crypto.randomUUID();
    return submissionId;
  }
  function makePostField(target, key, value) {
    const input=document.createElement('input');
    input.type='hidden'; input.name=key; input.value=String(value ?? '');
    target.appendChild(input);
  }
  btn.addEventListener('click', async () => {
    if (inFlight || completed) return;
    if (!pendingPayload) {
      if (!validate()) return;
      const category=selectValue('meetingCategory');
      let programType=selectValue('programType');
      if(programType==='기타')programType+=' ('+text('programTypeOther')+')';
      const file=$('receiptFile')?.files?.[0];
      let receiptData='';
      if(file){
        if(!['application/pdf','image/jpeg','image/png'].includes(file.type)||file.size>5242880||!file.size){report('영수증은 PDF, JPG, PNG 형식으로 5MB 이하만 가능합니다.',true);return;}
        inFlight=true;freeze(true);reset.disabled=true;submitState(true,'첨부 처리 중');
        try{receiptData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file);});}
        catch(err){inFlight=false;freeze(false);reset.disabled=false;submitState(false);report('영수증을 읽지 못했습니다. 다시 선택하세요.',true);return;}
      }
      pendingPayload={
        receiptData,
        version:'3',submissionId:mkReceipt(),website:'',
        meetingCategory:category,
        categoryOther:category==='그 외 기타'?text('categoryOther'):'',
        courseName:category==='기업협업교과목'?text('courseName'):'',
        programName:category==='비교과프로그램'?text('programName'):'',
        programType:category==='비교과프로그램'?programType:'',
        professorName:text('professorName'),expenseType:text('expenseType'),
        meetingAt:text('meetingAt'),meetingEndAt:text('meetingEndAt'),meetingFee:text('meetingFee'),
        meetingLocation:text('meetingLocation'),meetingPurpose:text('meetingPurpose'),
        meetingContent:text('meetingContent'),attendeesJson:JSON.stringify(collectAttendees())
      };
    }
    attemptNonce=crypto.randomUUID().replace(/-/g,'');
    const post=document.createElement('form');
    post.method='POST';post.action=F14_WEB_APP_URL;post.target=iframe.name;post.acceptCharset='UTF-8';post.style.display='none';
    for(const [key,value] of Object.entries({...pendingPayload,responseNonce:attemptNonce}))makePostField(post,key,value);
    document.body.appendChild(post);
    inFlight=true;freeze(true);reset.disabled=true;submitState(true,'제출 중');report('사업단 접수 중입니다.');
    try{post.submit();}catch(err){waitRetry('접수 결과를 확인하지 못했습니다. 동일 내용으로 다시 제출하세요.');}
    finally{post.remove();}
    if(inFlight)timeoutId=setTimeout(()=>{if(inFlight)waitRetry('접수 결과 확인이 지연됩니다. 동일 내용으로 다시 제출하세요.');},pendingPayload.receiptData?60000:20000);
  });
  const isGoogleOrigin=origin=>origin==='https://script.google.com'||/^https:\/\/[a-z0-9.-]+\.googleusercontent\.com$/.test(origin);
  // 기존 HTML의 다시 작성 확인·초기화가 성공한 경우만 처리한다.
  form.addEventListener('f14:reset',()=>{
    if(inFlight)return;
    clearTimeout(timeoutId);completed=false;submissionId='';attemptNonce='';pendingPayload=null;
    freeze(false);
    for(const id of extraIds)$(id).value='';
    btn.classList.remove('is-complete');submitState(false);report('');
  });
  window.addEventListener('message',event=>{
    const msg=event.data;
    if(!inFlight||!isGoogleOrigin(event.origin)||!msg||typeof msg!=='object'||
      msg.type!==F14_RESULT_TYPE||msg.version!==F14_SERVER_VERSION||msg.receipt!==submissionId||msg.nonce!==attemptNonce)return;
    clearTimeout(timeoutId);inFlight=false;reset.disabled=false;
    if(msg.success&&msg.stage==='stored'){
      completed=true;btn.classList.add('is-complete');submitState(true,'제출완료');
      report('');status.classList.add('submitted');
      const strong=document.createElement('strong');strong.textContent='제출완료';
      const detail=document.createElement('span');detail.textContent=' · 접수번호 '+msg.receipt;
      status.replaceChildren(strong,detail);
      return;
    }
    if(msg.stage==='validation'){
      pendingPayload=null;submissionId='';attemptNonce='';freeze(false);submitState(false);report(msg.message||'입력 내용을 확인하세요.',true);
    }else waitRetry(msg.message||'동일 내용으로 다시 제출하세요.');
  });
})();
