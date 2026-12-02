/**
 * 주당의비결 송년회 지원 이벤트 - 신청 접수 서버 (Google Apps Script)
 *
 * 하는 일
 *  1) 웹페이지 신청 내용을 이 스프레드시트의 '신청' 시트에 저장
 *  2) 같은 이메일 중복 신청 차단, 전체 물량·1회 최대 수량·마감 시각 검사
 *  3) 신청자에게 접수 확인 메일 회신
 *  4) 웹페이지에 보여줄 현황(남은 물량, 계열사별 신청)과 댓글(이름은 성만 표시) 제공
 *
 * 주소·연락처 같은 개인정보는 이 시트에만 저장되고, 웹페이지(GitHub)에는 올라가지 않습니다.
 * 설치 방법은 저장소의 README.md 를 따라 주세요.
 */

// ===== 설정 (여기만 고치세요) =====
var CONFIG = {
  TOTAL_BOXES: 100,                              // [가안] 전체 물량(박스)
  MAX_PER_APPLY: 5,                              // [가안] 1회 신청 최대 박스 수
  CLOSE_AT: '2026-12-14T23:59:00+09:00',         // [가안] 신청 마감 시각
  SHEET_NAME: '신청',
  MAIL_SENDER_NAME: '메디카코리아 주당의비결 이벤트',
  EVENT_TITLE: '대표님이 쏜다! 메디카코리아 주당의비결 송년회 지원 이벤트',
  CONTACT_TEXT: '문의: 이벤트 담당자 (연락처 확정 후 입력)',
  DELIVERY_TEXT: '송년회 일정에 맞춰 순차 발송됩니다. 희망 배송일은 물류 상황에 따라 조정될 수 있어요.',
  BOX_SIZE: 10
};

var HEADERS = [
  '신청번호', '접수시각', '계열사', '부서', '이름', '연락처', '이메일',
  '수령담당자', '수령연락처', '우편번호', '주소', '상세주소',
  '송년회일자', '참석인원', '배송희망일', '수량(박스)', '댓글',
  '댓글노출(Y/N)', '상태(접수/발송완료/취소)', '메모'
];
var COL = {}; HEADERS.forEach(function (h, i) { COL[h] = i; });

