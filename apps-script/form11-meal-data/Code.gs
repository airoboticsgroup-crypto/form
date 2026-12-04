/**
 * 우선순위 9 / 접속 양식11: 야간·휴일 식대 업무일지 전체 신청정보 취합
 * 검증용 전용 Apps Script 소스: 실운영 프로젝트와 미연결
 * nKURIS 입력항목을 추정·선별하지 않으며 신청서 전체 입력값을 행별 저장합니다.
 */
const MEAL_DB=Object.freeze({
  spreadsheetId:'1avfjr-80RVgd5z6M-lF_5ehFsdhHF64-cEEMmt4VB4s',
  sheetName:'신청서취합',
  headers:['접수번호','접수일시','사업명','과제책임자','구분',
    '교과목명 또는 비교과프로그램명','신청일','신청자 성명','신청자 서명 파일 링크',
    '참여 유형','성명','근무일시','업무 내용','사용금액(원)',
    '집행구분(식대·다과)','회의록 분류','담당교수','회의록 교수별 폴더 링크',
    '회의록 파일 링크','신청서 행번호','요청키','내용해시'],
  project:'로봇특성화대학사업단',
  principal:'사업단장 최용훈',
  signatureFolderProperty:'MEAL_SIGNATURE_FOLDER_ID',
  meetingFolderIds:Object.freeze({
    '교과':'1Jgook3Tlvssf01u5nRip08x-015y7ryp',
    '비교과':'1PjHWrYfWO-9yVP4v2ucjKwwTh0WHxnoe',
    '기타':'1SEjDviAGF8MRYD0HcDIOW80NUD4K7UtM'
  }),
  maxRowsPerApplication:30,
  maxMeetingFiles:3,
  maxMeetingFileBytes:5*1024*1024,
  maxMeetingTotalBytes:10*1024*1024
});

/** 개발 프로젝트 소유자만 최초 1회 실행. 서명 폴더는 한 개만 만듭니다. */
function MEAL_verifySetup(){
  const owner=Session.getEffectiveUser().getEmail();
  const actor=Session.getActiveUser().getEmail();
  if(!owner||!actor||owner!==actor)throw Error('사업단 Apps Script 소유 계정에서 실행하세요.');
  const book=SpreadsheetApp.openById(MEAL_DB.spreadsheetId);
  mealSheet_(book);
  const props=PropertiesService.getScriptProperties();
  if(!props.getProperty(MEAL_DB.signatureFolderProperty)){
    const oldFolder=DriveApp.getFoldersByName('양식11_야간휴일식대_신청자서명');
    const folder=oldFolder.hasNext()?oldFolder.next():DriveApp.createFolder('양식11_야간휴일식대_신청자서명');
    props.setProperty(MEAL_DB.signatureFolderProperty,folder.getId());
  }
  for(const type of ['교과','비교과','기타']){
    const folder=DriveApp.getFolderById(MEAL_DB.meetingFolderIds[type]);
    if(folder.getName()!==type)throw Error('회의록 분류 폴더 이름/ID 오류: '+type);
  }
  Logger.log('신청서 DB·회의록 분류 3개 폴더·서명 저장폴더 확인 완료.');
}

