(function () {
  'use strict';
  var C = window.EVENT_CONFIG || {};
  var API = (C.appsScriptUrl || '').trim();
  var DEMO = !API;
  var $ = function (id) { return document.getElementById(id); };
  var state = { comments: [], shown: 0, stats: null };
  var PAGE = 12;

  /* ---------- 유틸 ---------- */
  function maskName(n) {
    n = (n || '').trim();
    if (!n) return '';
    return n.charAt(0) + new Array(Math.min(n.length, 4)).join('○');
  }
  function ago(ts) {
    var d = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
    if (isNaN(d) || d < 60) return '방금 전';
    if (d < 3600) return Math.floor(d / 60) + '분 전';
    if (d < 86400) return Math.floor(d / 3600) + '시간 전';
    return Math.floor(d / 86400) + '일 전';
  }
  function fmtPhone(v) {
    v = v.replace(/\D/g, '').slice(0, 11);
    if (v.length < 4) return v;
    if (v.length < 8) return v.slice(0, 3) + '-' + v.slice(3);
    if (v.length < 11) return v.slice(0, 3) + '-' + v.slice(3, 6) + '-' + v.slice(6);
    return v.slice(0, 3) + '-' + v.slice(3, 7) + '-' + v.slice(7);
  }
  function todayStr(off) {
    var d = new Date(); d.setDate(d.getDate() + (off || 0));
    var m = ('0' + (d.getMonth() + 1)).slice(-2), day = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /* ---------- 데모 데이터 (미리보기 모드 전용) ---------- */
  var DEMO_KEY = 'juldang-demo-v1';
  function demoLoad() {
    try {
      var s = JSON.parse(localStorage.getItem(DEMO_KEY));
      if (s && s.comments) return s;
    } catch (e) {}
    var now = Date.now();
    return {
      used: 37, seq: 12,
      by: { '상상인': { c: 4, b: 11 }, '상상인증권': { c: 3, b: 9 }, '상상인저축은행': { c: 2, b: 7 }, '메디카코리아': { c: 2, b: 6 }, '엠아이텍': { c: 1, b: 4 } },
      comments: [
        { id: 1, aff: '상상인증권', name: '김○○', text: '올해 마무리는 든든하게! 대표님 감사합니다', ts: now - 5 * 60e3 },
        { id: 2, aff: '메디카코리아', name: '이○○', text: '우리 제품으로 우리 송년회를 챙깁니다 화이팅', ts: now - 42 * 60e3 },
        { id: 3, aff: '상상인', name: '박○○', text: '내일 아침 출근길이 벌써 가벼워요', ts: now - 3 * 3600e3 },
        { id: 4, aff: '엠아이텍', name: '최○○', text: '한 해 수고 많으셨습니다, 건배!', ts: now - 5 * 3600e3 },
        { id: 5, aff: '상상인저축은행', name: '정○○', text: '매실맛 제로슈가라 부담 없이 마시겠습니다', ts: now - 26 * 3600e3 }
      ]
    };
  }
  function demoSave(s) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(s)); } catch (e) {} }
  function demoStats() {
    var s = demoLoad(), total = C.totalBoxes || 100;
    var by = {};
    Object.keys(s.by).forEach(function (k) { by[k] = { count: s.by[k].c, boxes: s.by[k].b }; });
    return {
      ok: true, total: total, used: s.used, remaining: Math.max(0, total - s.used), open: true,
      byAffiliate: by,
      comments: s.comments.slice().sort(function (a, b) { return b.ts - a.ts; })
    };
  }
  function demoSubmit(p) {
    var s = demoLoad(), total = C.totalBoxes || 100;
    if (total - s.used < p.qty) return { ok: false, code: 'LIMIT', error: '남은 물량(' + (total - s.used) + '박스)보다 많이 신청할 수 없어요.' };
    s.used += p.qty; s.seq += 1;
    var aff = p.aff === '기타' ? (p.affOther || '기타') : p.aff;
    if (!s.by[aff]) s.by[aff] = { c: 0, b: 0 };
    s.by[aff].c += 1; s.by[aff].b += p.qty;
    s.comments.push({ id: Date.now(), aff: aff, name: maskName(p.name), text: p.comment, ts: Date.now() });
    demoSave(s);
    return { ok: true, id: 'JD-' + ('0000' + s.seq).slice(-4), mailSent: false };
  }

  /* ---------- API ---------- */
  function getStats() {
    if (DEMO) return Promise.resolve(demoStats());
    return fetch(API + (API.indexOf('?') > -1 ? '&' : '?') + 'action=stats&_=' + Date.now())
      .then(function (r) { return r.json(); });
  }
  function postApply(payload) {
    if (DEMO) return new Promise(function (res) { setTimeout(function () { res(demoSubmit(payload)); }, 600); });
    return fetch(API, { method: 'POST', body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); });
  }

  /* ---------- 렌더링 ---------- */
  function renderStats(st) {
    state.stats = st;
    var total = st.total || 0, used = st.used || 0, rem = st.remaining != null ? st.remaining : Math.max(0, total - used);
    $('remainBig').textContent = rem;
    $('usedText').textContent = '신청 ' + used + '박스 / 총 ' + total + '박스';
    $('barFill').style.width = (total ? Math.min(100, used / total * 100) : 0) + '%';
    $('chipRemain').textContent = '잔여 ' + rem + '박스';

    var list = $('affList');
    var names = Object.keys(st.byAffiliate || {}).sort(function (a, b) { return st.byAffiliate[b].boxes - st.byAffiliate[a].boxes; });
    list.innerHTML = '';
    if (!names.length) {
      var li = document.createElement('li'); li.className = 'empty';
      li.textContent = '아직 신청이 없어요. 우리 계열사가 1등이 되어 보세요!';
      list.appendChild(li);
    } else {
      var max = Math.max.apply(null, names.map(function (n) { return st.byAffiliate[n].boxes; })) || 1;
      names.forEach(function (n) {
        var d = st.byAffiliate[n], li = document.createElement('li');
        var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = n;
        var mt = document.createElement('span'); mt.className = 'meter';
        var bar = document.createElement('i'); bar.style.width = (d.boxes / max * 100) + '%'; mt.appendChild(bar);
        var ct = document.createElement('span'); ct.className = 'ct'; ct.textContent = d.boxes + '박스 · ' + d.count + '건';
        li.appendChild(nm); li.appendChild(mt); li.appendChild(ct); list.appendChild(li);
      });
    }

    var closed = st.open === false || (st.open == null && new Date() > new Date(C.closeAt));
    var soldOut = rem <= 0;
    $('closedBox').hidden = !(closed || soldOut);
    if (closed || soldOut) {
      $('closedBox').textContent = soldOut ? '준비한 물량이 모두 소진되어 신청이 마감되었습니다. 많은 관심 감사합니다!' : '신청이 마감되었습니다. 많은 관심 감사합니다!';
    }
    $('applyForm').hidden = closed || soldOut || !$('doneBox').hidden;
    var max = Math.min(C.maxBoxesPerApply || 5, rem || 0);
    $('qty').max = Math.max(1, max);
    renderDday(closed);
    state.comments = st.comments || [];
    renderComments(true);
  }

  function renderDday(closed) {
    var el = $('chipDday');
    var diff = Math.ceil((new Date(C.closeAt) - new Date()) / 86400000);
    if (closed || diff < 0) { el.textContent = '신청 마감'; return; }
    el.textContent = diff === 0 ? '오늘 마감!' : 'D-' + diff;
  }

  function noteEl(c, fresh) {
    var d = document.createElement('div'); d.className = 'note-card' + (fresh ? ' fresh' : '');
    var t = document.createElement('div'); t.textContent = c.text;
    var w = document.createElement('span'); w.className = 'who';
    w.textContent = c.aff + ' · ' + c.name + ' · ' + ago(c.ts);
    d.appendChild(t); d.appendChild(w); return d;
  }

  function renderComments(reset) {
    var wall = $('wallList');
    var keep = Math.max(PAGE, state.shown);
    if (reset) { wall.innerHTML = ''; state.shown = 0; }
    var cs = state.comments;
    if (!cs.length) {
      wall.innerHTML = '<p class="empty">아직 댓글이 없어요. 첫 댓글을 남겨 주세요!</p>';
      $('btnMore').hidden = true;
      $('tickerTrack').innerHTML = '<span>첫 번째 댓글의 주인공이 되어 주세요!</span>';
      return;
    }
    if (reset) wall.innerHTML = '';
    var next = Math.min(cs.length, state.shown + (reset ? keep : PAGE));
    for (var i = state.shown; i < next; i++) wall.appendChild(noteEl(cs[i]));
    state.shown = next;
    $('btnMore').hidden = state.shown >= cs.length;

    var track = $('tickerTrack'); track.innerHTML = '';
    var build = function () {
      cs.slice(0, 20).forEach(function (c) {
        var s = document.createElement('span');
        s.textContent = c.text + ' - ' + c.aff + ' ' + c.name;
        track.appendChild(s);
      });
    };
    build(); build();
    track.style.animationDuration = Math.max(25, Math.min(cs.length, 20) * 6) + 's';
  }

  /* ---------- 폼 ---------- */
  function initForm() {
    var aff = $('aff');
    aff.innerHTML = '<option value="">계열사를 선택해 주세요</option>';
    (C.affiliates || []).concat(['기타']).forEach(function (a) {
      var o = document.createElement('option'); o.value = a; o.textContent = a === '기타' ? '기타 (직접 입력)' : a; aff.appendChild(o);
    });
    aff.addEventListener('change', function () {
      var other = aff.value === '기타';
      $('affOtherWrap').hidden = !other; $('affOther').required = other;
    });

    ['phone', 'rcvPhone'].forEach(function (id) {
      $(id).addEventListener('input', function (e) { e.target.value = fmtPhone(e.target.value); });
    });

    $('sameAsApplicant').addEventListener('change', function (e) {
      var same = e.target.checked;
      $('rcvWrap').hidden = same; $('rcvName').required = !same; $('rcvPhone').required = !same;
    });

    $('partyDate').min = todayStr(0);
    $('deliverDate').min = todayStr(1);
    $('partyDate').addEventListener('change', function () {
      var pd = $('partyDate').value;
      if (pd) {
        $('deliverDate').max = pd;
        $('deliverHint').textContent = '송년회 일자(' + pd + ') 이전 날짜로 선택해 주세요.';
      }
    });

    var qty = $('qty');
    function clampQty() {
      var mx = parseInt(qty.max, 10) || (C.maxBoxesPerApply || 5);
      var v = parseInt(qty.value, 10); if (isNaN(v) || v < 1) v = 1; if (v > mx) v = mx;
      qty.value = v;
    }
    $('qMinus').addEventListener('click', function () { qty.value = (parseInt(qty.value, 10) || 1) - 1; clampQty(); });
    $('qPlus').addEventListener('click', function () { qty.value = (parseInt(qty.value, 10) || 0) + 1; clampQty(); });
    qty.addEventListener('change', clampQty);

    var rec = 0;
    $('headcount').addEventListener('input', function () {
      var n = parseInt($('headcount').value, 10);
      if (n > 0) {
        var per = C.bottlesPerPerson || 2, bs = C.boxSize || 10;
        rec = Math.max(1, Math.ceil(n * per / bs));
        var mx = parseInt(qty.max, 10) || (C.maxBoxesPerApply || 5);
        $('qtyHint').textContent = '참석 ' + n + '명 × 1인 ' + per + '병 기준 권장 수량은 ' + rec + '박스예요' + (rec > mx ? ' (1회 최대 ' + mx + '박스까지 신청 가능)' : '') + '.';
        $('btnRecommend').hidden = false;
      } else { $('btnRecommend').hidden = true; rec = 0; }
    });
    $('btnRecommend').addEventListener('click', function () { if (rec) { qty.value = rec; clampQty(); } });

    $('comment').addEventListener('input', function () { $('commentCount').textContent = $('comment').value.length; });

    $('btnPostcode').addEventListener('click', openPostcode);
    $('applyForm').addEventListener('submit', onSubmit);
  }

  function openPostcode() {
    function run() {
      new daum.Postcode({
        oncomplete: function (d) {
          $('zip').value = d.zonecode;
          $('addr').value = d.roadAddress || d.jibunAddress;
          $('addr2').focus();
        }
      }).open();
    }
    if (window.daum && window.daum.Postcode) return run();
    var s = document.createElement('script');
    s.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    s.onload = run;
    s.onerror = function () { alert('주소 검색을 불러오지 못했어요. 우편번호와 주소를 직접 입력해 주세요.'); };
    document.head.appendChild(s);
  }

  function showError(msg) {
    var e = $('formError'); e.textContent = msg; e.hidden = !msg;
    if (msg) e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function validate(f) {
    var bad = null;
    Array.prototype.forEach.call(f.querySelectorAll('input,select'), function (el) { el.classList.remove('invalid'); });
    var req = Array.prototype.filter.call(f.querySelectorAll('input[required],select[required]'), function (el) { return !el.closest('[hidden]'); });
    req.forEach(function (el) {
      var ok = el.type === 'checkbox' ? el.checked : (el.value || '').trim() !== '';
      if (!ok) { el.classList.add('invalid'); if (!bad) bad = el; }
    });
    if (bad) { bad.focus(); return bad.type === 'checkbox' ? '개인정보 수집·이용에 동의해 주세요.' : '필수 항목을 모두 입력해 주세요.'; }
    var phoneRe = /^01[016789]-\d{3,4}-\d{4}$/;
    if (!phoneRe.test(f.phone.value)) { f.phone.classList.add('invalid'); f.phone.focus(); return '연락처 형식을 확인해 주세요. (예: 010-0000-0000)'; }
    if (!f.sameAsApplicant.checked && !phoneRe.test(f.rcvPhone.value)) { f.rcvPhone.classList.add('invalid'); f.rcvPhone.focus(); return '수령 담당자 연락처 형식을 확인해 주세요.'; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value)) { f.email.classList.add('invalid'); f.email.focus(); return '이메일 형식을 확인해 주세요.'; }
    if (f.deliverDate.value && f.partyDate.value && f.deliverDate.value > f.partyDate.value) {
      f.deliverDate.classList.add('invalid'); f.deliverDate.focus(); return '배송 희망일은 송년회 일자 이전이어야 해요.';
    }
    return '';
  }

  function onSubmit(ev) {
    ev.preventDefault();
    var f = ev.target;
    showError('');
    var err = validate(f);
    if (err) return showError(err);
    var same = f.sameAsApplicant.checked;
    var p = {
      aff: f.aff.value, affOther: f.affOther.value.trim(),
      dept: f.dept.value.trim(), name: f.name.value.trim(),
      phone: f.phone.value, email: f.email.value.trim(),
      partyDate: f.partyDate.value, headcount: parseInt(f.headcount.value, 10),
      rcvName: same ? f.name.value.trim() : f.rcvName.value.trim(),
      rcvPhone: same ? f.phone.value : f.rcvPhone.value,
      zip: f.zip.value.trim(), addr: f.addr.value.trim(), addr2: f.addr2.value.trim(),
      deliverDate: f.deliverDate.value, qty: parseInt(f.qty.value, 10),
      comment: f.comment.value.trim(), consent: f.consent.checked, website: f.website.value
    };
    var btn = $('btnSubmit'); btn.disabled = true; btn.textContent = '접수 중...';
    postApply(p).then(function (r) {
      if (!r || !r.ok) throw r || {};
      showDone(p, r);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = '신청 접수하기';
      showError((e && e.error) || '접수 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.');
      refresh();
    });
  }

  function showDone(p, r) {
    var affName = p.aff === '기타' ? p.affOther : p.aff;
    var box = $('doneBox'); box.innerHTML = '';
    function add(tag, txt, cls) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = txt; box.appendChild(e); return e; }
    add('h3', '접수 완료!');
    add('p', '대표님이 쏘는 주당의비결, 신청이 접수되었어요.');
    add('div', r.id || '', 'big-id');
    var dl = document.createElement('dl');
    [['계열사', affName], ['신청자', p.dept + ' ' + p.name], ['수량', p.qty + '박스 (' + p.qty * (C.boxSize || 10) + '병)'],
     ['송년회', p.partyDate + ' · ' + p.headcount + '명'], ['배송 희망일', p.deliverDate], ['받는 곳', '(' + p.zip + ') ' + p.addr + ' ' + p.addr2]].forEach(function (kv) {
      var dt = document.createElement('dt'); dt.textContent = kv[0];
      var dd = document.createElement('dd'); dd.textContent = kv[1]; dl.appendChild(dt); dl.appendChild(dd);
    });
    box.appendChild(dl);
    add('p', DEMO ? '미리보기 모드라 실제 접수·메일 발송은 이루어지지 않았습니다.' : (r.mailSent === false ? '접수 확인 메일 발송에 실패했어요. 위 신청번호를 캡처해 두시고 문의처로 알려 주세요.' : p.email + ' 로 접수 확인 메일을 보냈어요. 보이지 않으면 스팸함을 확인해 주세요.'), 'mini');
    var a = add('a', '내 댓글 보러 가기', 'cta'); a.href = '#wall'; a.style.marginTop = '14px';
    $('applyForm').hidden = true; box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    refresh();
  }

  /* ---------- 초기화 ---------- */
  function refresh() {
    return getStats().then(function (st) { if (st && st.ok !== false) renderStats(st); }).catch(function () {});
  }

  function init() {
    $('chipPeriod').textContent = '신청 ' + (C.periodText || '');
    $('deliveryText').textContent = C.deliveryText || '';
    $('faqDelivery').textContent = C.deliveryText || '';
    $('faqMax').textContent = '1회 신청 시 최대 ' + (C.maxBoxesPerApply || 5) + '박스(' + (C.maxBoxesPerApply || 5) * (C.boxSize || 10) + '병)까지 가능하며, 참석 인원 1인당 ' + (C.bottlesPerPerson || 2) + '병을 기준으로 권장 수량을 안내해 드려요. 전체 물량이 소진되면 조기 마감됩니다.';
    $('contactText').textContent = C.contactText || '';
    $('photo').hidden = !C.showPhotoEvent;
    $('demoBanner').hidden = !DEMO;
    initForm();
    $('btnMore').addEventListener('click', function () { renderComments(false); });
    refresh();
    setInterval(function () { if (!document.hidden) refresh(); }, 30000);
  }
  init();
})();
