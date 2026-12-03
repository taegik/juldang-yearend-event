/**
 * 메디카코리아 주당의비결 Energy 송년회 선물 - 신청·인증샷 접수 서버 (Google Apps Script)
 *
 * 하는 일
 *  1) 신청(박스 수 선택) 내용을 이 스프레드시트의 '신청' 시트에 저장
 *  2) 같은 이메일 중복 신청 차단, 선착순 물량·마감 시각 검사
 *  3) 신청자에게 접수 확인 메일 회신
 *  4) 인증샷 응모: 사진은 내 구글 드라이브 폴더에, 응모 내역은 '인증샷' 시트에 저장
 *  5) 웹페이지에 보여줄 현황(남은 물량, 계열사별 신청 인원)과 댓글(이름은 성만 표시) 제공
 *
 * 연락처·이메일·사진 같은 개인정보는 이 시트와 드라이브에만 저장되고, 웹페이지(GitHub)에는 올라가지 않습니다.
 * 설치 방법은 저장소의 README.md 를 따라 주세요.
 */

// ===== 설정 (여기만 고치세요) =====
var CONFIG = {
  // 계열사별 배정 수량(박스). 전체 선착순 상한은 이 합계입니다. affs 에 여러 소속이 있으면 그 수량을 함께 씁니다.
  POOLS: [
    { name: '상상인', affs: ['상상인'], limit: 221 },
    { name: '상상인저축은행', affs: ['상상인저축은행'], limit: 127 },
    { name: '상상인플러스저축은행', affs: ['상상인플러스저축은행'], limit: 81 },
    { name: '상상인증권', affs: ['상상인증권'], limit: 300 },
    { name: '상상인선박기계', affs: ['상상인선박기계'], limit: 22 },
    { name: '상상인플러스·상상인그룹', affs: ['상상인플러스', '상상인그룹'], limit: 30 },
    { name: '시너지이노베이션', affs: ['시너지이노베이션'], limit: 78 },
    { name: '엠아이텍', affs: ['엠아이텍'], limit: 176 },
    { name: '바스노바', affs: ['바스노바'], limit: 70 },
    { name: '메디카코리아', affs: ['메디카코리아'], limit: 164 },
    { name: '뉴로바이오젠', affs: ['뉴로바이오젠'], limit: 5 }
  ],
  MAX_QTY: 30,                                   // 한 번에 신청 가능한 최대 박스 수(회식 대표 신청용)
  CLOSE_AT: '2026-12-10T23:59:00+09:00',         // 신청 마감 시각
  SHEET_NAME: '신청',
  PHOTO_SHEET_NAME: '인증샷',
  PHOTO_FOLDER_NAME: '주당의비결 송년회 인증샷',
  PHOTO_MAX_BYTES: 3 * 1024 * 1024,              // 사진 1장 최대 용량(웹페이지에서 자동으로 줄여서 보냄)
  MAIL_SENDER_NAME: '메디카코리아 주당의비결 이벤트',
  EVENT_TITLE: '메디카코리아가 쏜다! 주당의비결 Energy 송년회 선물',
  CONTACT_TEXT: '문의: PR팀 김태기 과장',
  DISTRIBUTE_TEXT: '12/16(수) ~ 12/18(금)',
  DELIVERY_TEXT: '각 계열사 경영지원팀 앞으로 일괄 발송되며, 12/16(수)~12/18(금)에 소속 회사 경영지원팀에서 배부합니다. (개별 배송은 없어요)',
  BOX_SIZE: 10,
  AFFILIATES: ['상상인', '상상인저축은행', '상상인플러스저축은행', '상상인증권', '상상인선박기계', '상상인플러스', '상상인그룹',
               '시너지이노베이션', '엠아이텍', '바스노바', '메디카코리아', '뉴로바이오젠']
};

