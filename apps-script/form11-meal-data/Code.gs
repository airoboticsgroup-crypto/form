/**
 * 우선순위 9 · 양식 11: 야간 및 휴일 식대 업무일지 데이터 전용 접수
 * 개발 검증용 전용 프로젝트용 Code.gs. 기존 운영 프로젝트에 붙이지 마세요.
 * 현재 구글시트: 양식11_야간휴일식대_접수관리_개발검증
 * 개발본으로만 저장, 운영 배포 미실시.
 */
const MEAL_DB = Object.freeze({
  spreadsheetId: '1avfjr-80RVgd5z6M-lF_5ehFsdhHF64-cEEMmt4VB4s',
  head: '접수현황',
  rows: '식대내역',
  mainHeader: ['접수번호','접수일시','업무구분','교과목·프로그램명','신청자','신청일','신청건수','신청합계(원)','처리상태','nKURIS 등록번호','nKURIS 등록일','담당자','검토메모','요청키','내용해시'],
  itemHeader: ['접수번호','행번호','참여유형','성명','근무일시','업무내용','사용금액(원)']
});

function doGet() {
  return HtmlService.createHtmlOutputFromFile('MealData')
    .setTitle('양식11 야간 및 휴일 식대 · 데이터 접수')
    .addMetaTag('viewport','width=device-width,initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function MEAL_verifySetup() {
  const book=SpreadsheetApp.openById(MEAL_DB.spreadsheetId);
  mealSheets_(book);
  Logger.log('접수관리 시트 연결 검증 완료: '+book.getUrl());
}

function mealSheets_(book) {
  const head=book.getSheetByName(MEAL_DB.head),rows=book.getSheetByName(MEAL_DB.rows);
  if (!head||!rows) throw Error('접수현황 및 식대내역 시트를 확인하세요.');
  if (head.getRange(1,1,1,MEAL_DB.mainHeader.length).getValues()[0].join('|')!==MEAL_DB.mainHeader.join('|') ||
      rows.getRange(1,1,1,MEAL_DB.itemHeader.length).getValues()[0].join('|')!==MEAL_DB.itemHeader.join('|')) {
    throw Error('접수관리 시트 머리글이 변경되었습니다. 개발 코드와 대조하세요.');
  }
  return {head,rows};
}

function submitMealData(raw) {
  const p=mealValidate_(raw);
  const hash=mealHash_(JSON.stringify(p));
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(25000))throw Error('접수가 몰리고 있습니다. 동일 화면에서 다시 제출해 주세요.');
  try {
    const sheets=mealSheets_(SpreadsheetApp.openById(MEAL_DB.spreadsheetId));
    const head=sheets.head,items=sheets.rows;
    const size=Math.max(0,head.getLastRow()-1);
    let ix=0;
    if(size){
      const keys=head.getRange(2,14,size,1).getValues();
      ix=keys.findIndex(r=>r[0]===p.requestKey);
      if(ix>=0)ix+=2;
      else ix=0;
    }
    let receipt,receivedAt,alreadySubmitted=!!ix;
    if(ix) {
      if(head.getRange(ix,15).getValue()!==hash)throw Error('동일 요청키에 다른 내용이 이미 등록되었습니다. 관리자에게 문의하세요.');
      receipt=String(head.getRange(ix,1).getValue());
      const d=head.getRange(ix,2).getValue();receivedAt=d instanceof Date?d:new Date(d);
    }else{
      receivedAt=new Date();
      receipt='ML-'+Utilities.formatDate(receivedAt,'Asia/Seoul','yyyyMMdd')+'-'+p.requestKey.replace(/-/g,'').slice(0,16).toUpperCase();
      const values=[
        receipt,receivedAt,p.category,p.course,p.applicant,mealDate_(p.date),
        p.rows.length,p.rows.reduce((sum,x)=>sum+x.amount,0),'접수',
        '', '', '', '',p.requestKey,hash
      ].map(mealSafeCell_);
      const next=Math.max(2,head.getLastRow()+1);
      if(next>head.getMaxRows())head.insertRowsAfter(head.getMaxRows(),100);
      head.getRange(next,1,1,MEAL_DB.mainHeader.length).setValues([values]);
      head.getRange(next,2).setNumberFormat('yyyy-mm-dd hh:mm');
      head.getRange(next,6).setNumberFormat('yyyy-mm-dd');
      head.getRange(next,8).setNumberFormat('#,##0');
    }
    // main 기록 후 중단된 경우 동일 요청으로 식대내역을 재시도해서 복구
    const last=Math.max(0,items.getLastRow()-1);
    const n=last?items.getRange(2,1,last,1).getValues().filter(row=>String(row[0])===receipt).length:0;
    if(n===0){
      const target=Math.max(2,items.getLastRow()+1),need=target+p.rows.length-1;
      if(need>items.getMaxRows())items.insertRowsAfter(items.getMaxRows(),need-items.getMaxRows()+100);
      const rows=p.rows.map((x,i)=>[
        receipt,i+1,x.type,x.name,mealDateTime_(x.when),x.work,x.amount
      ].map(mealSafeCell_));
      items.getRange(target,1,rows.length,7).setValues(rows);
      items.getRange(target,5,rows.length,1).setNumberFormat('yyyy-mm-dd hh:mm');
      items.getRange(target,7,rows.length,1).setNumberFormat('#,##0');
    }else if(n!==p.rows.length){
      throw Error('출장 내역이 아닌 식대내역이 일부만 기록되었습니다. 담당자가 확인해야 합니다.');
    }
    SpreadsheetApp.flush();
    return {receipt,receivedAt:receivedAt.toISOString(),alreadySubmitted};
  }finally{lock.releaseLock();}
}
function mealValidate_(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('식대 데이터가 올바르지 않습니다.');
  if('signature' in raw||'files' in raw)throw Error('식대는 데이터만 접수합니다. 서명·첨부자료는 전송하지 마세요.');
  const text=(v,label,max,required)=>{if(typeof v!=='string')throw Error(label+' 입력 오류');v=v.trim();if((required&&!v)||v.length>max)throw Error(label+'을 확인하세요.');return v;};
  const p={requestKey:text(raw.requestKey,'요청키',40,true),category:text(raw.category,'업무구분',120,true),course:text(raw.course,'교과목·프로그램명',200,true),applicant:text(raw.applicant,'신청자',60,true),date:text(raw.date,'신청일',10,true)};
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.requestKey))throw Error('요청키 오류: 새로고침 후 입력하세요.');
  mealDate_(p.date);
  if(!Array.isArray(raw.rows)||!raw.rows.length||raw.rows.length>30)throw Error('식대내역은 1~30건만 허용합니다.');
  p.rows=raw.rows.map((x,i)=>{
    if(!x||typeof x!=='object'||Array.isArray(x))throw Error('식대내역을 확인하세요.');
    const row={type:text(x.type,'참여유형',20,true),name:text(x.name,'성명',60,true),when:text(x.when,'근무일시',16,true),work:text(x.work,'업무내용',1000,true),amount:Number(x.amount)};
    if(!['참여교원','사업단소속교직원','학생TA'].includes(row.type))throw Error('참여유형을 확인하세요.');
    mealDateTime_(row.when);
    if(!Number.isSafeInteger(row.amount)||row.amount<1||row.amount>30000)throw Error((i+1)+'행 금액은 1~30,000원이어야 합니다.');
    return row;
  });
  return p;
}
function mealDate_(v){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('신청일을 확인하세요.');
  const d=new Date(v+'T00:00:00+09:00');
  if(isNaN(d.getTime())||Utilities.formatDate(d,'Asia/Seoul','yyyy-MM-dd')!==v)throw Error('신청일이 유효하지 않습니다.');
  return d;
}
function mealDateTime_(v){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw Error('근무일시를 확인하세요.');
  const d=new Date(v+':00+09:00');
  if(isNaN(d.getTime())||Utilities.formatDate(d,'Asia/Seoul',"yyyy-MM-dd'T'HH:mm")!==v)throw Error('근무일시가 유효하지 않습니다.');
  return d;
}
function mealSafeCell_(v){return typeof v==='string' && /^[=+@-]/.test(v)?"'"+v:v;}
function mealHash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');}
