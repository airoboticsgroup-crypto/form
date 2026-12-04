/** 양식 9. 출장신청 접수. nKURIS 등록은 담당자가 직접 수행합니다. */
const TRIP = Object.freeze({
  spreadsheetId: '1QEFKLZYrYCU_t7qJZgbGJwl4T-HvG307vaSUpmfC3eI', sheet: '출장접수', peopleSheet: '출장자내역',
  maxFiles: 5, maxFileBytes: 8 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024
});
const TRIP_HEADERS = ['접수번호','접수일시','접수방식','업무구분','교과목·프로그램명','출장시작','출장종료','출장지 주소','주관기관','방문처','출장목적','출장내용','출장자','출장신청자','연락 이메일','연락 전화','신청서 PDF','증빙 폴더','처리상태','검토·보완 메모','nKURIS 등록번호','nKURIS 등록일','담당자','요청키','내용해시'];

/** 관리자 편집기에서 한 번 실행. 공개 웹앱 방문자는 실행할 수 없습니다. */
function setupTripIntake() {
  const active=Session.getActiveUser().getEmail(),owner=Session.getEffectiveUser().getEmail();
  if(!active||active!==owner)throw new Error('소유 계정의 Apps Script 편집기에서 실행하세요.');
  setupTripIntake_();
}
/** 실제 설정 작업은 비공개 함수로 분리합니다. */
function setupTripIntake_() {
  const book = SpreadsheetApp.openById(TRIP.spreadsheetId);
  const sheet = book.getSheetByName(TRIP.sheet);
  if (!sheet || sheet.getRange(4,1,1,25).getValues()[0].join('|') !== TRIP_HEADERS.join('|')) throw new Error('출장접수 시트와 머리글을 확인하세요.');
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TRIP_FOLDER_ID')) {
    const folder = DriveApp.createFolder('양식9_출장신청_접수자료');
    props.setProperty('TRIP_FOLDER_ID', folder.getId());
  }
  sheet.setFrozenRows(4);sheet.setFrozenColumns(1);sheet.hideColumns(24,2);
  sheet.getRange(5,19,sheet.getMaxRows()-4,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['접수','검토 중','보완 요청','등록 대기','nKURIS 등록 완료'],true).setAllowInvalid(false).build());
  if (!sheet.getFilter()) sheet.getRange(4,1,sheet.getMaxRows()-3,23).createFilter();
  Logger.log('준비 완료: '+book.getUrl());
}