function totalBoxes_() {
  return CONFIG.POOLS.reduce(function (s, p) { return s + p.limit; }, 0);
}
function poolIndex_(aff) {
  for (var i = 0; i < CONFIG.POOLS.length; i++) if (CONFIG.POOLS[i].affs.indexOf(aff) >= 0) return i;
  return -1;
}
function soldOutMsg_(pool) {
  return pool.name + '에 배정된 수량(' + pool.limit + '박스)이 모두 소진되었어요. 혹시 본인 외에 다른 분 몫까지 함께 신청한 분이 있는지 확인해 주세요. 1인 1박스가 최대이니 중복 신청에 유의해 주세요.';
}
function overMsg_(pool, left) {
  return pool.name + '의 남은 수량은 ' + left + '박스예요. 신청 수량을 줄여 주세요. 1인 1박스가 최대이니 중복 신청에 유의해 주세요.';
}

var HEADERS = [
  '신청번호', '접수시각', '계열사', '부서', '이름', '이메일', '연락처',
  '댓글', '댓글노출(Y/N)', '상태(접수/배부완료/취소)', '메모',
  '수량(박스)', '회식·행사', '담당자 아이디어'
];
var COL = {}; HEADERS.forEach(function (h, i) { COL[h] = i; });
var STATUS = '상태(접수/배부완료/취소)';

var PHOTO_HEADERS = [
  '응모번호', '접수시각', '계열사', '이름', '이메일', '사진링크', '한마디',
  '상태(응모/당첨/제외)', '메모'
];
var PCOL = {}; PHOTO_HEADERS.forEach(function (h, i) { PCOL[h] = i; });
var PSTATUS = '상태(응모/당첨/제외)';

/** 처음 한 번만 실행: 시트와 머리글 만들기 (이미 신청 데이터가 있으면 안전을 위해 중단합니다) */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  prepareSheet_(ss, CONFIG.SHEET_NAME, HEADERS, '#ffc233');
  prepareSheet_(ss, CONFIG.PHOTO_SHEET_NAME, PHOTO_HEADERS, '#ff8a7f');

  var sh = ss.getSheetByName(CONFIG.SHEET_NAME);
  sh.getRange('G:G').setNumberFormat('@');
  sh.getRange(2, COL['댓글노출(Y/N)'] + 1, 1000, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Y', 'N'], true).build());
  sh.getRange(2, COL[STATUS] + 1, 1000, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['접수', '배부완료', '취소'], true).build());

  var ps = ss.getSheetByName(CONFIG.PHOTO_SHEET_NAME);
  ps.getRange(2, PCOL[PSTATUS] + 1, 1000, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['응모', '당첨', '제외'], true).build());

  ss.setSpreadsheetTimeZone('Asia/Seoul');
  photoFolder_(); // 드라이브 폴더를 미리 만들고 권한을 확인합니다
  Logger.log('설정 완료');
}

function prepareSheet_(ss, name, headers, color) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var cols = Math.max(sh.getLastColumn(), 1);
  var cur = sh.getRange(1, 1, 1, cols).getValues()[0].filter(String).join('|');
  if (cur !== headers.join('|')) {
    if (sh.getLastRow() > 1) throw new Error("'" + name + "' 시트에 기존 데이터가 있어 머리글을 바꾸지 않았습니다. 백업 후 시트를 비우고 다시 실행해 주세요.");
    sh.clear();
  }
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground(color);
  sh.setFrozenRows(1);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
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
function rows_(sh, ncols) {
  var last = sh.getLastRow();
  return last > 1 ? sh.getRange(2, 1, last - 1, ncols).getValues() : [];
}

/** 한 행의 신청 수량 (수량 칸이 비어 있는 예전 행은 1박스로 계산) */
function qtyOf_(r) {
  var q = parseInt(r[COL['수량(박스)']], 10);
  return q > 0 ? q : 1;
}

