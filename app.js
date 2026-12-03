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
  function fillAffSelect(sel) {
    sel.innerHTML = '<option value="">계열사를 선택해 주세요</option>';
    (C.affiliates || []).forEach(function (a) {
      var o = document.createElement('option'); o.value = a; o.textContent = a; sel.appendChild(o);
    });
  }
  function clearInvalid(f) {
    Array.prototype.forEach.call(f.querySelectorAll('input,select'), function (el) { el.classList.remove('invalid'); });
  }
  function firstEmptyRequired(f) {
    var bad = null;
    Array.prototype.forEach.call(f.querySelectorAll('input[required],select[required]'), function (el) {
      var ok = el.type === 'checkbox' ? el.checked : el.type === 'file' ? el.files && el.files.length : (el.value || '').trim() !== '';
      if (!ok) { el.classList.add('invalid'); if (!bad) bad = el; }
    });
    return bad;
  }
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var PHONE_RE = /^01[016789]-\d{3,4}-\d{4}$/;

  /* ---------- 계열사별 배정 수량 ---------- */
  function getPools() {
    if (state.stats && state.stats.pools) return state.stats.pools;
    return (C.pools || []).map(function (p) { return { name: p.name, affs: p.affs, limit: p.limit, used: 0, remaining: p.limit }; });
  }
  function poolFor(aff) {
    var ps = getPools();
    for (var i = 0; i < ps.length; i++) if (ps[i].affs.indexOf(aff) >= 0) return ps[i];
    return null;
  }
  function soldOutMsg(p) {
    return p.name + '에 배정된 수량(' + p.limit + '박스)이 모두 소진되었어요. 혹시 본인 외에 다른 분 몫까지 함께 신청한 분이 있는지 확인해 주세요. 1인 1박스가 최대이니 중복 신청에 유의해 주세요.';
  }
  function overMsg(p) {
    return p.name + '의 남은 수량은 ' + p.remaining + '박스예요. 신청 수량을 줄여 주세요. 1인 1박스가 최대이니 중복 신청에 유의해 주세요.';
  }

  /* ---------- 데모 데이터 (미리보기 모드 전용) ---------- */
  var DEMO_KEY = 'juldang-demo-v2';
  function demoLoad() {
    try {
      var s = JSON.parse(localStorage.getItem(DEMO_KEY));
      if (s && s.comments) return s;
    } catch (e) {}
    var now = Date.now();
    return {
      used: 37, seq: 12, photos: 0,
      by: { '상상인': 11, '상상인증권': 9, '상상인저축은행': 7, '메디카코리아': 6, '엠아이텍': 4 },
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
    var s = demoLoad(), by = {};
    Object.keys(s.by).forEach(function (k) { by[k] = { count: s.by[k], boxes: s.by[k] }; });
    var pools = (C.pools || []).map(function (p) {
      var u = 0; p.affs.forEach(function (a) { u += s.by[a] || 0; });
      return { name: p.name, affs: p.affs, limit: p.limit, used: u, remaining: Math.max(0, p.limit - u) };
    });
    var total = pools.reduce(function (t, p) { return t + p.limit; }, 0) || C.totalBoxes;
    return {
      ok: true, total: total, used: s.used, applications: s.apps || 12, remaining: pools.reduce(function (t, p) { return t + p.remaining; }, 0), open: true, byAffiliate: by, pools: pools,
      comments: s.comments.slice().sort(function (a, b) { return b.ts - a.ts; })
    };
  }
  function demoSubmit(p) {
    var s = demoLoad(), q = Math.max(1, parseInt(p.qty, 10) || 1);
    if (p.type === 'photo') { s.photos = (s.photos || 0) + 1; demoSave(s); return { ok: true, id: 'PH-' + ('0000' + s.photos).slice(-4), mailSent: false }; }
    var pl = demoStats().pools.filter(function (x) { return x.affs.indexOf(p.aff) >= 0; })[0];
    if (pl && pl.remaining < 1) return { ok: false, code: 'SOLD_OUT', error: soldOutMsg(pl) };
    if (pl && q > pl.remaining) return { ok: false, code: 'OVER', error: overMsg(pl) };
    s.used += q; s.seq += 1; s.apps = (s.apps || 12) + 1;
    s.by[p.aff] = (s.by[p.aff] || 0) + q;
    s.comments.push({ id: Date.now(), aff: p.aff, name: maskName(p.name), text: p.comment, ts: Date.now() });
    demoSave(s);
    return { ok: true, id: 'JD-' + ('0000' + s.seq).slice(-4), mailSent: false };
  }

  /* ---------- API ---------- */
  function getStats() {
    if (DEMO) return Promise.resolve(demoStats());
    return fetch(API + (API.indexOf('?') > -1 ? '&' : '?') + 'action=stats&_=' + Date.now())
      .then(function (r) { return r.json(); });
  }
  function post(payload) {
    if (DEMO) return new Promise(function (res) { setTimeout(function () { res(demoSubmit(payload)); }, 600); });
    return fetch(API, { method: 'POST', body: JSON.stringify(payload) }).then(function (r) { return r.json(); });
  }

  /* 소진율 10%마다 바뀌는 재미 문구 (0~9: 소진율 구간, 10: 전량 소진) */
  var FUN = [
    '건배 준비 완료! 잔이 가득 남아 있어요.',
    '슬슬 잔이 비워지기 시작했어요. 먼저 신청하는 분이 승자!',
    '벌써 다섯 박스 중 한 박스가 사라졌어요. 소문이 났나 봐요!',
    '분위기 달아오르는 중! 옆 팀은 이미 신청했을지도 몰라요.',
    '곧 절반이에요. 머뭇거리면 한 잔 놓칠 수 있어요!',
    '절반 돌파! 이제부터 속도전입니다.',
    '남은 잔이 빠르게 줄고 있어요. 회식 대표님, 서두르세요!',
    '이제 3분의 1도 안 남았어요. 슬슬 마음이 급해지는 시간!',
    '마지막 라운드 돌입! 지금 아니면 못 마셔요.',
    '바닥이 보여요! 마지막 한 잔의 주인공은 누구?',
    '오늘의 건배는 여기까지! 다음 송년회에서 만나요.'
  ];

  /* ---------- 렌더링 ---------- */
  function renderStats(st) {
    state.stats = st;
    var total = st.total || 0, used = st.used || 0, rem = st.remaining != null ? st.remaining : Math.max(0, total - used);
    var fmt = function (n) { return Number(n).toLocaleString('ko-KR'); };
    $('remainBig').textContent = fmt(rem);
    $('usedText').textContent = '신청 ' + fmt(used) + '박스' + (st.applications != null ? ' (' + fmt(st.applications) + '건)' : '') + ' / 선착순 ' + fmt(total) + '박스';
    $('barFill').style.width = (total ? Math.min(100, used / total * 100) : 0) + '%';
    $('chipRemain').textContent = '남은 물량 ' + fmt(rem) + '박스';

    var pct = total ? Math.min(100, used / total * 100) : 0;
    $('funMsg').textContent = rem <= 0 ? FUN[10] : FUN[Math.min(9, Math.floor(pct / 10))];

    updatePoolHint();

    var closed = st.open === false || (st.open == null && new Date() > new Date(C.closeAt));
    var soldOut = rem <= 0;
    $('closedBox').hidden = !(closed || soldOut);
    if (closed || soldOut) {
      $('closedBox').textContent = soldOut ? '준비한 물량이 모두 소진되어 신청이 마감되었습니다. 많은 관심 감사합니다!' : '신청이 마감되었습니다. 많은 관심 감사합니다!';
    }
    $('applyForm').hidden = closed || soldOut || !$('doneBox').hidden;
    renderDday(closed || soldOut);
    state.comments = st.comments || [];
    renderComments(true);
  }

  function updatePoolHint() {
    var el = $('poolHint'); if (!el) return;
    var aff = $('aff') ? $('aff').value : '';
    var pl = aff ? poolFor(aff) : null;
    el.className = 'pool-hint';
    if (!pl) { el.textContent = '계열사를 선택하면 남은 배정 수량이 보여요.'; return; }
    if (pl.remaining <= 0) { el.textContent = soldOutMsg(pl); el.className = 'pool-hint low'; return; }
    el.textContent = pl.name + ' 배정 ' + pl.limit + '박스 중 ' + pl.remaining + '박스 남았어요.' + (pl.affs.length > 1 ? ' (두 소속이 함께 쓰는 수량)' : '');
    if (pl.remaining <= 10) el.className = 'pool-hint low';
    if (state.syncQty) state.syncQty();
  }

  function renderDday(closed) {
    var el = $('chipDday');
    var diff = Math.ceil((new Date(C.closeAt) - new Date()) / 86400000);
    if (closed || diff < 0) { el.textContent = '신청 마감'; return; }
    el.textContent = diff === 0 ? '오늘 마감!' : 'D-' + diff;
  }

  function noteEl(c) {
    var d = document.createElement('div'); d.className = 'note-card';
    var t = document.createElement('div'); t.textContent = c.text;
    var w = document.createElement('span'); w.className = 'who';
    w.textContent = c.aff + ' · ' + c.name + ' · ' + ago(c.ts);
    d.appendChild(t); d.appendChild(w); return d;
  }

  function renderComments(reset) {
    var wall = $('wallList');
    var keep = Math.max(PAGE, state.shown);
    var cs = state.comments;
    if (!cs.length) {
      wall.innerHTML = '<p class="empty">아직 댓글이 없어요. 첫 댓글을 남겨 주세요!</p>';
      $('btnMore').hidden = true;
      $('tickerTrack').innerHTML = '<span>첫 번째 댓글의 주인공이 되어 주세요!</span>';
      return;
    }
    if (reset) { wall.innerHTML = ''; state.shown = 0; }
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

  /* ---------- 신청 폼 ---------- */
  function showError(id, msg) {
    var e = $(id); e.textContent = msg; e.hidden = !msg;
    if (msg) e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function validateApply(f) {
    clearInvalid(f);
    var bad = firstEmptyRequired(f);
    if (bad) { bad.focus(); return bad.type === 'checkbox' ? '개인정보 수집·이용에 동의해 주세요.' : '필수 항목을 모두 입력해 주세요.'; }
    if (f.phone.value && !PHONE_RE.test(f.phone.value)) { f.phone.classList.add('invalid'); f.phone.focus(); return '연락처 형식을 확인해 주세요. (예: 010-0000-0000)'; }
    if (!EMAIL_RE.test(f.email.value)) { f.email.classList.add('invalid'); f.email.focus(); return '이메일 형식을 확인해 주세요.'; }
    var q = Number(f.qty.value), mq = C.maxQty || 30;
    if (!(q >= 1 && q <= mq && Math.floor(q) === q)) { f.qty.classList.add('invalid'); f.qty.focus(); return '신청 수량은 1~' + mq + '박스 사이의 숫자로 입력해 주세요.'; }
    var pl = poolFor(f.aff.value);
    if (pl && state.stats && state.stats.pools) {
      if (pl.remaining <= 0) { f.aff.classList.add('invalid'); return soldOutMsg(pl); }
      if (q > pl.remaining) { f.qty.classList.add('invalid'); f.qty.focus(); return overMsg(pl); }
    }
    return '';
  }

  function onApply(ev) {
    ev.preventDefault();
    var f = ev.target;
    showError('formError', '');
    var err = validateApply(f);
    if (err) return showError('formError', err);
    var p = {
      type: 'apply', aff: f.aff.value, dept: f.dept.value.trim(), name: f.name.value.trim(),
      email: f.email.value.trim(), phone: f.phone.value, qty: Number(f.qty.value), memo: f.memo.value.trim(), comment: f.comment.value.trim(), idea: f.idea.value.trim(),
      consent: f.consent.checked, website: f.website.value
    };
    var btn = $('btnSubmit'); btn.disabled = true; btn.textContent = '접수 중...';
    post(p).then(function (r) {
      if (!r || !r.ok) throw r || {};
      showDone(p, r);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = '신청 접수하기';
      showError('formError', (e && e.error) || '접수 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.');
      refresh();
    });
  }

  /* ---------- 공유하기 ---------- */
  var SHARE_TITLE = '메디카코리아가 쏜다! 주당의비결 Energy 송년회 선물';
  var SHARE_TEXT = '메디카코리아가 쏜다! 주당의비결 Energy 송년회 선물, 1인 1박스! 선착순이니 서둘러 신청하세요 \uD83C\uDF7B';
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast show';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast'; }, 2400);
  }
  function shareUrl() { return location.origin + location.pathname; }
  function copyLink() {
    var url = shareUrl();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      toast(ok ? '링크를 복사했어요. 카톡이나 메신저에 붙여 넣어 주세요!' : '복사하지 못했어요. 주소창의 링크를 직접 복사해 주세요.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('링크를 복사했어요. 카톡이나 메신저에 붙여 넣어 주세요!'); }, fallback);
    } else fallback();
  }
  function shareEvent() {
    if (navigator.share) {
      navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: shareUrl() }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        copyLink();
      });
    } else copyLink();
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-share],[data-copy]') : null;
    if (!b) return;
    ev.preventDefault();
    if (b.hasAttribute('data-share')) shareEvent(); else copyLink();
  });

  function showDone(p, r) {
    var box = $('doneBox'); box.innerHTML = '';
    function add(tag, txt, cls) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = txt; box.appendChild(e); return e; }
    add('h3', '접수 완료!');
    add('p', '메디카코리아가 쏘는 주당의비결 Energy, 신청이 접수되었어요.');
    var rd = add('p', '', 'rule-done');
    var tg = document.createElement('span'); tg.className = 'rule-tag'; tg.textContent = '도전';
    rd.appendChild(tg); rd.appendChild(document.createTextNode('완성보다 속도, 성공보다 시도! 먼저 신청해 주셔서 감사합니다.'));
    add('div', r.id || '', 'big-id');
    var dl = document.createElement('dl');
    [['계열사', p.aff], ['신청자', p.dept + ' ' + p.name], ['수량', p.qty + '박스 (' + (p.qty * (C.boxSize || 10)) + '병)']].concat(p.memo ? [['회식·행사', p.memo]] : []).concat([
     ['받는 곳', p.aff + ' 경영지원팀 (' + (C.distributeText || '') + ' 배부)']]).forEach(function (kv) {
      var dt = document.createElement('dt'); dt.textContent = kv[0];
      var dd = document.createElement('dd'); dd.textContent = kv[1]; dl.appendChild(dt); dl.appendChild(dd);
    });
    box.appendChild(dl);
    add('p', DEMO ? '미리보기 모드라 실제 접수·메일 발송은 이루어지지 않았습니다.' : (r.mailSent === false ? '접수 확인 메일 발송에 실패했어요. 위 신청번호를 캡처해 두시고 문의처로 알려 주세요.' : p.email + ' 로 접수 확인 메일을 보냈어요. 보이지 않으면 스팸함을 확인해 주세요.'), 'mini');
    var a = add('a', '내 댓글 보러 가기', 'cta'); a.href = '#wall'; a.style.marginTop = '14px';
    add('p', '동료도 함께 신청할 수 있게 공유해 주세요. 선착순이에요!', 'mini share-ask');
    var sr = document.createElement('div'); sr.className = 'share-row';
    [['동료에게 공유하기', 'data-share', ''], ['링크 복사', 'data-copy', ' ghost']].forEach(function (x) {
      var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'share-btn' + x[2]; bt.setAttribute(x[1], ''); bt.textContent = x[0]; sr.appendChild(bt);
    });
    box.appendChild(sr);
    $('applyForm').hidden = true; box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    refresh();
  }

  /* ---------- 인증샷 응모 ---------- */
  var photoData = '';
  function resizeImage(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) return reject(new Error('이미지 파일만 올릴 수 있어요.'));
      var rd = new FileReader();
      rd.onerror = function () { reject(new Error('사진을 읽지 못했어요.')); };
      rd.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('이 사진 형식은 지원하지 않아요. JPG 또는 PNG 사진을 올려 주세요.')); };
        img.onload = function () {
          var max = 1280, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
          var cv = document.createElement('canvas'); cv.width = Math.round(w * s); cv.height = Math.round(h * s);
          var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', 0.82));
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(file);
    });
  }

  function initPhoto() {
    fillAffSelect($('paff'));
    $('photoFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      photoData = ''; $('photoPreview').hidden = true; showError('photoError', '');
      if (!f) return;
      resizeImage(f).then(function (d) {
        photoData = d;
        $('photoPreview').querySelector('img').src = d; $('photoPreview').hidden = false;
      }).catch(function (err) { e.target.value = ''; showError('photoError', err.message); });
    });
    $('photoForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.target; showError('photoError', ''); clearInvalid(f);
      var bad = firstEmptyRequired(f);
      if (bad) { bad.focus(); return showError('photoError', bad.type === 'checkbox' ? '개인정보 수집·이용 및 사진 활용에 동의해 주세요.' : '필수 항목을 모두 입력해 주세요.'); }
      if (!EMAIL_RE.test(f.email.value)) { f.email.classList.add('invalid'); f.email.focus(); return showError('photoError', '이메일 형식을 확인해 주세요.'); }
      if (!photoData) return showError('photoError', '사진을 불러오는 중이에요. 잠시 후 다시 눌러 주세요.');
      var p = { type: 'photo', aff: f.aff.value, name: f.name.value.trim(), email: f.email.value.trim(), msg: f.msg.value.trim(), image: photoData, consent: f.consent.checked, website: f.website.value };
      var btn = $('btnPhoto'); btn.disabled = true; btn.textContent = '올리는 중...';
      post(p).then(function (r) {
        if (!r || !r.ok) throw r || {};
        var d = $('photoDone'); d.innerHTML = '';
        var h = document.createElement('h3'); h.textContent = '응모 완료!';
        var t = document.createElement('p'); t.textContent = '응모번호 ' + r.id + ' · 추첨 결과는 이메일로 안내해 드려요.';
        d.appendChild(h); d.appendChild(t); d.hidden = false; $('photoFields').hidden = true;
        d.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = '인증샷 응모하기';
        showError('photoError', (e && e.error) || '응모 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.');
      });
    });
  }

  /* ---------- 초기화 ---------- */
  function refresh() {
    return getStats().then(function (st) { if (st && st.ok !== false) renderStats(st); }).catch(function () {});
  }

  function init() {
    $('chipPeriod').textContent = '신청 ' + (C.periodText || '');
    if (C.distributeText) $('distText').innerHTML = C.distributeText.replace(' ~ ', ' ~<br>');
    $('faqDelivery').textContent = C.deliveryText || '';
    $('contactText').textContent = C.contactText || '';
    $('winnersText').textContent = C.photoWinners || 20;
    $('demoBanner').hidden = !DEMO;
    var chips = $('affChips');
    (C.affiliates || []).forEach(function (a) {
      var li = document.createElement('li'); li.textContent = a; if (a === '메디카코리아') li.className = 'me'; chips.appendChild(li);
    });
    fillAffSelect($('aff'));
    $('phone').addEventListener('input', function (e) { e.target.value = fmtPhone(e.target.value); });
    $('comment').addEventListener('input', function () { $('commentCount').textContent = $('comment').value.length; });
    $('idea').addEventListener('input', function () { $('ideaCount').textContent = $('idea').value.length; });
    var baseMax = C.maxQty || 30, bs = C.boxSize || 10, qIn = $('qty');
    $('maxQtyText').textContent = baseMax; $('boxBottles').textContent = bs;
    function curMax() {
      var pl = poolFor($('aff').value);
      return pl && pl.remaining > 0 ? Math.min(baseMax, pl.remaining) : baseMax;
    }
    function syncQty() {
      var maxQ = curMax(); qIn.max = maxQ;
      var v = Math.floor(Number(qIn.value)); if (!(v >= 1)) v = 1; if (v > maxQ) v = maxQ;
      if (qIn.value !== '' && String(v) !== qIn.value) qIn.value = v;
      $('qtyTotal').textContent = '= ' + ((Number(qIn.value) || 1) * bs) + '병';
      qIn.classList.remove('invalid');
    }
    state.syncQty = syncQty;
    $('qtyMinus').addEventListener('click', function () { qIn.value = Math.max(1, (Number(qIn.value) || 1) - 1); syncQty(); });
    $('qtyPlus').addEventListener('click', function () { qIn.value = Math.min(curMax(), (Number(qIn.value) || 0) + 1); syncQty(); });
    qIn.addEventListener('input', syncQty);
    qIn.addEventListener('blur', function () { if (qIn.value === '') { qIn.value = 1; } syncQty(); });
    $('aff').addEventListener('change', function () { $('aff').classList.remove('invalid'); updatePoolHint(); syncQty(); });
    $('applyForm').addEventListener('submit', onApply);
    initPhoto();
    $('btnMore').addEventListener('click', function () { renderComments(false); });
    refresh();
    setInterval(function () { if (!document.hidden) refresh(); }, 30000);
  }
  init();
})();
