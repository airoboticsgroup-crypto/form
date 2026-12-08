/**
 * 2026-12-08 사업단 통합업무 공통 예산 계산 핵심 (독립 모듈)
 * 운영 화면과 DB에는 자동 연결되지 않는다. 인증/권한은 반드시 서버에서 별도 검증.
 *
 * 계획액 != 승인액. 요청/검토중 지출은 잔액에서 예약 차감하고,
 * '산단집행확정'으로 지정된 건만 확정집행액에 합산한다.
 */
const BusinessBudgetCore = (() => {
  "use strict";
  const STATUS = Object.freeze({
    RESERVED: "RESERVED", CONFIRMED: "CONFIRMED",
    CANCELLED: "CANCELLED", REJECTED: "REJECTED"
  });
  const BUDGET = Object.freeze({
    TA_COURSE:"TA_COURSE",TA_PRACTICE:"TA_PRACTICE",
    EQUIPMENT:"EQUIPMENT",MATERIAL:"MATERIAL",TRAVEL:"TRAVEL",
    OFFICE:"OFFICE",PRINT:"PRINT",MEETING:"MEETING",
    SOFTWARE:"SOFTWARE",INTERNAL_EXPERT:"INTERNAL_EXPERT",
    INTERNAL_MANUSCRIPT:"INTERNAL_MANUSCRIPT",
    EXTERNAL_EXPERT:"EXTERNAL_EXPERT",
    RESEARCH_SUPPORT:"RESEARCH_SUPPORT",OTHER:"OTHER"
  });
  const known = new Set(Object.values(BUDGET));
  const compact = v => String(v == null ? "" : v)
    .normalize("NFKC").replace(/[\s()\[\]{}·_\/\-.]/g,"").toLowerCase();
  const integerMoney = (v, desc, allowZero=true) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 0 || (!allowZero && n === 0))
      throw Error(desc+"는 0원 이상 안전한 정수여야 합니다.");
    return n;
  };
  function canonicalCode(label) {
    const exact=String(label || "").trim().toUpperCase();
    if (known.has(exact)) return exact;
    const v=compact(label);
    if (!v) return null;
    if (/교육교과TA인건비|교과TA인건비/.test(v)) return BUDGET.TA_COURSE;
    if (/교육실습TA인건비|실습TA인건비/.test(v)) return BUDGET.TA_PRACTICE;
    if (v.startsWith("연구장비구입및임차")) return BUDGET.EQUIPMENT;
    if (v==="재료비") return BUDGET.MATERIAL;
    if (v==="출장비") return BUDGET.TRAVEL;
    if (v==="사무용품비") return BUDGET.OFFICE;
    if (v==="인쇄비") return BUDGET.PRINT;
    if (v==="회의비") return BUDGET.MEETING;
    if (v==="소프트웨어활용비" || v==="소프트웨어사용비") return BUDGET.SOFTWARE;
    if (v.startsWith("내부참여교원전문가활용비") || v==="내부전문가활용비") return BUDGET.INTERNAL_EXPERT;
    if (v==="내부원고비") return BUDGET.INTERNAL_MANUSCRIPT;
    if (v.startsWith("외부전문가활용비") || v==="외부전문가활용비") return BUDGET.EXTERNAL_EXPERT;
    if (v.startsWith("연구인력지원비")) return BUDGET.RESEARCH_SUPPORT;
    if (v.startsWith("기타")) return BUDGET.OTHER;
    // 예: '전문가활용비' 단독/ '원고비' 단독은 내부/외부가 모호하므로 자동 매핑하지 않음.
    return null;
  }
  function normalizeState(raw) {
    const v=String(raw||"").trim().toUpperCase();
    if (["취소","취소완료","CANCELLED","CANCELED"].includes(v)) return STATUS.CANCELLED;
    if (["반려","최종반려","REJECTED"].includes(v)) return STATUS.REJECTED;
    if (["산단집행확정","산단집행완료","CONFIRMED"].includes(v)) return STATUS.CONFIRMED;
    if (["접수","신청","신청접수","서류접수","제출완료","보완요청","검토중","처리완료","승인완료","RESERVED","PENDING","APPROVED","REVIEWED"].includes(v))
      return STATUS.RESERVED;
    throw Error("집행상태 매핑 누락: "+raw);
  }
  function snapshot(receipt,approvedBudgets,expenses) {
    if (!/^(?:CP|EP|TEST-CP)-[A-Za-z0-9-]+$/.test(String(receipt||""))) throw Error("신청번호 오류");
    if (!Array.isArray(approvedBudgets)||!Array.isArray(expenses)) throw Error("예산/집행 목록 오류");
    const map=new Map();
    for (const b of approvedBudgets) {
      const key=canonicalCode(b.code || b.label || b.category);
      if (!key) throw Error("매핑되지 않은 예산항목: "+String(b.label||b.code||b.category||""));
      if (map.has(key)) throw Error("중복된 승인 비목: "+key);
      const children=Array.isArray(b.subItems) ? b.subItems : [];
      const subtotal=children.reduce((sum,ch)=>sum+integerMoney(ch.amount,"연구인력지원비 세부금액"),0);
      const amount=b.amount==null ? subtotal : integerMoney(b.amount,"승인예산");
      if (children.length && amount!==subtotal) throw Error("세부예산 합계와 비목 승인액 불일치: "+key);
      map.set(key,{code:key,approved:amount,reserved:0,confirmed:0,remaining:amount});
    }
    const ids=new Set();
    for (const e of expenses) {
      if (String(e.receipt)!==String(receipt)) continue;
      if (!e.id||ids.has(String(e.id))) throw Error("집행번호 누락 또는 중복");
      ids.add(String(e.id));
      const key=canonicalCode(e.code || e.category || e.label);
      if (!key || !map.has(key)) throw Error("승인되지 않은 비목에 집행이 존재합니다.");
      const state=normalizeState(e.state),amount=integerMoney(e.amount,"집행금액",false);
      if (state===STATUS.CANCELLED || state===STATUS.REJECTED) continue;
      const item=map.get(key);
      if (state===STATUS.CONFIRMED) item.confirmed+=amount;
      else item.reserved+=amount;
    }
    let approved=0,reserved=0,confirmed=0;
    const rows=[...map.values()].map(item=>{
      item.remaining=item.approved-item.reserved-item.confirmed;
      approved+=item.approved;reserved+=item.reserved;confirmed+=item.confirmed;
      return {...item,overBudget:item.remaining<0};
    });
    return {receipt,approved,reserved,confirmed,remaining:approved-reserved-confirmed,
      overBudget:rows.some(x=>x.overBudget),budgets:rows};
  }
  function canReserve(context) {
    const {receipt,approvedCase,code,amount,current}=context||{};
    if (!approvedCase) return {ok:false,reason:"사업단 승인 전 신청서는 집행할 수 없습니다."};
    if (!current || String(current.receipt)!==String(receipt)) return {ok:false,reason:"다른 신청서의 예산입니다."};
    if (current.overBudget) return {ok:false,reason:"기존 집행액이 승인예산을 초과했습니다."};
    const k=canonicalCode(code),b=current.budgets.find(x=>x.code===k);
    if (!b) return {ok:false,reason:"해당 신청서에 승인된 예산항목이 없습니다."};
    const n=Number(amount);
    if (!Number.isSafeInteger(n)||n<=0) return {ok:false,reason:"집행금액을 확인하세요."};
    if (n>b.remaining) return {ok:false,reason:"해당 비목의 집행가능 잔액을 초과합니다."};
    return {ok:true,code:k,remainingAfter:b.remaining-n};
  }
  function documentKey(doc) {
    const d=doc||{};
    if (!/^(?:CP|EP|TEST-CP)-[A-Za-z0-9-]+$/.test(String(d.receipt||""))) throw Error("신청번호 오류");
    if (!/^E-[a-f0-9]{32}$/i.test(String(d.expenseId||""))) throw Error("집행번호 오류");
    if (!/^[\p{L}\p{N} _()·./-]{1,80}$/u.test(String(d.docType||""))) throw Error("증빙종류 오류");
    return [d.receipt,d.expenseId,d.docType].join("|");
  }
  return Object.freeze({STATUS,BUDGET,canonicalCode,normalizeState,snapshot,canReserve,documentKey});
})();
if (typeof module !== "undefined" && module.exports) module.exports = BusinessBudgetCore;