function stats_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('stats');
  if (hit) return JSON.parse(hit);

  var used = 0, apps = 0, by = {}, comments = [], photos = 0;
  var poolUsed = CONFIG.POOLS.map(function () { return 0; });
  rows_(sheet_(CONFIG.SHEET_NAME), HEADERS.length).forEach(function (r) {
    var status = String(r[COL[STATUS]] || '접수');
    if (status === '취소' || !r[COL['신청번호']]) return;
    var aff = String(r[COL['계열사']]);
    var q = qtyOf_(r);
    used += q; apps += 1;
    var pi = poolIndex_(aff); if (pi >= 0) poolUsed[pi] += q;
    if (!by[aff]) by[aff] = { count: 0, boxes: 0 };
    by[aff].count += 1; by[aff].boxes += q;
    var show = String(r[COL['댓글노출(Y/N)']] || 'Y').toUpperCase() !== 'N';
    var text = String(r[COL['댓글']] || '').trim();
    if (show && text) {
      comments.push({
        id: r[COL['신청번호']], aff: aff, name: maskName_(r[COL['이름']]), text: text,
        ts: new Date(r[COL['접수시각']]).getTime()
      });
    }
  });
  var psh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.PHOTO_SHEET_NAME);
  if (psh) rows_(psh, PHOTO_HEADERS.length).forEach(function (r) {
    if (r[PCOL['응모번호']] && String(r[PCOL[PSTATUS]]) !== '제외') photos += 1;
  });
  comments.sort(function (a, b) { return b.ts - a.ts; });
  var out = {
    ok: true, total: totalBoxes_(), used: used, applications: apps, maxQty: CONFIG.MAX_QTY,
    remaining: CONFIG.POOLS.reduce(function (s, p, i) { return s + Math.max(0, p.limit - poolUsed[i]); }, 0), open: isOpen_(),
    pools: CONFIG.POOLS.map(function (p, i) {
      return { name: p.name, affs: p.affs, limit: p.limit, used: poolUsed[i], remaining: Math.max(0, p.limit - poolUsed[i]) };
    }),
    byAffiliate: by, comments: comments.slice(0, 200), photoCount: photos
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
    return p.type === 'photo' ? applyPhoto_(p) : apply_(p);
  } catch (err) {
    return json_({ ok: false, code: 'ERROR', error: '접수 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.' });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 신청(1인 신청 1회, 박스 수 선택) ---------- */
function apply_(p) {
  if (!isOpen_()) return json_({ ok: false, code: 'CLOSED', error: '신청이 마감되었습니다.' });
  var v = validateApply_(p);
  if (v) return json_({ ok: false, code: 'INVALID', error: v });

  var sh = sheet_(CONFIG.SHEET_NAME), rows = rows_(sh, HEADERS.length);
  var email = String(p.email).trim().toLowerCase(), maxSeq = 0;
  var pi = poolIndex_(p.aff), pool = CONFIG.POOLS[pi], poolUsed = 0;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var m = String(r[COL['신청번호']]).match(/(\d+)$/); if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    if (String(r[COL[STATUS]]) === '취소') continue;
    if (poolIndex_(String(r[COL['계열사']])) === pi) poolUsed += qtyOf_(r);
    if (String(r[COL['이메일']]).trim().toLowerCase() === email) {
      return json_({ ok: false, code: 'DUP', error: '이미 신청하신 이메일입니다. (신청번호 ' + r[COL['신청번호']] + ') 수정·취소는 문의처로 연락해 주세요.' });
    }
  }
  var qty = parseInt(p.qty, 10), left = pool.limit - poolUsed;
  if (left <= 0) return json_({ ok: false, code: 'SOLD_OUT', error: soldOutMsg_(pool) });
  if (qty > left) return json_({ ok: false, code: 'OVER', error: overMsg_(pool, left) });

  var id = 'JD-' + ('0000' + (maxSeq + 1)).slice(-4);
  var row = new Array(HEADERS.length).fill('');
  row[COL['신청번호']] = id;
  row[COL['접수시각']] = new Date();
  row[COL['계열사']] = p.aff;
  row[COL['부서']] = clean_(p.dept, 30);
  row[COL['이름']] = clean_(p.name, 20);
  row[COL['이메일']] = clean_(p.email, 80);
  row[COL['연락처']] = clean_(p.phone, 13);
  row[COL['댓글']] = clean_(p.comment, 60);
  row[COL['댓글노출(Y/N)']] = 'Y';
  row[COL[STATUS]] = '접수';
  row[COL['수량(박스)']] = qty;
  row[COL['회식·행사']] = clean_(p.memo, 40);
  row[COL['담당자 아이디어']] = clean_(p.idea, 200);
  var nr = sh.getLastRow() + 1;
  sh.getRange(nr, COL['연락처'] + 1).setNumberFormat('@');
  sh.getRange(nr, 1, 1, HEADERS.length).setValues([row]);
  CacheService.getScriptCache().remove('stats');

  return json_({ ok: true, id: id, mailSent: sendApplyMail_(p, id) });
}