function doGet() {
  const t=HtmlService.createTemplateFromFile('Application');
  t.tripReady=!!PropertiesService.getScriptProperties().getProperty('TRIP_FOLDER_ID');
  return t.evaluate().setTitle('양식 9 출장신청서').addMetaTag('viewport','width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function submitTrip(payload) {
  const p=validateTrip_(payload);
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('접수가 몰리고 있습니다. 잠시 후 같은 화면에서 다시 제출하세요.');
  try {
    const folderId=PropertiesService.getScriptProperties().getProperty('TRIP_FOLDER_ID');
    if (!folderId) throw new Error('관리자가 접수 설정을 완료해야 합니다.');
    const book=SpreadsheetApp.openById(TRIP.spreadsheetId),sheet=book.getSheetByName(TRIP.sheet),people=book.getSheetByName(TRIP.peopleSheet);
    if(!sheet||!people)throw new Error('관리자 접수 시트를 확인하세요.');
    const hash=tripHash_(JSON.stringify(p)),root=DriveApp.getFolderById(folderId);
    const journalName=p.requestKey+'.json',found=root.getFilesByName(journalName);
    let journal,record;
    if(found.hasNext()) {journal=found.next();record=JSON.parse(journal.getBlob().getDataAsString());if(record.hash!==hash)throw new Error('이전 제출 내용과 다릅니다. 기존 접수 여부를 관리자에게 확인한 뒤 새로 작성하세요.');}
    else {
      record={hash:hash,receipt:'TR-'+Utilities.formatDate(new Date(),'Asia/Seoul','yyyyMMdd')+'-'+p.requestKey.replace(/-/g,'').slice(0,16).toUpperCase(),createdAt:new Date().toISOString(),files:[]};
      journal=root.createFile(journalName,JSON.stringify(record),MimeType.PLAIN_TEXT);
    }
    const checkpoint=()=>journal.setContent(JSON.stringify(record));
    const old=findTripRow_(sheet,p.requestKey);
    if(old){if(String(sheet.getRange(old,25).getValue())!==hash)throw new Error('기존 접수와 내용이 다릅니다.');tripSaveExtra_(book,record.receipt,p);return {receipt:record.receipt,receivedAt:record.createdAt,alreadySubmitted:true};}
    if(!record.folderId){record.folderId=root.createFolder(record.receipt).getId();checkpoint();}
    const folder=DriveApp.getFolderById(record.folderId);
    for(let i=0;i<p.files.length;i++) {
      if(record.files[i])continue;
      const f=p.files[i],name=String(i+1).padStart(2,'0')+'_'+f.name,prior=folder.getFilesByName(name);
      const saved=prior.hasNext()?prior.next():folder.createFile(Utilities.newBlob(Utilities.base64Decode(f.base64),f.mime,name));
      record.files[i]={id:saved.getId(),name:f.name};checkpoint();
    }
    if(!record.pdfId){
      if(!record.docId){record.docId=createTripDocument_(p,record.receipt,folder);checkpoint();}
      const existing=folder.getFilesByName(record.receipt+'_출장신청서.pdf');
      const pdf=existing.hasNext()?existing.next():folder.createFile(DriveApp.getFileById(record.docId).getAs(MimeType.PDF).setName(record.receipt+'_출장신청서.pdf'));
      record.pdfId=pdf.getId();checkpoint();
    }
    const count=people.getLastRow()>1?people.getRange(2,1,people.getLastRow()-1,1).getValues().filter(r=>r[0]===record.receipt).length:0;
    if(!count){
      const rows=p.travelers.map(t=>[record.receipt,t.role,t.name,t.department,t.rank,t.identifier].map(tripCell_));
      ensureTripRows_(people,people.getLastRow()+rows.length);
      people.getRange(people.getLastRow()+1,1,rows.length,6).setValues(rows);
    }else if(count!==p.travelers.length)throw new Error('출장자 내역을 관리자에게 확인해 주세요. 같은 신청을 새로 작성하지 마세요.');
    const row=Math.max(5,sheet.getLastRow()+1);ensureTripRows_(sheet,row);
    const values=[record.receipt,new Date(record.createdAt),p.route,p.category,p.course,tripDate_(p.start),tripDate_(p.end),p.address,p.organizer,p.visit,p.purpose,p.content,p.travelers.map(t=>t.name).join(', '),p.faculty,p.email,p.phone,'https://drive.google.com/file/d/'+record.pdfId+'/view',folder.getUrl(),'접수','','','','',p.requestKey,hash];
    sheet.getRange(row,1,1,25).setValues([values.map(tripCell_)]);
    sheet.getRange(row,2).setNumberFormat('yyyy-mm-dd hh:mm');sheet.getRange(row,6,1,2).setNumberFormat('yyyy-mm-dd hh:mm');
    tripSaveExtra_(book,record.receipt,p);
    SpreadsheetApp.flush();
    return {receipt:record.receipt,receivedAt:record.createdAt,alreadySubmitted:false};
  } finally {lock.releaseLock();}
}

function validateTrip_(raw) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('신청 내용을 확인하세요.');
  const p={requestKey:tripText_(raw.requestKey,'요청키',40,true),route:tripText_(raw.route,'접수방식',20,true)};
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.requestKey))throw new Error('요청키를 확인하세요. 새로고침 후 다시 작성하세요.');
  if(p.route!=='양식9')throw new Error('양식 9 접수방식을 확인하세요.');
  for(const [k,label,max,required] of [['category','업무구분',120,true],['course','교과목·프로그램명',200,p.route==='양식9'],['start','출장시작',16,true],['end','출장종료',16,true],['address','출장지 주소',300,true],['organizer','주관기관',150,false],['visit','방문처',150,false],['purpose','출장목적',200,true],['content','출장내용',3000,p.route==='양식9'],['faculty','출장신청자 성명',60,p.route==='양식9'],['email','이메일',180,false],['phone','전화번호',40,false]])p[k]=tripText_(raw[k],label,max,required);
  if(p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email))throw new Error('연락 이메일 주소를 확인하세요.');
  const start=tripDate_(p.start),end=tripDate_(p.end);if(end<start)throw new Error('출장 종료가 시작보다 빠릅니다.');
  if(!Array.isArray(raw.travelers)||raw.travelers.length<1||raw.travelers.length>50)throw new Error('출장자는 1명 이상 50명 이하로 입력하세요.');
  p.travelers=raw.travelers.map((t,i)=>{
    if(!t||typeof t!=='object')throw new Error('출장자 정보를 확인하세요.');
    const v={};for(const[k,label,max]of [['role','구분',20],['name','성명',60],['department','소속',120],['rank','직급',60],['identifier','교번·학번',60]])v[k]=tripText_(t[k],`${i+1}번 출장자 ${label}`,max,['role','name','department'].includes(k));
    const roles=['교원','직원','TA학생','양성학생'];if(!roles.includes(v.role))throw new Error('출장자 구분과 접수방식을 확인하세요.');return v;
  });
  for(const [key,label,max,required] of [
    ['travelExpenseType','여비구분',80,true],['destinationGrade','출장지등급',80,true],
    ['fareType','운임구분',80,true],['departure','출발지',120,true],
    ['arrival','도착지',120,true],
    ['conferenceName','학술행사명',180,['학회논문발표','학회단순참석'].includes(p.purpose)]
  ]) p[key]=tripText_(raw[key],label,max,required);
  for(const [key,label,min,max] of [['tripDays','출장일수',1,365],
    ['meetingCount','회의비 집행 횟수',0,99],['providedMealsCount','학회 제공 식사 횟수',0,99]]) {
    const n=Number(raw[key]);if(!Number.isSafeInteger(n)||n<min||n>max||String(raw[key]??'').trim()==='')throw Error(label+'을 확인하세요.');
    p[key]=n;
  }
  p.signature='';
  if(p.route==='양식9'){
    const s=String(raw.signature||'');if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s)||s.length>800000)throw new Error('출장신청자가 신청서 화면에서 직접 서명해 주세요.');
    const bytes=Utilities.base64Decode(s.split(',')[1]);if(!tripMagic_(bytes,'image/png'))throw new Error('서명 이미지 형식이 올바르지 않습니다.');p.signature=s;
  }
  if(!Array.isArray(raw.files)||raw.files.length>TRIP.maxFiles)throw new Error('첨부파일은 최대 5개입니다.');
  let total=0;
  p.files=raw.files.map((f,i)=>{
    const name=tripText_(f.name,'첨부파일 이름',180,true).replace(/[\\/\x00-\x1f]/g,'_');const mime=String(f.mime||'');
    if(!['application/pdf','image/png','image/jpeg'].includes(mime))throw new Error('증빙은 PDF·PNG·JPG 파일로 첨부하세요.');
    if(typeof f.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64)||f.base64.length>Math.ceil(TRIP.maxFileBytes/3)*4)throw new Error('첨부파일 한 개는 8MB 이하여야 합니다.');
    const bytes=Utilities.base64Decode(f.base64);total+=bytes.length;
    if(!bytes.length||bytes.length>TRIP.maxFileBytes||total>TRIP.maxTotalBytes)throw new Error('첨부파일은 한 개 8MB, 합계 16MB 이하여야 합니다.');
    if(!tripMagic_(bytes,mime))throw new Error('첨부파일 형식이 실제 내용과 다릅니다.');
    return {name:name,mime:mime,base64:f.base64};
  });
  if(!p.files.length)throw new Error('출장 관련 증빙자료를 첨부하세요.');
  return p;
}

