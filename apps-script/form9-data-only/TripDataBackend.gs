/**
 * 양식 9: 출장 데이터만 접수하는 경량화 버전 (검토용 추가 파일)
 * 기존 운영 Code.gs의 TRIP, tripText_, tripDate_, tripHash_,
 * tripCell_, findTripRow_, ensureTripRows_ 를 그대로 재사용합니다.
 * 기존 submitTrip() / createTripDocument_() 코드를 변경하지 않습니다.
 * 주의: 운영 웹앱의 doGet() 템플릿이 TripData로 전환되기 전에는 사용되지 않습니다.
 */
function submitTripData(raw) {
  const p = tripDataValidate_(raw);
  const hash = tripHash_(JSON.stringify(p));
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('접수가 몰리고 있습니다. 같은 화면에서 다시 제출해 주세요.');
  try {
    const book = SpreadsheetApp.openById(TRIP.spreadsheetId);
    const sheet = book.getSheetByName(TRIP.sheet);
    const people = book.getSheetByName(TRIP.peopleSheet);
    if (!sheet || !people) throw new Error('출장 접수 시트 연결을 확인하세요.');
    // 기존 25개 머리글을 유지해야 다른 운영 기능이 깨지지 않습니다.
    if (sheet.getRange(4, 1, 1, 25).getValues()[0].join('|') !== TRIP_HEADERS.join('|')) {
      throw new Error('출장접수 시트의 머리글 구성이 변경되었습니다.');
    }

    const old = findTripRow_(sheet, p.requestKey);
    let receipt;
    let alreadySubmitted = false;
    let receivedAt;
    if (old) {
      if (String(sheet.getRange(old, 25).getValue()) !== hash) {
        throw new Error('같은 요청키로 다른 내용이 접수되어 있습니다. 관리자에게 접수번호를 확인하세요.');
      }
      receipt = String(sheet.getRange(old, 1).getValue());
      receivedAt = sheet.getRange(old, 2).getValue();
      alreadySubmitted = true;
    } else {
      const now = new Date();
      receipt = 'TR-' + Utilities.formatDate(now, 'Asia/Seoul', 'yyyyMMdd') + '-' +
        p.requestKey.replace(/-/g, '').slice(0, 16).toUpperCase();
      receivedAt = now;
      const row = Math.max(5, sheet.getLastRow() + 1);
      ensureTripRows_(sheet, row);
      // Q열 PDF 및 R열 증빙 폴더: 신규 데이터 접수는 빈칸.
      // 기존 PDF 기록과 25열 DB 머리글은 모두 보존합니다.
      const values = [
        receipt, now, '양식9', p.category, p.course, tripDate_(p.start),
        tripDate_(p.end), p.address, p.organizer, p.visit, p.purpose, p.content,
        p.travelers.map(t => t.name).join(', '), p.faculty, p.email, p.phone,
        '', '', '접수', '', '', '', '', p.requestKey, hash
      ];
      sheet.getRange(row, 1, 1, 25).setValues([values.map(tripCell_)]);
      sheet.getRange(row, 2).setNumberFormat('yyyy-mm-dd hh:mm');
      sheet.getRange(row, 6, 1, 2).setNumberFormat('yyyy-mm-dd hh:mm');
    }
    // 일부 기록 뒤 일시적 오류가 발생해도 출장자내역은 재시도로 복구됩니다.
    tripDataEnsurePeople_(people, receipt, p.travelers);
    SpreadsheetApp.flush();
    return {receipt: receipt, receivedAt: receivedAt instanceof Date ? receivedAt.toISOString() : String(receivedAt), alreadySubmitted: alreadySubmitted};
  } finally {
    lock.releaseLock();
  }
}

function tripDataValidate_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('출장 데이터를 확인하세요.');
  if (raw.route !== '양식9') throw new Error('양식 구분을 확인하세요.');
  // 신규 데이터 전용 API는 서명/증빙을 입력받지 않습니다.
  if ((raw.signature && String(raw.signature).length) || (Array.isArray(raw.files) && raw.files.length)) {
    throw new Error('9번은 데이터만 접수합니다. 서명이나 첨부파일은 보내지 마세요.');
  }
  const p = {
    requestKey: tripText_(raw.requestKey, '요청키', 40, true),
    route: '양식9'
  };
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.requestKey)) {
    throw new Error('새로고침 후 다시 제출해 주세요.');
  }
  for (const [key, label, max, required] of [
    ['category','업무구분',120,true],['course','교과목·프로그램명',200,true],
    ['start','출장 시작',16,true],['end','출장 종료',16,true],
    ['address','출장지',300,true],['organizer','주관기관',150,false],
    ['visit','방문처',150,false],['purpose','출장 목적',200,true],
    ['content','출장 내용',3000,true],['faculty','출장신청자',60,true],
    ['email','이메일',180,false],['phone','전화번호',40,false]
  ]) {
    p[key] = tripText_(raw[key], label, max, required);
  }
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new Error('연락 이메일을 확인하세요.');
  if (tripDate_(p.end) < tripDate_(p.start)) throw new Error('출장 종료가 시작보다 빠릅니다.');
  if (!Array.isArray(raw.travelers) || raw.travelers.length < 1 || raw.travelers.length > 50) {
    throw new Error('출장자 내역은 1~50명입니다.');
  }
  p.travelers = raw.travelers.map((t, index) => {
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error('출장자 내역을 확인하세요.');
    const v = {};
    for (const [key, label, max] of [
      ['role','구분',20],['name','성명',60],['department','소속',120],
      ['rank','직급',60],['identifier','교번·학번',60]
    ]) {
      v[key] = tripText_(t[key], (index+1)+'번 출장자 '+label, max, ['role','name','department'].includes(key));
    }
    if (!['학생','교원','직원','TA학생','양성학생'].includes(v.role)) throw new Error('출장자 구분을 확인하세요.');
    return v;
  });
  return p;
}

function tripDataEnsurePeople_(people, receipt, travelers) {
  const existingRows = Math.max(0, people.getLastRow()-1);
  const found = existingRows
    ? people.getRange(2, 1, existingRows, 1).getValues().filter(r => r[0] === receipt).length
    : 0;
  if (found === travelers.length) return;
  if (found !== 0) throw new Error('기존 출장자 내역이 일부 등록되었습니다. 관리자에게 확인하세요.');
  const rows = travelers.map(t => [
    receipt, t.role, t.name, t.department, t.rank, t.identifier
  ].map(tripCell_));
  ensureTripRows_(people, people.getLastRow() + rows.length);
  people.getRange(people.getLastRow() + 1, 1, rows.length, 6).setValues(rows);
}