/* 마감 검사는 isOpen_, 수량 검사는 apply_ 안에서 합니다 */
function validateApply_(p) {
  var need = ['aff', 'dept', 'name', 'email', 'comment'];
  for (var i = 0; i < need.length; i++) if (p[need[i]] === undefined || String(p[need[i]]).trim() === '') return '필수 항목이 비어 있어요.';
  if (CONFIG.AFFILIATES.indexOf(p.aff) < 0) return '계열사를 다시 선택해 주세요.';
  if (!p.consent) return '개인정보 수집·이용에 동의해 주세요.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return '이메일 형식을 확인해 주세요.';
  if (p.phone && !/^01[016789]-\d{3,4}-\d{4}$/.test(p.phone)) return '연락처 형식을 확인해 주세요.';
  if (String(p.comment).length > 60) return '댓글은 60자 이내로 입력해 주세요.';
  var q = Number(p.qty);
  if (!(q >= 1 && q <= CONFIG.MAX_QTY && Math.floor(q) === q)) return '신청 수량은 1~' + CONFIG.MAX_QTY + '박스 사이의 숫자로 입력해 주세요.';
  if (p.memo && String(p.memo).length > 40) return '회식·행사 메모는 40자 이내로 입력해 주세요.';
  if (p.idea && String(p.idea).length > 200) return '아이디어는 200자 이내로 입력해 주세요.';
  return '';
}

/* ---------- 인증샷 응모 ---------- */
function photoFolder_() {
  var it = DriveApp.getFoldersByName(CONFIG.PHOTO_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.PHOTO_FOLDER_NAME);
}

function applyPhoto_(p) {
  var need = ['aff', 'name', 'email', 'image'];
  for (var i = 0; i < need.length; i++) if (!p[need[i]] || String(p[need[i]]).trim() === '') return json_({ ok: false, code: 'INVALID', error: '필수 항목이 비어 있어요.' });
  if (CONFIG.AFFILIATES.indexOf(p.aff) < 0) return json_({ ok: false, code: 'INVALID', error: '계열사를 다시 선택해 주세요.' });
  if (!p.consent) return json_({ ok: false, code: 'INVALID', error: '개인정보 수집·이용 및 사진 활용에 동의해 주세요.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return json_({ ok: false, code: 'INVALID', error: '이메일 형식을 확인해 주세요.' });
  var mt = String(p.image).match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+\/=]+)$/);
  if (!mt) return json_({ ok: false, code: 'INVALID', error: '사진 형식을 확인해 주세요. (JPG 또는 PNG)' });
  var bytes = Utilities.base64Decode(mt[2]);
  if (bytes.length > CONFIG.PHOTO_MAX_BYTES) return json_({ ok: false, code: 'INVALID', error: '사진 용량이 너무 커요. 다른 사진으로 시도해 주세요.' });

  var sh = sheet_(CONFIG.PHOTO_SHEET_NAME), rows = rows_(sh, PHOTO_HEADERS.length);
  var email = String(p.email).trim().toLowerCase(), maxSeq = 0;
  for (var i2 = 0; i2 < rows.length; i2++) {
    var r = rows[i2];
    var m = String(r[PCOL['응모번호']]).match(/(\d+)$/); if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    if (String(r[PCOL[PSTATUS]]) === '제외') continue;
    if (String(r[PCOL['이메일']]).trim().toLowerCase() === email) {
      return json_({ ok: false, code: 'DUP', error: '이미 응모하신 이메일입니다. (응모번호 ' + r[PCOL['응모번호']] + ') 인증샷 이벤트는 1인 1회예요.' });
    }
  }
  var id = 'PH-' + ('0000' + (maxSeq + 1)).slice(-4);
  var ext = mt[1] === 'png' ? 'png' : 'jpg';
  var safe = (String(p.aff) + '_' + String(p.name)).replace(/[^0-9A-Za-z가-힣_\-]/g, '').slice(0, 40);
  var file = photoFolder_().createFile(Utilities.newBlob(bytes, 'image/' + mt[1], id + '_' + safe + '.' + ext));

  var row = new Array(PHOTO_HEADERS.length).fill('');
  row[PCOL['응모번호']] = id;
  row[PCOL['접수시각']] = new Date();
  row[PCOL['계열사']] = p.aff;
  row[PCOL['이름']] = clean_(p.name, 20);
  row[PCOL['이메일']] = clean_(p.email, 80);
  row[PCOL['사진링크']] = file.getUrl();
  row[PCOL['한마디']] = clean_(p.msg, 60);
  row[PCOL[PSTATUS]] = '응모';
  sh.getRange(sh.getLastRow() + 1, 1, 1, PHOTO_HEADERS.length).setValues([row]);
  CacheService.getScriptCache().remove('stats');

  return json_({ ok: true, id: id, mailSent: sendPhotoMail_(p, id) });
}

