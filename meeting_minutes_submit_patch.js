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
  const ccTestMode = new URLSearchParams(location.search).get('cc_test') === '1';
  const $ = id => document.getElementById(id);
  const form = $('minutesForm');
  const btn = $('submitBtn');
  const status = $('status');
  if (!form || !btn || !status) return;

  // ① 기존 작성화면과 관리자 취합시트 사이에 필요한 입력란만 추가.
  const insertBefore = $('meetingAt').closest('.form-row');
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
    ? '작성자 서명 후 하단의 「저장 및 제출」을 누르면 회의록 PDF가 사업단 Drive에 자동 저장됩니다. 영수증은 별도 폴더에 제출하세요.'
    : '사업단 PDF 자동접수 서버는 아직 연결 전입니다. 기존 PDF 저장·인쇄 기능은 사용할 수 있습니다.';

  // 기존 임시저장 및 불러오기 기능은 유지하면서 추가한 2개 입력값도 복원.
  const extraDraftKey = 'airobotics.form14.minutes.extra.v1';
  const extraIds = ['professorName','expenseType'];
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
  loadExtras();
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
  $('saveDraftBtn')?.addEventListener('click', saveExtras);
  $('loadDraftBtn')?.addEventListener('click', () => { setTimeout(loadExtras, 0); });
  form.addEventListener('input', event => { if (extraIds.includes(event.target.id)) saveExtras(); });
  form.addEventListener('change', event => { if (extraIds.includes(event.target.id)) saveExtras(); });

  // ② Apps Script는 일반 form POST로 호출: 브라우저 CORS 문제 방지.
  const iframe = document.createElement('iframe');
  iframe.name = 'f14SubmissionFrame';
  iframe.title = '회의록 제출 처리';
  iframe.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;border:0';
  document.body.appendChild(iframe);

  const configured = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(F14_WEB_APP_URL);
  btn.textContent = ccTestMode ? 'TEST: 직접 서버 제출 불가' : (configured ? '저장 및 제출' : '저장 및 제출 (서버 연결 필요)');
  btn.title = ccTestMode ? 'TEST에서는 PDF로 저장 후 해당 집행건에 별도 제출하세요.' : (configured ? '서명 PDF를 사업단 Drive에 저장합니다.' : '새로 배포한 양식14 웹앱 URL을 스크립트에 입력하세요.');
  btn.disabled = !configured || ccTestMode;
  btn.setAttribute('aria-disabled', String(!configured || ccTestMode));
  if (!configured || ccTestMode) return;

  const report = (text, isError=false) => {
    status.textContent=text;
    status.className = 'status submit-status no-print' + (isError ? ' error' : '');
  };
  let submissionId = '';
  let inFlight = false;
  let completed = false;
  let timeoutId = null;
  form.addEventListener('input', () => {
    if (!inFlight && !completed) submissionId = '';
  });
  form.addEventListener('change', () => {
    if (!inFlight && !completed) submissionId = '';
  });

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
    if (!form.reportValidity()) return report('필수 입력란을 확인하세요.',true),false;
    if (text('meetingFee')!=='' && (!/^\d+$/.test(text('meetingFee')) || Number(text('meetingFee'))>1000000000)) return report('회의비 금액을 확인하세요.',true),false;
    if (Number(text('meetingFee')||0)>0&&!text('expenseType')) return report('지출구분(식대/다과)을 선택하세요.',true),false;
    if (!collectAttendees().length) return report('회의 참석자를 한 명 이상 입력하세요.',true),false;
    if (!text('writerName')) return report('작성자 성명을 입력하세요.',true),false;
    if ($('writerSignBox').dataset.signed!=='true') return report('작성자 서명을 입력하세요.',true),false;
    return true;
  }
  function mkReceipt() {
    if (!submissionId) {
      const random = typeof crypto!=='undefined' && crypto.randomUUID ? crypto.randomUUID() :
        (Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,14));
      submissionId='F14-'+random;
    }
    return submissionId;
  }
  function makePostField(target, key, value) {
    const input=document.createElement('input');
    input.type='hidden'; input.name=key; input.value=String(value ?? '');
    target.appendChild(input);
  }
  btn.addEventListener('click', () => {
    if (inFlight || completed || !validate()) return;
    const category=selectValue('meetingCategory');
    let programType=selectValue('programType');
    if (programType==='기타') programType += ' ('+text('programTypeOther')+')';
    const payload={
      version:'1', submissionId:mkReceipt(), website:'',
      meetingCategory:category,
      categoryOther:category==='그 외 기타' ? text('categoryOther') : '',
      courseName:category==='기업협업교과목' ? text('courseName') : '',
      programName:category==='비교과프로그램' ? text('programName') : '',
      programType:category==='비교과프로그램' ? programType : '',
      professorName:text('professorName'), expenseType:text('expenseType'),
      meetingAt:text('meetingAt'), meetingFee:text('meetingFee'),
      meetingLocation:text('meetingLocation'), meetingPurpose:text('meetingPurpose'),
      meetingContent:text('meetingContent'), attendeesJson:JSON.stringify(collectAttendees()),
      writerName:text('writerName'), receiptLink:'',
      signatureData:$('writerSignature').toDataURL('image/png')
    };
    const post=document.createElement('form');
    post.method='POST'; post.action=F14_WEB_APP_URL;
    post.target=iframe.name;
    post.acceptCharset='UTF-8';
    post.style.display='none';
    for (const [key,value] of Object.entries(payload)) makePostField(post,key,value);
    document.body.appendChild(post);
    inFlight=true; btn.disabled=true; btn.setAttribute('aria-disabled','true');
    report('서명 PDF 생성 및 사업단 접수 중입니다. 결과가 표시될 때까지 이 화면을 유지하세요.');
    try { post.submit(); } catch(err) {
      inFlight=false;btn.disabled=false;btn.setAttribute('aria-disabled','false');
      report('제출 화면을 열지 못했습니다. 다시 시도하세요.',true);
    } finally { post.remove(); }
    clearTimeout(timeoutId);
    timeoutId=setTimeout(() => {
      if (!inFlight) return;
      inFlight=false; btn.disabled=false; btn.setAttribute('aria-disabled','false');
      report('접수 결과를 확인하지 못했습니다. 먼저 사업단 관리시트를 확인한 뒤, 필요하면 같은 화면에서 다시 제출하세요.',true);
    },120000);
  });

  const isGoogleOrigin = origin => origin==='https://script.google.com' ||
    /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com$/.test(origin) || origin==='null';
  $('resetBtn')?.addEventListener('click', () => {
    // 기존 초기화 핸들러 뒤에서 상태만 재설정합니다.
    // 취소 선택 시 기존 값이 남아 있으므로 제출 완료 상태도 유지합니다.
    if (!completed && !submissionId) return;
    if (form.querySelector('#writerName')?.value || $('writerSignBox')?.dataset.signed === 'true') return;
    completed = false;
    submissionId = '';
    inFlight = false;
    clearTimeout(timeoutId);
    status.className = 'status submit-status no-print';
    btn.classList.remove('is-complete');
    btn.textContent = configured ? '저장 및 제출' : '저장 및 제출 (서버 연결 필요)';
    btn.disabled = !configured;
    btn.setAttribute('aria-disabled', String(!configured));
    for (const id of extraIds) $(id).value = '';
    saveExtras();
  });

  window.addEventListener('message', event => {
    const msg=event.data;
    if (!isGoogleOrigin(event.origin) || !msg || typeof msg!=='object' ||
        msg.type!==F14_RESULT_TYPE || !inFlight || msg.receipt!==submissionId) return;
    clearTimeout(timeoutId);
    inFlight=false;
    if (msg.success) {
      completed=true;
      btn.textContent='제출완료';
      btn.classList.add('is-complete');
      btn.disabled=true;
      btn.setAttribute('aria-disabled','true');
      report('');
      status.classList.add('submitted');
      const strong=document.createElement('strong');
      strong.textContent='제출완료';
      const detail=document.createElement('span');
      detail.textContent=' · 접수번호 '+msg.receipt+' · PDF가 사업단 Drive에 저장되었습니다.';
      status.replaceChildren(strong, detail);
    } else {
      btn.disabled=false; btn.setAttribute('aria-disabled','false');
      report(msg.message || '접수 오류. 동일 화면에서 재시도하세요.',true);
    }
  });
})();