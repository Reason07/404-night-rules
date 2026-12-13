import { showBackdrop } from '../style/components.js';
import { canRollback, chapters, endings, logs, passphrase, rules, storyDate } from '../night-script.js';
import { sceneAudio } from './night-audio.js';

const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paragraphs = (lines) => lines.map((line) => `<p>${escape(line)}</p>`).join('');
const mark = '<span class="night-mark" aria-hidden="true"><i></i><i></i><i></i></span>';
const button = (action, label, style = 'util') => `<button type="button" class="night-btn ${style}" data-action="${action}">${label}</button>`;
const fileMark = '<span class="file-icon" aria-hidden="true">▤</span>';
const forward = '<span class="arrow" aria-hidden="true">↗</span>';
const bgmId = 'night-bgm';
const cutaways = {
  'n0-reflection': ['n0', 'verified'],
  'n0-phone': ['n0', 'silenced'],
  'n1-monitor': ['n1', 'checked-camera'],
};
const splitSignals = new Set(Object.values(cutaways).map(([, signal]) => signal));

export function mountNight(context, id) {
  const stage = context.root.querySelector('.night');
  const screen = stage.querySelector('[data-screen]');
  const { cleanup: cleanBackdrop } = showBackdrop(context);
  const cutaway = cutaways[id];
  const chapter = chapters[cutaway?.[0] ?? id];
  const cutawayChoice = cutaway && chapter.choices.find((choice) => choice.signal === cutaway[1]);
  const ending = endings[id];
  const state = chapter ? context.state.get() : {};
  const completed = () => context.story.seen().nodes;
  const preferences = context.preferences.get();
  let soundOn = preferences.nightSound !== false;
  let musicOn = preferences.musicVolume > 0;
  const musicLevel = musicOn ? preferences.musicVolume : (preferences.nightMusicLevel || 0.7);
  context.audio.music(bgmId, { fade: 0.65 });
  let prank = preferences.nightPrank === true;
  const audio = sceneAudio(soundOn, state.rule_broken);
  const position = context.position.get();
  let selection = Number.isInteger(position?.choice) ? position.choice : null;
  let selectionPatch = position?.patch;
  let rulesRead = position?.rulesRead === true || selection !== null;
  let phase = id === 'n3' && position?.phase === 'rollback' && canRollback(state) ? 'rollback' : 'ready';
  let section = null;
  let focusBefore;
  let clock = null;
  let deadline = 0;
  let remaining = 10;
  let locked = false;
  let revealTimer;
  let idleTimer;
  let special = ending && position?.special ? position.special : 'none';

  const connected = (id) => context.navigation.connected(id);
  const emit = (id) => { if (connected(id)) void context.navigation.emit(id); };
  const remember = (value) => context.position.set(value);
  const q = (selector) => screen.querySelector(selector);
  const stopClock = () => { clearInterval(clock); clock = null; };
  const disable = (action, unavailable) => { const el = q(`[data-action="${action}"]`); if (el) el.disabled = unavailable; };
  const focus = (selector) => q(selector)?.focus({ preventScroll: true });

  function shell(content, footer, top = '') {
    return `<div class="night-core">
      <header class="night-header">
        <div class="night-brand">${mark}<span>夜间值守档案<small>RENDER LAB / INCIDENT RECORD</small></span></div>
        <div class="night-tools">${top}${button('music', `BGM · ${musicOn ? '开' : '关'}`)}${button('sound', `声效 · ${soundOn ? '开' : '关'}`)}</div>
      </header>
      ${content}
      <footer class="night-footer"><span><i></i> ARCHIVE / NO. 404–NIGHT</span><span>${footer}</span></footer>
    </div><div class="night-overlay" hidden></div>`;
  }

  function camera(name, status) {
    return `<div class="night-camera" aria-hidden="true"><span><i></i> ${escape(name)}</span><span>${escape(status)}</span></div>`;
  }

  function menu() {
    const count = Object.keys(endings).filter((id) => Object.hasOwn(completed(), id)).length;
    return shell(`<div class="night-menu">
      ${camera(`CAM 00 / ${storyDate} 02:47`, 'LIVE FEED')}
      <section class="menu-copy">
        <p class="night-kicker"><span>01</span> 私密档案 / 异常留守记录</p>
        <h1 class="main-heading"><span class="main-number">404<span></span></span><span class="main-title">号机房夜间守则</span></h1>
        <p class="menu-note">${storyDate} 凌晨 02:47，渲染停在 99%。<br>你是这一夜唯一的留守人员。</p>
        <div class="menu-actions">
          ${button('begin', `开始值守 ${forward}`, 'primary')}
          ${context.session.hasSave() ? button('resume', '继续值守', 'secondary') : ''}
          ${button('rules', `${fileMark} 阅读五条守则`, 'secondary')}
          ${button('archive', `${fileMark} 结局档案 <span class="fraction">${count}/5</span>`, 'secondary')}
        </div>
        <p class="menu-warning">含心理惊悚与突发音效 · 建议佩戴耳机</p>
      </section>
      <div class="render-card" aria-label="渲染进度停在百分之九十九">
        <div class="render-meta"><span>RENDER QUEUE / 01</span><span>● STALLED</span></div>
        <div class="render-value">99<span>%</span></div>
        <div class="render-track"><i></i></div>
        <div class="render-meta last"><span>主机未响应</span><span>ELAPSED 00:30:00</span></div>
      </div>
      </div>`, '心理恐怖 / 互动文字冒险', button('prank', `尾声 · ${prank ? '宵夜' : '惊悚'}`));
  }

  function evidence(info) {
    if (!info) return '';
    return `<aside class="night-evidence ${info.mode ?? 'phone'}" aria-label="${escape(info.label)}"><div class="evidence-head"><span>${escape(info.label)}</span><span>◈</span></div><p class="evidence-source">${escape(info.source)}</p><div class="evidence-lines">${paragraphs(info.lines)}</div></aside>`;
  }

  function choiceHTML(choice, i) {
    const available = id === 'n3' && choice.signal === 'interrupted' && state.trust < 1 ? connected('timed-out') : connected(choice.signal);
    return `<button type="button" class="night-choice${choice.secret ? ' is-secret' : ''}" data-choice="${i}" ${available ? '' : 'disabled'}><kbd aria-hidden="true">0${i + 1}</kbd><span>${escape(choice.label)}</span><span class="choice-arrow" aria-hidden="true">↗</span></button>`;
  }

  function clockHTML() {
    return `<div class="night-count"><span>${phase === 'hesitate' ? '中止未完成' : '自动覆盖倒计时'}</span><strong data-clock>00:${String(remaining).padStart(2, '0')}</strong></div><div class="clock-track"><i style="--remaining:${remaining / 10}"></i></div>`;
  }

  function actions(beat) {
    if (beat) return `<div class="night-actions">${button('next', `${['window-escape', 'looked-at-door'].includes((cutawayChoice ?? chapter.choices[selection]).signal) ? '查看后果' : '继续'} ${forward}`, 'primary')}</div>`;
    if (id === 'n3' && phase === 'ready') return `<div class="night-actions"><p class="phase-note">读完消息再操作。解除锁定后，你只有 10 秒。</p>${button('arm', `解除终端锁定 ${forward}`, 'primary')}</div>`;
    if (id === 'n3' && phase === 'rollback') return `<form class="night-form" data-rollback><label for="phrase">输入一次你们的暗号</label><div><input id="phrase" name="phrase" placeholder="等待输入…" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24"><button type="submit" class="night-btn primary">执行回滚 ${forward}</button></div><p data-error role="status">连接已切断。请在本地终端输入。</p></form>`;
    if (id === 'n3' && phase === 'hesitate') return clockHTML();
    return `<div class="night-actions">${phase === 'live' ? clockHTML() : '<p class="action-label">选择行动</p>'}<div class="night-choices">${chapter.choices.map((choice, i) => !choice.secret || canRollback(state) ? choiceHTML(choice, i) : '').join('')}</div></div>`;
  }

  function story() {
    const beat = cutawayChoice?.beat ?? (selection !== null ? chapter.choices[selection]?.beat : null);
    const info = beat?.evidence ?? (beat || phase === 'rollback' ? null : chapter.evidence ?? (state.trust >= 1 ? chapter.trusted : chapter.doubtful));
    const hardLock = phase === 'live' || phase === 'hesitate';
    const title = beat?.title ?? (phase === 'rollback' ? '离线回滚' : phase === 'hesitate' ? '你的手迟了一步' : chapter.title);
    const text = beat?.text ?? (phase === 'rollback' ? ['你扯断网线，把银色 U 盘插入主机。手机仍在不断复读。', '黑色终端与外界断开，只剩一个等待输入的光标。'] : phase === 'hesitate' ? ['你扯断了网线，却在按下 Ctrl+C 前迟疑了一瞬。终端没有停。'] : chapter.text);
    return shell(`<div class="night-story ${hardLock ? 'is-urgent' : ''}">
      ${camera(cutaway ? (id === 'n1-monitor' ? 'CAM 04 / LIVE' : 'CAM 01 / CUTAWAY') : chapter.camera, cutaway ? '分支记录' : chapter.status)}
      <section class="reading">
        <p class="night-kicker"><span>${chapter.num} / 04</span> ${escape(chapter.location)}</p>
        <h1 tabindex="-1">${escape(title)}</h1>
        ${phase === 'live' ? '' : `<div class="story-text">${paragraphs(text)}</div>`}
        ${actions(beat)}
      </section>
      <div class="night-side">${evidence(info)}</div>
      <span class="whisper" aria-hidden="true">别回头</span>
      </div>`, `${escape(storyDate)} ${escape(chapter.time)}　/　${phase === 'live' ? '数字键 1–4 可选择' : '杨少羽 · 当班'}`,
      `${state.clue_log && !hardLock ? button('logs', '监控日志') : ''}${state.item_usb && !hardLock ? button('usb', 'U 盘') : ''}${!hardLock ? button('rules', '夜间守则') : ''}`);
  }

  function endingScreen() {
    const count = Object.keys(endings).filter((key) => key === id || Object.hasOwn(completed(), key)).length;
    return shell(`<div class="night-story night-ending">
      ${camera(ending.time, 'RECORD CLOSED')}
      <section class="reading">
        <p class="night-kicker"><span>ED ${ending.num}</span> ${ending.type}</p>
        <h1 tabindex="-1">${escape(ending.title)}</h1>
        <div class="story-text">${paragraphs(ending.text)}</div>
        <blockquote class="end-line">${escape(ending.reveal)}</blockquote>
        <p class="phase-note">${escape(ending.hint)}</p>
        <div class="menu-actions">${button('home', `返回主菜单 ${forward}`, 'primary')}${button('archive', '结局档案', 'secondary')}</div>
      </section>
      <aside class="night-side"><div class="end-document"><span>${escape(ending.code)}</span><strong>${count}<small> / 5</small></strong><span>结局已归档</span></div></aside>
      </div>`, `ED ${ending.num}　/　${ending.type}`);
  }

  function archiveScreen() {
    const seen = completed();
    const count = Object.keys(endings).filter((id) => Object.hasOwn(seen, id)).length;
    return shell(`<div class="night-story archive-screen">
      ${camera('ARCHIVE', 'READ ONLY')}
      <section class="reading"><p class="night-kicker"><span>索引</span> 404 夜间事件</p><h1>结局档案</h1><p class="phase-note">已回收 ${count} / 5 份记录。未经历的结局保持封存。</p>
      <div class="archive-list">${Object.entries(endings).map(([id, end]) => {
        const known = Object.hasOwn(seen, id);
        return `<button class="night-choice" type="button" data-record="${id}" ${known ? '' : 'disabled'}><kbd aria-hidden="true">${end.num}</kbd><span>${known ? escape(end.title) : '未解锁'}</span><span class="choice-arrow">${known ? '↗' : '·'}</span></button>`;
      }).join('')}</div>
      <div class="night-actions">${button('back', '‹ 返回上一个画面', 'secondary')}</div></section></div>`, `${escape(storyDate)}　/　FILE INDEX　/　5 RECORDS`);
  }

  function render({ focusHeading = false } = {}) {
    screen.innerHTML = chapter ? story() : ending ? endingScreen() : id === 'archive' ? archiveScreen() : menu();
    stage.classList.toggle('is-disturbed', state.rule_broken > 0 || phase === 'live' || phase === 'hesitate');
    disable('archive', !connected('archive'));
    disable('begin', !connected('check-in'));
    disable('home', !connected('home'));
    if (cutaway) disable('next', !connected('next'));
    if (focusHeading) focus('h1');
  }

  function openSheet(kind, record, opener) {
    focusBefore = opener ?? context.root.activeElement;
    section = kind;
    const overlay = q('.night-overlay');
    let heading, body, label, type = '';
    if (kind === 'rules') {
      heading = '404 号渲染机房夜间留守守则'; label = '显示器右下角 / 染血的便签'; type = 'rules';
      body = `<ol class="rule-list">${rules.map((rule) => `<li>${escape(rule)}</li>`).join('')}</ol><p class="phase-note">最后两条的笔迹和前面不一样。</p>`;
    } else if (kind === 'logs') {
      heading = '04 号机监控日志'; label = 'CAM_04 / 已保存'; body = `<div class="log-lines">${paragraphs(logs)}</div>`;
    } else if (kind === 'usb') {
      heading = '银色加密 U 盘'; label = '已收集的物件'; body = '<blockquote class="end-line">别信 99%——用暗号救自己。</blockquote>';
    } else if (kind === 'record') {
      heading = record.title; label = `ED ${record.num} / ${record.type}`;
      body = `${paragraphs(record.text)}<blockquote class="end-line">${escape(record.reveal)}</blockquote>`;
    } else if (kind === 'receipt') {
      heading = '一份深夜的宵夜券'; label = '彩蛋 / 值守完成'; type = 'receipt';
      body = '<strong class="receipt-price">凭截图兑换</strong><p>吓到了吧？别拉黑我。把通关凭证发来，换一份顶配宵夜。</p><p class="phase-note">这只是游戏内演出，没有读取任何摄像头或麦克风。</p>';
    } else {
      heading = '检测到 2 个呼吸源'; label = '游戏内终端 / 虚构诊断'; type = 'diagnostic';
      body = '<p class="diagnostic-code">[ CAMERA_REPORT_404 ]<br>SCREEN_SIDE: 2<br>SHADOW_COUNT: 1</p><p class="phase-note">剧情模拟。未调用摄像头或麦克风。</p>';
    }
    const closeLabel = kind === 'rules' && id === 'n0' && !rulesRead ? '读完，回到工位' : '关闭 ×';
    overlay.innerHTML = `<section class="night-sheet ${type}" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><header><span>${escape(label)}</span>${button('close', closeLabel)}</header><div class="sheet-body"><h2 id="sheet-title" tabindex="-1">${escape(heading)}</h2>${body}</div></section>`;
    q('.night-core').inert = true;
    overlay.hidden = false;
    focus('#sheet-title');
  }

  function closeSheet() {
    const firstRead = section === 'rules' && id === 'n0' && !rulesRead;
    if (firstRead) {
      rulesRead = true;
      void remember({ rulesRead });
    }
    q('.night-overlay').hidden = true;
    q('.night-core').inert = false;
    section = null;
    if (focusBefore) focusBefore.focus({ preventScroll: true });
    else if (firstRead) focus('[data-choice="0"]');
    focusBefore = undefined;
  }

  function tick() {
    const next = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    if (next === remaining) return;
    remaining = next;
    const display = q('[data-clock]');
    if (display) display.textContent = `00:${String(next).padStart(2, '0')}`;
    q('.clock-track i')?.style.setProperty('--remaining', String(next / 10));
    audio.pulse('tick');
    if (!next) { stopClock(); locked = true; emit('timed-out'); }
  }

  function pick(i) {
    if (locked || section || cutaway || selection !== null || (id === 'n3' && phase !== 'live')) return;
    const choice = chapter?.choices[i];
    if (!choice || q(`[data-choice="${i}"]`)?.disabled || (choice.secret && !canRollback(state))) return;
    if (id === 'n3') {
      if (performance.now() >= deadline) return tick();
      if (choice.secret) {
        stopClock(); phase = 'rollback'; remember({ phase }); audio.pulse('static'); render(); focus('input'); return;
      }
      if (choice.signal === 'interrupted' && state.trust <= 0) { phase = 'hesitate'; render({ focusHeading: true }); return; }
      stopClock(); locked = true; emit(choice.signal); return;
    }
    if (splitSignals.has(choice.signal)) {
      locked = true;
      emit(choice.signal);
      return;
    }
    selection = i;
    if (choice.delta) {
      selectionPatch = { ...choice.delta };
      for (const key of ['trust', 'rule_broken']) if (key in selectionPatch) selectionPatch[key] += state[key];
    }
    void remember({ choice: i, ...(selectionPatch ? { patch: selectionPatch } : {}) });
    if (choice.sound) audio.pulse(choice.sound);
    render({ focusHeading: true });
  }

  async function advance() {
    const choice = cutawayChoice ?? chapter?.choices[selection];
    if (!choice || locked) return;
    const signal = cutaway ? 'next' : choice.signal;
    if (!connected(signal)) return;
    locked = true;
    if (cutaway && !selectionPatch) {
      selectionPatch = { ...choice.delta };
      for (const key of ['trust', 'rule_broken']) if (key in selectionPatch) selectionPatch[key] += state[key];
      await remember({ patch: selectionPatch });
    }
    if (selectionPatch) await context.state.patch(selectionPatch);
    emit(signal);
  }

  function action(id, target) {
    if (id === 'close') { closeSheet(); return; }
    if (locked || section) return;
    if (id === 'sound') {
      soundOn = !soundOn; audio.set(soundOn); target.textContent = `声效 · ${soundOn ? '开' : '关'}`;
      void context.preferences.set({ nightSound: soundOn });
    } else if (id === 'music') {
      musicOn = !musicOn;
      target.textContent = `BGM · ${musicOn ? '开' : '关'}`;
      void context.preferences.set({ musicVolume: musicOn ? musicLevel : 0, nightMusicLevel: musicLevel });
    } else if (id === 'prank') {
      prank = !prank; target.textContent = `尾声 · ${prank ? '宵夜' : '惊悚'}`;
      void context.preferences.set({ nightPrank: prank });
    } else if (id === 'begin' && connected('check-in')) {
      locked = true; void context.session.reset().then(() => emit('check-in'));
    } else if (id === 'resume') { locked = true; void context.session.continue(); }
    else if (id === 'home' || id === 'archive') { locked = true; emit(id); }
    else if (id === 'back') { locked = true; void context.navigation.back(); }
    else if (['rules', 'logs', 'usb'].includes(id) && phase !== 'live' && phase !== 'hesitate') openSheet(id, null, target);
    else if (id === 'next') void advance();
    else if (id === 'arm' && phase === 'ready') {
      phase = 'live'; remaining = 10; deadline = performance.now() + 10000;
      render({ focusHeading: true }); audio.pulse('tick'); clock = setInterval(tick, 80);
    }
  }

  const options = { signal: context.lifecycle.signal };
  screen.addEventListener('pointerdown', () => audio.start(), options);
  screen.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    audio.start();
    if (target.dataset.action) action(target.dataset.action, target);
    else if (target.dataset.choice !== undefined) pick(Number(target.dataset.choice));
    else if (!section && target.dataset.record) openSheet('record', endings[target.dataset.record], target);
  }, options);
  screen.addEventListener('submit', (event) => {
    if (!event.target.matches('[data-rollback]')) return;
    event.preventDefault();
    if (locked || section || phase !== 'rollback') return;
    if (q('#phrase').value.trim() !== passphrase) { q('[data-error]').textContent = '指令未识别。请只输入一次正确暗号。'; focus('input'); return; }
    if (canRollback(state) && connected('rolled-back')) { locked = true; emit('rolled-back'); }
  }, options);
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (section) {
      if (key === 'escape') { event.preventDefault(); closeSheet(); }
      if (key === 'tab') { event.preventDefault(); focus('[data-action="close"]'); }
      return;
    }
    if (event.target?.matches?.('input, textarea') || context.root.activeElement?.matches('input')) return;
    if (id === 'n3' && phase === 'live' && event.ctrlKey && key === 'c') { event.preventDefault(); pick(2); }
    else if (chapter && /^[1-4]$/.test(key) && !event.ctrlKey && !event.metaKey) { event.preventDefault(); audio.start(); pick(Number(key) - 1); }
    else if ((chapter || id === 'menu') && key === 'r' && !event.ctrlKey && !event.metaKey && phase !== 'live' && phase !== 'hesitate') openSheet('rules');
  }, options);

  render();
  if (id === 'n0' && !rulesRead) openSheet('rules');
  if (id !== 'menu' && id !== 'archive' && soundOn) audio.start();
  if (cutawayChoice) audio.pulse(cutawayChoice.sound ?? 'static');
  else if (chapter?.tone && selection === null && phase === 'ready') audio.pulse(chapter.tone);
  if (id === 'n1' || id === 'n3') idleTimer = setTimeout(() => stage.classList.add('is-watched'), 8000);
  if (id === 'ed5' && special === 'none') {
    revealTimer = setTimeout(() => {
      special = 'shown'; remember({ special }); openSheet('diagnostic'); audio.pulse('static');
      if (prank) revealTimer = setTimeout(() => { if (section === 'diagnostic') { closeSheet(); openSheet('receipt'); } }, 4000);
    }, 2200);
  }
  return () => { stopClock(); clearTimeout(revealTimer); clearTimeout(idleTimer); audio.stop(); cleanBackdrop(); };
}