/** 처음 한 번만 실행: 시트와 머리글 만들기 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#f0b25a');
  sh.setFrozenRows(1);
  sh.getRange('F:F').setNumberFormat('@'); sh.getRange('I:I').setNumberFormat('@'); sh.getRange('J:J').setNumberFormat('@');
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(['Y', 'N'], true).build();
  sh.getRange(2, COL['댓글노출(Y/N)'] + 1, 1000, 1).setDataValidation(rule);
  var rule2 = SpreadsheetApp.newDataValidation().requireValueInList(['접수', '발송완료', '취소'], true).build();
  sh.getRange(2, COL['상태(접수/발송완료/취소)'] + 1, 1000, 1).setDataValidation(rule2);
  ss.setSpreadsheetTimeZone('Asia/Seoul');
  Logger.log('설정 완료: ' + sh.getName());
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function sheet_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAME);
  if (!sh) throw new Error('먼저 setup 함수를 실행해 주세요.');
  return sh;
}
function maskName_(n) {
  n = String(n || '').trim();
  if (!n) return '';
  var len = Math.min(n.length, 4);
  var out = n.charAt(0); for (var i = 1; i < len; i++) out += '○';
  return out;
}
function isOpen_() { return new Date() <= new Date(CONFIG.CLOSE_AT); }

function stats_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('stats');
  if (hit) return JSON.parse(hit);

  var sh = sheet_(), last = sh.getLastRow();
  var rows = last > 1 ? sh.getRange(2, 1, last - 1, HEADERS.length).getValues() : [];
  var used = 0, by = {}, comments = [];
  rows.forEach(function (r) {
    var status = String(r[COL['상태(접수/발송완료/취소)']] || '접수');
    if (status === '취소' || !r[COL['신청번호']]) return;
    var qty = Number(r[COL['수량(박스)']]) || 0, aff = String(r[COL['계열사']]);
    used += qty;
    if (!by[aff]) by[aff] = { count: 0, boxes: 0 };
    by[aff].count += 1; by[aff].boxes += qty;
    var show = String(r[COL['댓글노출(Y/N)']] || 'Y').toUpperCase() !== 'N';
    var text = String(r[COL['댓글']] || '').trim();
    if (show && text) {
      comments.push({
        id: r[COL['신청번호']], aff: aff, name: maskName_(r[COL['이름']]), text: text,
        ts: new Date(r[COL['접수시각']]).getTime()
      });
    }
  });
  comments.sort(function (a, b) { return b.ts - a.ts; });
  var out = {
    ok: true, total: CONFIG.TOTAL_BOXES, used: used,
    remaining: Math.max(0, CONFIG.TOTAL_BOXES - used), open: isOpen_(),
    byAffiliate: by, comments: comments.slice(0, 200)
  };
  cache.put('stats', JSON.stringify(out), 15);
  return out;
}

function doGet(e) {
  try {
    return json_(stats_());
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ ok: false, code: 'BUSY', error: '접속자가 많아요. 잠시 후 다시 시도해 주세요.' });
  }
  try {
    var p = JSON.parse(e.postData.contents);

    if (p.website) return json_({ ok: true, id: 'JD-0000', mailSent: false }); // 봇 차단(허니팟)
    if (!isOpen_()) return json_({ ok: false, code: 'CLOSED', error: '신청이 마감되었습니다.' });

    var v = validate_(p);
    if (v) return json_({ ok: false, code: 'INVALID', error: v });

    var sh = sheet_(), last = sh.getLastRow();
    var rows = last > 1 ? sh.getRange(2, 1, last - 1, HEADERS.length).getValues() : [];
    var email = String(p.email).trim().toLowerCase(), used = 0, maxSeq = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (String(r[COL['상태(접수/발송완료/취소)']]) === '취소') continue;
      var m = String(r[COL['신청번호']]).match(/(\d+)$/); if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
      used += Number(r[COL['수량(박스)']]) || 0;
      if (String(r[COL['이메일']]).trim().toLowerCase() === email) {
        return json_({ ok: false, code: 'DUP', error: '이미 신청하신 이메일입니다. (신청번호 ' + r[COL['신청번호']] + ') 수정·추가는 문의처로 연락해 주세요.' });
      }
    }
    var remain = CONFIG.TOTAL_BOXES - used;
    if (remain <= 0) return json_({ ok: false, code: 'SOLD_OUT', error: '준비한 물량이 모두 소진되었습니다.' });
    if (p.qty > remain) return json_({ ok: false, code: 'LIMIT', error: '남은 물량(' + remain + '박스)보다 많이 신청할 수 없어요. 수량을 줄여 다시 신청해 주세요.' });

    var seq = maxSeq + 1;
    var id = 'JD-' + ('0000' + seq).slice(-4);
    var aff = p.aff === '기타' ? String(p.affOther).trim() : p.aff;
    var row = new Array(HEADERS.length).fill('');
    row[COL['신청번호']] = id;
    row[COL['접수시각']] = new Date();
    row[COL['계열사']] = aff;
    row[COL['부서']] = clean_(p.dept, 30);
    row[COL['이름']] = clean_(p.name, 20);
    row[COL['연락처']] = clean_(p.phone, 13);
    row[COL['이메일']] = clean_(p.email, 80);
    row[COL['수령담당자']] = clean_(p.rcvName, 20);
    row[COL['수령연락처']] = clean_(p.rcvPhone, 13);
    row[COL['우편번호']] = clean_(p.zip, 6);
    row[COL['주소']] = clean_(p.addr, 120);
    row[COL['상세주소']] = clean_(p.addr2, 80);
    row[COL['송년회일자']] = clean_(p.partyDate, 10);
    row[COL['참석인원']] = Number(p.headcount);
    row[COL['배송희망일']] = clean_(p.deliverDate, 10);
    row[COL['수량(박스)']] = Number(p.qty);
    row[COL['댓글']] = clean_(p.comment, 60);
    row[COL['댓글노출(Y/N)']] = 'Y';
    row[COL['상태(접수/발송완료/취소)']] = '접수';
    var nr = sh.getLastRow() + 1;
    ['연락처', '수령연락처', '우편번호'].forEach(function (k) { sh.getRange(nr, COL[k] + 1).setNumberFormat('@'); });
    sh.getRange(nr, 1, 1, HEADERS.length).setValues([row]);
    CacheService.getScriptCache().remove('stats');

    var mailSent = sendMail_(p, id, aff);
    return json_({ ok: true, id: id, mailSent: mailSent });
  } catch (err) {
    return json_({ ok: false, code: 'ERROR', error: '접수 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.' });
  } finally {
    lock.releaseLock();
  }
}

function clean_(s, max) {
  // 수식 주입 방지 + 길이 제한
  s = String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = ' ' + s;
  return s;
}

function validate_(p) {
  var need = ['aff', 'dept', 'name', 'phone', 'email', 'partyDate', 'headcount', 'rcvName', 'rcvPhone', 'zip', 'addr', 'addr2', 'deliverDate', 'qty', 'comment'];
  for (var i = 0; i < need.length; i++) if (p[need[i]] === undefined || String(p[need[i]]).trim() === '') return '필수 항목이 비어 있어요.';
  if (p.aff === '기타' && !String(p.affOther || '').trim()) return '계열사명을 입력해 주세요.';
  if (!p.consent) return '개인정보 수집·이용에 동의해 주세요.';
  var phoneRe = /^01[016789]-\d{3,4}-\d{4}$/;
  if (!phoneRe.test(p.phone) || !phoneRe.test(p.rcvPhone)) return '연락처 형식을 확인해 주세요.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return '이메일 형식을 확인해 주세요.';
  var q = Number(p.qty);
  if (!(q >= 1 && q <= CONFIG.MAX_PER_APPLY) || q !== Math.floor(q)) return '수량은 1~' + CONFIG.MAX_PER_APPLY + '박스 사이로 입력해 주세요.';
  var h = Number(p.headcount);
  if (!(h >= 1 && h <= 999)) return '참석 인원을 확인해 주세요.';
  if (String(p.comment).length > 60) return '댓글은 60자 이내로 입력해 주세요.';
  if (String(p.deliverDate) > String(p.partyDate)) return '배송 희망일은 송년회 일자 이전이어야 해요.';
  return '';
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function sendMail_(p, id, aff) {
  try {
    var rows = [
      ['신청번호', id], ['계열사', aff], ['신청자', p.dept + ' ' + p.name], ['연락처', p.phone],
      ['수량', p.qty + '박스 (' + (p.qty * CONFIG.BOX_SIZE) + '병)'],
      ['송년회', p.partyDate + ' / ' + p.headcount + '명'], ['배송 희망일', p.deliverDate],
      ['수령 담당자', p.rcvName + ' ' + p.rcvPhone],
      ['받는 곳', '(' + p.zip + ') ' + p.addr + ' ' + p.addr2], ['한 줄 댓글', p.comment]
    ];
    var tr = rows.map(function (r) {
      return '<tr><th style="text-align:left;padding:6px 12px;background:#f7dfae;border:1px solid #3a2410;white-space:nowrap">' + esc_(r[0]) +
        '</th><td style="padding:6px 12px;border:1px solid #3a2410">' + esc_(r[1]) + '</td></tr>';
    }).join('');
    var html = '<div style="font-family:Malgun Gothic,sans-serif;color:#3a2410;max-width:560px">' +
      '<h2 style="margin:0 0 8px">신청이 접수되었습니다</h2>' +
      '<p>' + esc_(p.name) + '님, 대표님이 쏘는 <b>주당의비결</b> 송년회 지원 신청이 접수되었어요.</p>' +
      '<table style="border-collapse:collapse;width:100%;font-size:14px">' + tr + '</table>' +
      '<p style="font-size:13px">' + esc_(CONFIG.DELIVERY_TEXT) + '<br>' + esc_(CONFIG.CONTACT_TEXT) + '</p>' +
      '<p style="font-size:12px;color:#8a7a68">과음은 건강을 해칩니다. 건전한 음주 문화를 응원합니다.</p></div>';
    MailApp.sendEmail({
      to: String(p.email).trim(), subject: '[접수 확인] ' + CONFIG.EVENT_TITLE + ' (' + id + ')',
      htmlBody: html, name: CONFIG.MAIL_SENDER_NAME
    });
    return true;
  } catch (err) {
    return false;
  }
}
