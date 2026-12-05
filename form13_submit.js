/* 양식13 추가 연동: 기존 서식·임시저장·인쇄 코드는 변경하지 않습니다.
 * 양식13 신규 Apps Script 웹앱 /exec 배포 후 아래 값만 입력하면 접수 기능이 활성화됩니다.
 */
const F13_WEB_APP_URL = '';
(() => {
'use strict';
const $=id=>document.getElementById(id);
const get=id=>($(id)?.value||'').trim();
const ready=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(F13_WEB_APP_URL);
const submit=$('f13Submit'),load=$('f13Load'),label=$('f13ServerStatus');
let loadedReceipt='',busy=false,lookupScript=null,lookupTimer=0;
const say=(s,error=false)=>{label.textContent=s;label.style.color=error?'#ac3434':'#205842';};
submit.disabled=!ready;load.disabled=!ready;
if(!ready){say('양식 13 접수 서버 배포 후 자동 불러오기·저장 및 제출 버튼이 활성화됩니다. 현재는 임시저장과 PDF 미리보기만 가능합니다.');}
else say('양식 12 접수번호와 신청자 성명을 입력하고 「접수정보 불러오기」를 누르세요.');
function normalize(s){return String(s||'').replace(/\s+/g,'').toLowerCase();}
function cleanup(){
 if(lookupScript){lookupScript.remove();lookupScript=null;}
 if(lookupTimer){clearTimeout(lookupTimer);lookupTimer=0;}
}
window.F13_receive12=function(answer){
 cleanup();load.disabled=false;
 if(!answer||!answer.ok){loadedReceipt='';say(answer?.message||'양식 12 접수정보를 불러오지 못했습니다.',true);return;}
 const d=answer.data||{};
 if(d.receipt!==get('f13SourceReceipt')||normalize(d.applicant)!==normalize(get('f13SourceApplicant'))){
  loadedReceipt='';say('조회 요청과 응답이 일치하지 않습니다.',true);return;
 }
 for(const field of ['eventName','startAt','endAt','venue','applicant']){
  if($(field)){$(field).value=d[field]||'';$(field).dispatchEvent(new Event('change',{bubbles:true}));}
 }
 loadedReceipt=d.receipt;
 say('양식 12 접수자료를 확인했습니다. 행사 결과·참석인원·사진을 입력한 후 제출하세요.');
};
load.addEventListener('click',()=>{
 if(!ready)return;
 const receipt=get('f13SourceReceipt'),applicant=get('f13SourceApplicant')||get('applicant');
 if(!/^F12-[0-9a-f-]{15,50}$/i.test(receipt)){say('양식 12 접수번호를 정확히 입력하세요.',true);return;}
 if(!applicant){say('양식 12 신청자 성명을 입력하세요.',true);return;}
 $('f13SourceApplicant').value=applicant;
 cleanup();loadedReceipt='';load.disabled=true;say('양식 12 접수내역 확인 중입니다.');
 lookupScript=document.createElement('script');
 lookupScript.src=F13_WEB_APP_URL+'?action=lookup&receipt='+encodeURIComponent(receipt)+'&applicant='+encodeURIComponent(applicant);
 lookupScript.onerror=()=>{cleanup();load.disabled=false;say('접수정보 조회 연결에 실패했습니다. 웹 앱 배포 상태를 확인하세요.',true);};
 lookupTimer=setTimeout(()=>{cleanup();load.disabled=false;say('조회 응답을 받지 못했습니다. 배포 상태와 접수번호를 확인하세요.',true);},18000);
 document.head.append(lookupScript);
});
$('f13SourceReceipt')?.addEventListener('input',()=>{loadedReceipt='';});
$('f13SourceApplicant')?.addEventListener('input',()=>{loadedReceipt='';});
function imageUrl(file){
 return new Promise((resolve,reject)=>{
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
  img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('사진 파일을 읽을 수 없습니다.'));};
  img.src=url;
 });
}
async function photoData(file){
 if(!file)return '';
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>6*1024*1024)throw Error('행사 사진은 JPG·PNG·WebP, 6MB 이하만 가능합니다.');
 const img=await imageUrl(file),cv=document.createElement('canvas'),ctx=cv.getContext('2d');
 for(const limit of [1600,1300,1100,900]){
  const k=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
  cv.width=Math.max(1,Math.round(img.naturalWidth*k));
  cv.height=Math.max(1,Math.round(img.naturalHeight*k));
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);
  for(const quality of [.83,.73,.62,.5]){
   const url=cv.toDataURL('image/jpeg',quality);
   if(Math.round((url.length-url.indexOf(',')-1)*.75)<680000)return url;
  }
 }
 throw Error('사진을 접수 가능한 크기로 줄일 수 없습니다. 더 작은 사진을 사용하세요.');
}
async function pdfData(file){
 if(!file)return '';
 if(file.size<50||file.size>3*1000*1000||(!file.name.toLowerCase().endsWith('.pdf')&&file.type!=='application/pdf'))throw Error('증빙자료는 PDF 3MB 이하만 제출할 수 있습니다.');
 const b64=await new Promise((resolve,reject)=>{
  const fr=new FileReader();fr.onload=()=>resolve(String(fr.result));fr.onerror=()=>reject(Error('증빙파일을 읽을 수 없습니다.'));fr.readAsDataURL(file);
 });
 return 'data:application/pdf;base64,'+b64.slice(b64.indexOf(',')+1);
}
function valid(){
 const keys=['eventName','startAt','endAt','venue','attendeeCount','reportContent','requestDate','applicant'];
 if(keys.some(id=>!get(id)))throw Error('행사명·일시·장소·참석인원·행사내용·보고일·작성자를 모두 입력하세요.');
 if(get('endAt')<=get('startAt'))throw Error('종료일시를 시작 이후로 입력하세요.');
 if(!Number.isSafeInteger(Number(get('attendeeCount')))||Number(get('attendeeCount'))<0)throw Error('참석인원을 확인하세요.');
 if(!get('f13SourceReceipt')||loadedReceipt!==get('f13SourceReceipt'))throw Error('양식 12 접수번호를 먼저 조회하세요.');
 if(normalize(get('applicant'))!==normalize(get('f13SourceApplicant')))throw Error('양식 12 신청자 성명이 일치하지 않습니다.');
 if($('signature')?.closest('.sigbox')?.dataset.signed!=='true')throw Error('작성자 서명을 입력하세요.');
 if(!$('photo1')?.files?.[0]&&!$('photo2')?.files?.[0])throw Error('행사 사진을 1장 이상 첨부하세요.');
}
const receiptKey='airobotics.form13.submission.receipt.v1';
function receipt(){
 const key=get('f13SourceReceipt'),s=JSON.parse(localStorage.getItem(receiptKey)||'null');
 if(s?.source===key&&/^F13-[0-9a-f-]{15,50}$/i.test(s.receipt))return s.receipt;
 const next='F13-'+crypto.randomUUID();
 localStorage.setItem(receiptKey,JSON.stringify({source:key,receipt:next}));
 return next;
}
submit.addEventListener('click',async()=>{
 if(!ready||busy)return;
 try{valid();}catch(e){say(e.message,true);return;}
 const resultWindow=window.open('about:blank','f13_submit_result');
 if(!resultWindow){say('팝업이 차단되었습니다. 이 사이트의 새 창 열기를 허용한 뒤 다시 제출하세요.',true);return;}
 let posted=false;
 busy=true;submit.disabled=true;say('사진·증빙자료를 준비하고 있습니다.');
 try{
  const [photo1,photo2,evidence]=await Promise.all([
    photoData($('photo1')?.files?.[0]),photoData($('photo2')?.files?.[0]),pdfData($('f13Evidence')?.files?.[0])
  ]);
  const fields=['eventName','startAt','endAt','venue','attendeeCount','reportContent','requestDate','applicant'];
  const payload={formVersion:1,receipt:receipt(),f12Receipt:get('f13SourceReceipt'),...Object.fromEntries(fields.map(id=>[id,get(id)])),photo1,photo2,evidence,signature:$('signature').toDataURL('image/png')};
  const form=document.createElement('form');form.method='POST';form.action=F13_WEB_APP_URL;form.target='f13_submit_result';
  const hidden=document.createElement('input');hidden.type='hidden';hidden.name='payload';hidden.value=JSON.stringify(payload);form.append(hidden);
  document.body.append(form);
  try{form.submit();posted=true;say('새 탭에서 접수 완료와 접수번호를 확인하세요. 이 메시지만으로 제출이 완료된 것은 아닙니다.');}
  finally{form.remove();}
 }catch(e){say(e.message||'제출 준비 중 오류가 발생했습니다.',true);}
 finally{if(!posted&&resultWindow&&!resultWindow.closed)resultWindow.close();busy=false;submit.disabled=false;}
});
const qs=new URLSearchParams(location.search),prior=qs.get('f12');
if(prior&&/^F12-[0-9a-f-]{15,50}$/i.test(prior))$('f13SourceReceipt').value=prior;
const applicant=get('applicant');if(applicant&&!get('f13SourceApplicant'))$('f13SourceApplicant').value=applicant;
if(prior&&applicant&&ready)load.click();
})();