function doGet(){
  return HtmlService.createHtmlOutputFromFile('MealData')
    .setTitle('양식11 야간·휴일 식대 업무일지 접수')
    .addMetaTag('viewport','width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function mealSheet_(book){
  const sheet=book.getSheetByName(MEAL_DB.sheetName);
  if(!sheet)throw Error('신청서취합 시트를 찾지 못했습니다.');
  const headers=sheet.getRange(1,1,1,MEAL_DB.headers.length).getValues()[0];
  if(headers.join('|')!==MEAL_DB.headers.join('|'))throw Error('신청서취합 머리글이 개발 코드와 일치하지 않습니다.');
  return sheet;
}

function submitMealData(raw){
  const p=mealValidate_(raw);
  const hash=mealHash_(JSON.stringify(p));
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))throw Error('접수가 몰리고 있습니다. 잠시 후 동일 화면에서 재시도하세요.');
  try{
    const sheet=mealSheet_(SpreadsheetApp.openById(MEAL_DB.spreadsheetId));
    const last=sheet.getLastRow();
    const existing=last>1?sheet.getRange(2,21,last-1,1).getValues().findIndex(r=>r[0]===p.requestKey):-1;
    if(existing>=0){
      const row=existing+2;
      if(String(sheet.getRange(row,22).getValue())!==hash)throw Error('동일 접수키에 다른 신청내용이 존재합니다. 관리자를 통해 확인하세요.');
      return {receipt:String(sheet.getRange(row,1).getValue()),alreadySubmitted:true,
        receivedAt:mealIso_(sheet.getRange(row,2).getValue())};
    }
    const now=new Date();
    const receipt='ML-'+Utilities.formatDate(now,'Asia/Seoul','yyyyMMdd')+'-'+p.requestKey.replace(/-/g,'').toUpperCase();
    const signatureLink=mealStoreSignature_(receipt,p.signature);
    const meeting=mealStoreMinutes_(receipt,p.meetingCategory,p.professor,p.meetingFiles);
    const rows=p.rows.map((item,i)=>[
      receipt,now,MEAL_DB.project,MEAL_DB.principal,p.category,p.course,
      mealDate_(p.date),p.applicant,signatureLink,item.type,item.name,
      mealDateTime_(item.when),item.work,item.amount,
      item.expenseType,p.meetingCategory,p.professor,meeting.folderUrl,meeting.fileUrls,
      i+1,p.requestKey,hash
    ].map(mealCell_));
    const first=Math.max(2,sheet.getLastRow()+1);
    const lastNeeded=first+rows.length-1;
    if(lastNeeded>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),lastNeeded-sheet.getMaxRows()+50);
    // 신청서의 모든 항목을 한 번에 기록. 신청당 여러 식대행은 공통항목을 반복 저장.
    sheet.getRange(first,1,rows.length,MEAL_DB.headers.length).setValues(rows);
    sheet.getRange(first,2,rows.length,1).setNumberFormat('yyyy-mm-dd hh:mm');
    sheet.getRange(first,7,rows.length,1).setNumberFormat('yyyy-mm-dd');
    sheet.getRange(first,12,rows.length,1).setNumberFormat('yyyy-mm-dd hh:mm');
    sheet.getRange(first,14,rows.length,1).setNumberFormat('#,##0');
    SpreadsheetApp.flush();
    return {receipt,receivedAt:now.toISOString(),alreadySubmitted:false};
  }finally{lock.releaseLock();}
}

function mealValidate_(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('신청서 내용을 확인하세요.');
  const text=(v,label,max,required)=>{
    if(typeof v!=='string')throw Error(label+' 입력형식을 확인하세요.');
    const value=v.trim();
    if((required&&!value)||value.length>max)throw Error(label+'을 확인하세요.');
    return value;
  };
  const p={
    requestKey:text(raw.requestKey,'요청키',40,true),
    category:text(raw.category,'구분',120,true),
    course:text(raw.course,'교과목 또는 비교과프로그램명',200,true),
    applicant:text(raw.applicant,'신청자 성명',60,true),
    date:text(raw.date,'신청일',10,true),
    professor:text(raw.professor,'담당교수',60,true),
    meetingCategory:text(raw.meetingCategory,'회의록 구분',10,true)
  };
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.requestKey))
    throw Error('요청키가 올바르지 않습니다. 새로고침 후 다시 작성하세요.');
  mealDate_(p.date);
  if(!['교과','비교과','기타'].includes(p.meetingCategory))throw Error('회의록 분류를 선택하세요.');
  if(!/^[\p{L}\p{N} ._-]{2,60}$/u.test(p.professor)||p.professor==='..')throw Error('담당교수 성명을 확인하세요.');
  if(!Array.isArray(raw.rows)||raw.rows.length<1||raw.rows.length>MEAL_DB.maxRowsPerApplication)
    throw Error('식대 내역은 1~30행이어야 합니다.');
  p.rows=raw.rows.map((r,i)=>{
    if(!r||typeof r!=='object'||Array.isArray(r))throw Error('식대내역을 확인하세요.');
    const x={type:text(r.type,'참여 유형',30,true),name:text(r.name,'성명',60,true),
      when:text(r.when,'근무일시',16,true),work:text(r.work,'업무내용',1000,true),amount:Number(r.amount),
      expenseType:text(r.expenseType,'식대·다과 구분',10,true)};
    if(!['참여교원','사업단소속교직원','학생TA'].includes(x.type))
      throw Error((i+1)+'행 참여유형을 확인하세요.');
    mealDateTime_(x.when);
    if(!['식대','다과'].includes(x.expenseType))throw Error((i+1)+'행 집행구분을 선택하세요.');
    if(!Number.isSafeInteger(x.amount)||x.amount<1||x.amount>30000||r.amount==='')throw Error((i+1)+'행 금액은 1원~30,000원입니다.');
    return x;
  });
  // 원본 신청서의 '신청자 서명' 항목도 보존하되 서명 미등록 시 빈칸 처리.
  const sign=raw.signature===undefined?'':String(raw.signature);
  if(sign){
    if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sign)||sign.length>900000)
      throw Error('신청자 서명 이미지는 PNG 형식이어야 합니다.');
    const bytes=Utilities.base64Decode(sign.slice(sign.indexOf(',')+1));
    if(bytes.length>650000||bytes.length<8||Array.from(bytes.slice(0,8)).map(x=>x&255).join(',')!=='137,80,78,71,13,10,26,10')
      throw Error('서명 이미지가 올바르지 않습니다.');
    p.signature=sign;
  }else p.signature='';
  p.meetingFiles=mealValidateMinutes_(raw.meetingFiles||[]);
  return p;
}