function tripText_(v,label,max,required){if(v===undefined||v===null)v='';if(typeof v!=='string')throw new Error(label+'을 확인하세요.');v=v.trim();if((required&&!v)||v.length>max)throw new Error(label+'을 확인하세요.');return v;}
function tripDate_(v){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw new Error('출장 일시를 확인하세요.');const d=new Date(v+':00+09:00');if(isNaN(d.getTime())||Utilities.formatDate(d,'Asia/Seoul',"yyyy-MM-dd'T'HH:mm")!==v)throw new Error('유효한 출장 일시를 입력하세요.');return d;}
function tripHash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');}
function tripCell_(v){return typeof v==='string'&&/^[=+@-]/.test(v)?"'"+v:v;}
function tripMagic_(bytes,mime){const b=Array.from(bytes,x=>x&255);return mime==='application/pdf'?b.slice(0,5).join(',')==='37,80,68,70,45':mime==='image/png'?b.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':b.slice(0,3).join(',')==='255,216,255';}
function findTripRow_(sheet,key){const n=sheet.getLastRow()-4;if(n<=0)return 0;const rows=sheet.getRange(5,24,n,1).getValues();const i=rows.findIndex(r=>r[0]===key);return i<0?0:i+5;}
function ensureTripRows_(s,end){if(end>s.getMaxRows())s.insertRowsAfter(s.getMaxRows(),end-s.getMaxRows()+100);}

function createTripDocument_(p,receipt,folder){
  const existing=folder.getFilesByName(receipt+'_출장신청서');
  // Retry rebuilds the same document; a partially written draft cannot become the final PDF.
  const doc=existing.hasNext()?DocumentApp.openById(existing.next().getId()):DocumentApp.create(receipt+'_출장신청서');
  DriveApp.getFileById(doc.getId()).moveTo(folder);
  const b=doc.getBody();b.clear();b.setPageWidth(595.28).setPageHeight(841.89).setMarginTop(24).setMarginBottom(24).setMarginLeft(27).setMarginRight(27);
  b.editAsText().setFontFamily('맑은 고딕').setFontSize(10);
  const title=b.appendParagraph('출장 신청서').setHeading(DocumentApp.ParagraphHeading.NORMAL).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  const pretty=v=>v.replace('T',', ');
  const rows=[['사업명','로봇특성화대학사업단','과제책임자','사업단장 최용훈 (인)'],['구분',p.category,'',''],['교과목명 또는\n비교과프로그램명',p.course,'',''],['출장기간',pretty(p.start)+' ~ '+pretty(p.end),'',''],['출장지 주소',p.address,'',''],['주관기관',p.organizer,'방문처',p.visit],['출장목적',p.purpose,'',''],['출장 내용',p.content,'',''],
 ['여비구분',p.travelExpenseType,'출장지등급',p.destinationGrade],
 ['운임구분',p.fareType,'출장일수',p.tripDays+'일'],
 ['출발지',p.departure,'도착지',p.arrival],
 ['학술행사명',p.conferenceName,'회의비 집행',p.meetingCount+'회'],
 ['학회 제공 식사',p.providedMealsCount+'회','','']];
  const t=b.appendTable(rows);t.setBorderColor('#A9BED0').setBorderWidth(0.6);
  for(let c=0;c<4;c++)t.setColumnWidth(c,c%2===0?90:172);
  for(let r=0;r<t.getNumRows();r++)for(let c=0;c<4;c++){const cell=t.getCell(r,c);cell.setPaddingTop(2).setPaddingBottom(2);if(c%2===0)cell.setBackgroundColor('#EDF4F8');cell.editAsText().setFontFamily('맑은 고딕').setFontSize(10);}
  for(const r of [1,2,3,4,6,7,12]){t.getCell(r,3).merge();t.getCell(r,2).merge();const cell=t.getCell(r,1);cell.setBackgroundColor('#FFFFFF');while(cell.getNumChildren()>1)cell.removeChild(cell.getChild(cell.getNumChildren()-1));}
  const peopleTitle=b.appendParagraph('출장자 내역').setHeading(DocumentApp.ParagraphHeading.NORMAL);
  const travelers=p.travelers.map(v=>[v.role,v.name,v.department,v.rank,v.identifier]);while(travelers.length<4)travelers.push(['','','','','']);
  const pt=b.appendTable([['구분','성명','소속(학과)','직급','교번 / 학번'],...travelers]);pt.setBorderColor('#A9BED0').setBorderWidth(0.6);
  for(let r=0;r<pt.getNumRows();r++)for(let c=0;c<5;c++){pt.getCell(r,c).editAsText().setFontFamily('맑은 고딕').setFontSize(10);if(r===0)pt.getCell(r,c).setBackgroundColor('#EDF4F8');}
  b.appendParagraph('※ 첨부: 출장 관련 증빙자료').setHeading(DocumentApp.ParagraphHeading.NORMAL);
  b.appendParagraph(Utilities.formatDate(new Date(),'Asia/Seoul','yyyy년 MM월 dd일')).setHeading(DocumentApp.ParagraphHeading.NORMAL).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  b.appendParagraph('위와 같이 신청하오니 승인하여 주시기 바랍니다.').setHeading(DocumentApp.ParagraphHeading.NORMAL).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  const sign=b.appendParagraph('출장신청자: '+p.faculty+'  ').setHeading(DocumentApp.ParagraphHeading.NORMAL);sign.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  sign.appendInlineImage(Utilities.newBlob(Utilities.base64Decode(p.signature.split(',')[1]),'image/png','서명.png')).setWidth(100).setHeight(36);sign.appendText(' (인)');
  b.appendParagraph('접수번호: '+receipt).editAsText().setFontSize(8).setForegroundColor('#667B8B');
  b.editAsText().setFontFamily('맑은 고딕').setFontSize(10).setBold(false).setForegroundColor('#215771');title.editAsText().setFontSize(22).setBold(true);peopleTitle.editAsText().setFontSize(11).setBold(true);doc.saveAndClose();return doc.getId();
}
/** 기존 출장접수의 25열은 그대로 두고 새 항목만 접수번호로 연결합니다. */
function tripSaveExtra_(book,receipt,p){
 const name='출장추가정보',headers=['접수번호','여비구분','출장지등급','운임구분','출발지','도착지','출장일수','학술행사명','회의비집행횟수','학회제공식사횟수'];
 let sheet=book.getSheetByName(name);
 if(!sheet){sheet=book.insertSheet(name);sheet.getRange(1,1,1,headers.length).setValues([headers]);sheet.setFrozenRows(1);}
 else if(sheet.getRange(1,1,1,headers.length).getValues()[0].join('|')!==headers.join('|'))throw Error('출장추가정보 머리글 확인 필요');
 const count=Math.max(0,sheet.getLastRow()-1);
 if(count && sheet.getRange(2,1,count,1).getValues().some(r=>r[0]===receipt))return;
 const vals=[receipt,p.travelExpenseType,p.destinationGrade,p.fareType,p.departure,p.arrival,p.tripDays,p.conferenceName,p.meetingCount,p.providedMealsCount].map(tripCell_);
 sheet.getRange(Math.max(2,sheet.getLastRow()+1),1,1,headers.length).setValues([vals]);
}