/* ---------- 공통 ---------- */
function clean_(s, max) {
  // 수식 주입 방지 + 길이 제한
  s = String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = ' ' + s;
  return s;
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mailHtml_(title, intro, rows, foot) {
  var tr = rows.map(function (r) {
    return '<tr><th style="text-align:left;padding:6px 12px;background:#ffe9a8;border:1px solid #0d1a3e;white-space:nowrap">' + esc_(r[0]) +
      '</th><td style="padding:6px 12px;border:1px solid #0d1a3e">' + esc_(r[1]) + '</td></tr>';
  }).join('');
  return '<div style="font-family:Malgun Gothic,sans-serif;color:#0d1a3e;max-width:560px">' +
    '<h2 style="margin:0 0 8px">' + esc_(title) + '</h2><p>' + intro + '</p>' +
    '<table style="border-collapse:collapse;width:100%;font-size:14px">' + tr + '</table>' +
    '<p style="font-size:13px;background:#fff6dc;border-left:4px solid #ff5a4f;padding:8px 12px"><b>[도전]</b> 완성보다 속도, 성공보다 시도! 먼저 신청해 주셔서 감사합니다.</p>' +
    '<p style="font-size:13px">' + foot + '<br>' + esc_(CONFIG.CONTACT_TEXT) + '</p>' +
    '<p style="font-size:12px;color:#7a84a8">건전한 송년 문화, 메디카코리아가 함께합니다. 과도한 음주는 건강을 해칩니다.</p></div>';
}

function sendApplyMail_(p, id) {
  try {
    var qty = parseInt(p.qty, 10) || 1;
    var html = mailHtml_('신청이 접수되었습니다',
      esc_(p.name) + '님, 메디카코리아가 쏘는 <b>주당의비결 Energy</b> 신청이 접수되었어요.',
      [['신청번호', id], ['계열사', p.aff], ['신청자', p.dept + ' ' + p.name],
       ['수량', qty + '박스 (' + (qty * CONFIG.BOX_SIZE) + '병)']]
      .concat(p.memo ? [['회식·행사', p.memo]] : [])
      .concat([['받는 곳', p.aff + ' 경영지원팀 (' + CONFIG.DISTRIBUTE_TEXT + ' 배부)'], ['한 줄 댓글', p.comment]])
      .concat(p.idea ? [['담당자 아이디어', clean_(p.idea, 200)]] : []),
      esc_(CONFIG.DELIVERY_TEXT));
    MailApp.sendEmail({ to: String(p.email).trim(), subject: '[접수 확인] ' + CONFIG.EVENT_TITLE + ' (' + id + ')', htmlBody: html, name: CONFIG.MAIL_SENDER_NAME });
    return true;
  } catch (err) { return false; }
}

function sendPhotoMail_(p, id) {
  try {
    var html = mailHtml_('인증샷 응모가 접수되었습니다',
      esc_(p.name) + '님, 송년회 인증샷 이벤트 응모가 접수되었어요. 추첨으로 선정된 분께 1박스를 추가로 드립니다.',
      [['응모번호', id], ['계열사', p.aff], ['이름', p.name]],
      '추첨 결과는 이 이메일로 안내해 드려요.');
    MailApp.sendEmail({ to: String(p.email).trim(), subject: '[응모 확인] 송년회 인증샷 이벤트 (' + id + ')', htmlBody: html, name: CONFIG.MAIL_SENDER_NAME });
    return true;
  } catch (err) { return false; }
}