function mealStoreSignature_(receipt,signature){
  if(!signature)return '';
  const folderId=PropertiesService.getScriptProperties().getProperty(MEAL_DB.signatureFolderProperty);
  if(!folderId)throw Error('관리자가 서명 저장폴더를 설정해야 합니다.');
  const folder=DriveApp.getFolderById(folderId),name=receipt+'_서명.png';
  const old=folder.getFilesByName(name);
  if(old.hasNext())return old.next().getUrl();
  const blob=Utilities.newBlob(Utilities.base64Decode(signature.split(',')[1]),'image/png',name);
  return folder.createFile(blob).getUrl();
}

/** 회의록은 교과/비교과/기타 -> 담당교수 순으로 보관. 이미 있는 폴더는 재사용. */
function mealProfessorFolder_(meetingCategory,professor){
  const parentId=MEAL_DB.meetingFolderIds[meetingCategory];
  if(!parentId)throw Error('회의록 분류를 확인하세요.');
  const parent=DriveApp.getFolderById(parentId);
  const old=parent.getFoldersByName(professor);
  return old.hasNext()?old.next():parent.createFolder(professor);
}
function mealValidateMinutes_(value){
  if(!Array.isArray(value)||value.length>MEAL_DB.maxMeetingFiles)throw Error('회의록 파일은 최대 3개입니다.');
  let total=0;
  return value.map((file,i)=>{
    if(!file||typeof file!=='object')throw Error('회의록 첨부파일 형식을 확인하세요.');
    const name=String(file.name||'').trim().replace(/[\\/\x00-\x1f]/g,'_').slice(0,120);
    const ext=name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    const mimeMap={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      hwpx:'application/zip',hwp:'application/octet-stream',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};
    if(!name||!ext||!mimeMap[ext])throw Error('회의록 파일은 PDF·HWP/HWPX·DOCX·PNG·JPG만 가능합니다.');
    const base64=String(file.base64||'');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)||base64.length>Math.ceil(MEAL_DB.maxMeetingFileBytes/3)*4+5)
      throw Error('회의록 첨부파일 용량·형식을 확인하세요.');
    const bytes=Utilities.base64Decode(base64);
    if(!bytes.length||bytes.length>MEAL_DB.maxMeetingFileBytes)throw Error('회의록 파일은 개당 5MB 이하입니다.');
    total+=bytes.length;
    if(total>MEAL_DB.maxMeetingTotalBytes)throw Error('회의록 전체 첨부 용량은 10MB 이하입니다.');
    const pre=Array.from(bytes.slice(0,8),v=>v&255),starts=seq=>seq.every((v,j)=>pre[j]===v);
    const accepted=ext==='pdf'?starts([37,80,68,70,45]):
      ['docx','hwpx'].includes(ext)?starts([80,75,3,4]):
      ext==='hwp'?starts([208,207,17,224,161,177,26,225]):
      ext==='png'?starts([137,80,78,71,13,10,26,10]):
      starts([255,216,255]);
    if(!accepted)throw Error((i+1)+'번째 회의록 파일의 실제 형식을 확인하세요.');
    return {name,base64,mime:mimeMap[ext]};
  });
}
function mealStoreMinutes_(receipt,category,professor,files){
  const folder=mealProfessorFolder_(category,professor);
  const urls=[];
  files.forEach((file,i)=>{
    const filename=receipt+'_'+String(i+1).padStart(2,'0')+'_'+file.name;
    const found=folder.getFilesByName(filename);
    const stored=found.hasNext()?found.next():folder.createFile(
      Utilities.newBlob(Utilities.base64Decode(file.base64),file.mime,filename)
    );
    urls.push(stored.getUrl());
  });
  return {folderUrl:folder.getUrl(),fileUrls:urls.join('\n')};
}

function mealDate_(v){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('신청일을 확인하세요.');
  const date=new Date(v+'T00:00:00+09:00');
  if(isNaN(date.getTime())||Utilities.formatDate(date,'Asia/Seoul','yyyy-MM-dd')!==v)throw Error('올바른 신청일을 입력하세요.');
  return date;
}
function mealDateTime_(v){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw Error('근무일시를 확인하세요.');
  const date=new Date(v+':00+09:00');
  if(isNaN(date.getTime())||Utilities.formatDate(date,'Asia/Seoul',"yyyy-MM-dd'T'HH:mm")!==v)throw Error('올바른 근무일시를 입력하세요.');
  return date;
}
function mealCell_(v){return typeof v==='string'&&/^[=+@-]/.test(v)?"'"+v:v;}
function mealIso_(v){const d=v instanceof Date?v:new Date(v);return isNaN(d.getTime())?String(v):d.toISOString();}
function mealHash_(text){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text)
    .map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
