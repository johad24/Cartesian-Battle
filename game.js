/**
 * Cartesian Battle
 * Turn-based math duel: attack with functions, defend with circles.
 *
 * File layout:
 *   0. Audio (background music + sound effects)
 *   1. Config / constants
 *   2. Game state
 *   3. Menu screen wiring
 *   4. Turn / lifecycle helpers
 *   5. Formula parsing (circle vs. function)
 *   6. Collision detection (hit / shield / miss)
 *   7. Rendering (SVG grid, points, shields + cracks)
 */
'use strict';

(function () {
  // ---------------------------------------------------------------------
  // 0. Audio (background music + sound effects)
  // ---------------------------------------------------------------------
  // Place these files inside a "Sonidos" folder next to index.html:
  //   Click.mp3    - any click on the page; also Up/Down/S while typing a formula
  //   Scroll.mp3   - hovering a clickable option, or scrolling a menu/list
  //   Golpe.mp3    - an attack connects with a player
  //   Escudo.mp3   - an attack hits a shield
  //   Endgame.mp3  - the match ends (short stinger, plays once)
  //   Fondo.mp3    - background music while outside a match (menu/config), loops
  //   Battle.mp3   - background music during a match, loops
  //   Victoria.mp3 - plays once when a player wins, replacing all other music
  const SOUND_DIR = 'Sonidos';
  const sfxClick = new Audio(`${SOUND_DIR}/Click.mp3`);
  const sfxScroll = new Audio(`${SOUND_DIR}/Scroll.mp3`);
  const sfxHit = new Audio(`${SOUND_DIR}/Golpe.mp3`);
  const sfxShield = new Audio(`${SOUND_DIR}/Escudo.mp3`);
  const sfxEndgame = new Audio(`${SOUND_DIR}/Endgame.mp3`);
  const music = new Audio(`${SOUND_DIR}/Fondo.mp3`);
  const musicBattle = new Audio(`${SOUND_DIR}/Battle.mp3`);
  const musicVictory = new Audio(`${SOUND_DIR}/Victoria.mp3`);
  music.loop = true;
  musicBattle.loop = true;
  musicVictory.loop = false;

  let musicVolume = 0.5;
  let sfxVolume = 0.7;

  function applyVolumes() {
    [music, musicBattle, musicVictory].forEach((a) => {
      a.volume = musicVolume;
    });
    [sfxClick, sfxScroll, sfxHit, sfxShield, sfxEndgame].forEach((a) => {
      a.volume = sfxVolume;
    });
  }
  applyVolumes();

  /** Plays a one-shot sound effect from the start, respecting the sound-volume slider. */
  function playSfx(audio) {
    if (sfxVolume <= 0) return;
    audio.currentTime = 0;
    audio.play().catch(() => {}); // ignore browser autoplay-block rejections
  }

  let musicStarted = false;
  /** Browsers block audio until a real user gesture happens; call this from inside one. */
  function ensureMusicStarted() {
    if (musicStarted) return;
    musicStarted = true;
    music.play().catch(() => {});
  }

  let musicResumeTimeoutId = null;
  /** Cancels the "resume background music" timer scheduled after Victoria.mp3 finishes. */
  function stopScheduledMusicResume() {
    if (musicResumeTimeoutId) {
      clearTimeout(musicResumeTimeoutId);
      musicResumeTimeoutId = null;
    }
  }

  /**
   * Switches the looping background track (Fondo.mp3 <-> Battle.mp3),
   * pausing whichever one isn't wanted (and Victoria.mp3, if it was still
   * playing) and restarting the chosen one from the beginning.
   */
  function playBackgroundTrack(track) {
    stopScheduledMusicResume();
    [music, musicBattle, musicVictory].forEach((a) => {
      if (a !== track) a.pause();
    });
    track.currentTime = 0;
    if (musicStarted) track.play().catch(() => {});
  }

  // A click anywhere on the page: starts the background music (first time
  // only) and plays the click sound.
  document.addEventListener('click', () => {
    ensureMusicStarted();
    playSfx(sfxClick);
  });

  // Hover feedback for every clickable button in the UI.
  document.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('mouseenter', () => playSfx(sfxScroll));
  });

  // Scrolling inside a scrollable menu/list (history, rules, credits) also
  // gets the scroll sound, throttled so a long scroll doesn't spam it.
  let lastScrollSoundAt = 0;
  function wireScrollSound(el) {
    if (!el) return;
    el.addEventListener('scroll', () => {
      const now = Date.now();
      if (now - lastScrollSoundAt < 250) return;
      lastScrollSoundAt = now;
      playSfx(sfxScroll);
    });
  }
  ['history', 'rules-box', 'credits-body'].forEach((id) => wireScrollSound(document.getElementById(id)));
  document.getElementById('rules-toggle')?.addEventListener('mouseenter', () => playSfx(sfxScroll));

  // ---------------------------------------------------------------------
  // 1. Config / constants
  // ---------------------------------------------------------------------
  const SVG_HEIGHT = 600; // the board's pixel height never changes with board size
  const SHIELD_MAX_HITS = 3; // hits a shield can absorb before breaking
  const SHIELD_MAX_DIAMETER_BASE = 3; // a shield can span at most 3x3 grid squares on the reference (10) board size
  const SHIELD_MAX_PER_PLAYER = 2; // a player can have at most this many shields up at once
  // SHIELD_MAX_DIAMETER/RADIUS scale with the chosen board size (set inside
  // configureBoard) so a shield stays visually consistent no matter how
  // zoomed in/out the plane is - e.g. it looks the same relative size on a
  // 50x20 board as it does on a 20x5 board, instead of always being capped
  // at exactly 3 raw math units regardless of scale.
  let SHIELD_MAX_DIAMETER, SHIELD_MAX_RADIUS;
  const PREVIEW_ARROW_MIN_LEN = 1.5; // math units, live "line preview" length
  const ATTACK_SPEED_PXPS = 600; // every fired shot travels at this same speed (px/s), so draw time scales with distance
  const ATTACK_MIN_MS = 150; // floor so extremely short shots still animate instead of instantly snapping in
  const NS = 'http://www.w3.org/2000/svg';

  // Character sprite sheets: place VA_1..VA_6.png and VR_1..VR_6.png inside
  // an "Imagenes" folder next to index.html.
  //   _1 = estado normal (vidas altas)
  //   _2 = perdió 1 vida (partidas de 3 corazones) o 2 golpes (más de 3)
  //   _3 = última vida (1 corazón restante)
  //   _4 = sin vidas / derrota
  //   _5 = victoria, habiendo llegado a la última vida (imagen 3)
  //   _6 = victoria, sin haber llegado a la última vida (solo 1 o 2)
  const AVATAR_DIR = 'Imagenes';
  const AVATAR_PREFIX = ['VA', 'VR']; // [jugador1 (azul), jugador2 (rojo)]

  // Board geometry is configurable (5x5 / 10x10 / 20x20, picked in the menu).
  // The Y range matches the chosen size exactly, but the X range is made
  // wider (double the size, plus 10) so the board box renders as a wide
  // rectangle instead of a square — same height, more width — making
  // better use of the horizontal space next to the history/side panels.
  // All other values below are derived from the chosen size so gameplay
  // feel (hit tolerance, respawn spacing, curve resolution) stays
  // consistent across sizes.
  let GRID_MIN_X, GRID_MAX_X, GRID_MIN_Y, GRID_MAX_Y, SVG_WIDTH, ORIGIN_X, ORIGIN_Y, SCALE,
    HIT_TOLERANCE, MIN_RESPAWN_DISTANCE, CURVE_SAMPLE_STEP, MAJOR_STEP;

  function configureBoard(size) {
    GRID_MAX_Y = size;
    GRID_MIN_Y = -size;
    GRID_MAX_X = size * 2 + 10;
    GRID_MIN_X = -GRID_MAX_X;
    SCALE = SVG_HEIGHT / (GRID_MAX_Y - GRID_MIN_Y); // px per math unit, driven by the (unchanged) Y range
    SVG_WIDTH = SCALE * (GRID_MAX_X - GRID_MIN_X);
    ORIGIN_X = SVG_WIDTH / 2;
    ORIGIN_Y = SVG_HEIGHT / 2;
    if (dom.graph) {
      dom.graph.setAttribute('viewBox', `0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`);
      document.documentElement.style.setProperty('--board-aspect', String(SVG_WIDTH / SVG_HEIGHT));
    }
    const ratio = size / 10; // 10 is the original/reference board size
    HIT_TOLERANCE = 0.35 * ratio;      // distance (math units) counted as a direct hit
    MIN_RESPAWN_DISTANCE = 5 * ratio;  // min distance from opponent on respawn
    CURVE_SAMPLE_STEP = 0.05 * ratio;  // resolution when sampling y = f(x)
    MAJOR_STEP = size <= 5 ? 1 : size <= 10 ? 5 : 10; // spacing of labeled gridlines
    SHIELD_MAX_DIAMETER = SHIELD_MAX_DIAMETER_BASE * ratio; // scales with board size
    SHIELD_MAX_RADIUS = SHIELD_MAX_DIAMETER / 2;
  }

  // ---------------------------------------------------------------------
  // 2. Game state
  // ---------------------------------------------------------------------
  /** @type {null|object} */
  let state = null;
  let chosenLives = 3;
  let chosenBoardSize = 10;
  let attackToken = 0; // bumped on every new game so a stale in-flight shot animation can't resolve into a restarted game

  const dom = {
    brandHeader: document.getElementById('brand-header'),
    // menus
    mainMenuScreen: document.getElementById('main-menu-screen'),
    configScreen: document.getElementById('config-screen'),
    gameScreen: document.getElementById('game-screen'),
    gotoPlayBtn: document.getElementById('goto-play-btn'),
    gotoRulesBtn: document.getElementById('goto-rules-btn'),
    gotoConfigBtn: document.getElementById('goto-config-btn'),
    gotoCreditsBtn: document.getElementById('goto-credits-btn'),
    backToMenuBtn: document.getElementById('back-to-menu-btn'),
    p1NameInput: document.getElementById('p1-name'),
    p2NameInput: document.getElementById('p2-name'),
    heartsPicker: document.getElementById('hearts-picker'),
    livesValue: document.getElementById('lives-value'),
    timeSlider: document.getElementById('time-slider'),
    timeValue: document.getElementById('time-value'),
    boardSizePicker: document.getElementById('board-size-picker'),
    boardSizeValue: document.getElementById('board-size-value'),
    rulesToggle: document.getElementById('rules-toggle'),
    rulesBox: document.getElementById('rules-box'),
    musicVolumeSlider: document.getElementById('music-volume-slider'),
    soundVolumeSlider: document.getElementById('sound-volume-slider'),
    musicIcon: document.querySelector('.icon-speaker'),
    soundIcon: document.querySelector('.icon-equalizer'),

    // game
    turnBox: document.getElementById('turn-box'),
    turnWho: document.getElementById('turn-who'),
    turnTimer: document.getElementById('turn-timer'),
    historyList: document.getElementById('history-list'),
    historyPanel: document.getElementById('history'),
    graph: document.getElementById('graph'),
    p1Tag: document.getElementById('p1-tag'),
    p2Tag: document.getElementById('p2-tag'),
    formulaInput: document.getElementById('formula-input'),
    validationMsg: document.getElementById('validation-msg'),
    sendBtn: document.getElementById('send-btn'),
    msg: document.getElementById('msg'),
    p1Hearts: document.getElementById('p1-hearts'),
    p2Hearts: document.getElementById('p2-hearts'),
    p1AvatarImg: document.getElementById('p1-avatar-img'),
    p2AvatarImg: document.getElementById('p2-avatar-img'),
    restartBtn: document.getElementById('restart-btn'),
    rulesBtn2: document.getElementById('rules-btn2'),
    menuBtn: document.getElementById('menu-btn'),

    // side panel mirrors (vidas / coordenadas por jugador)
    p1HeartsSide: document.getElementById('p1-hearts-side'),
    p2HeartsSide: document.getElementById('p2-hearts-side'),
    p1CoordsSide: document.getElementById('p1-coords-side'),
    p2CoordsSide: document.getElementById('p2-coords-side'),

    // overlays
    winnerOverlay: document.getElementById('winner-overlay'),
    winnerPhoto: document.getElementById('winner-photo'),
    winnerName: document.getElementById('winner-name'),
    playAgainBtn: document.getElementById('play-again-btn'),
    winnerExitBtn: document.getElementById('winner-exit-btn'),
    rulesOverlay: document.getElementById('rules-overlay'),
    closeRulesBtn: document.getElementById('close-rules-btn'),
    exitConfirmOverlay: document.getElementById('exit-confirm-overlay'),
    cancelExitBtn: document.getElementById('cancel-exit-btn'),
    confirmExitBtn: document.getElementById('confirm-exit-btn'),
    restartConfirmOverlay: document.getElementById('restart-confirm-overlay'),
    cancelRestartBtn: document.getElementById('cancel-restart-btn'),
    confirmRestartBtn: document.getElementById('confirm-restart-btn'),
    creditsOverlay: document.getElementById('credits-overlay'),
    closeCreditsBtn: document.getElementById('close-credits-btn'),
    creditsPhotoBtn: document.getElementById('credits-photo-btn'),
    photoZoomOverlay: document.getElementById('photo-zoom-overlay'),
    closePhotoZoomBtn: document.getElementById('close-photo-zoom-btn'),
    mobileWarningOverlay: document.getElementById('mobile-warning-overlay'),
    mobileWarningContinueBtn: document.getElementById('mobile-warning-continue-btn'),
  };
  configureBoard(10); // sensible default until the player picks a size

  // ---------------------------------------------------------------------
  // Mobile "better on PC" heads-up, shown once on load
  // ---------------------------------------------------------------------
  /**
   * Best-effort phone detection: prefers the modern userAgentData.mobile
   * signal where available, and otherwise falls back to a user-agent
   * keyword check combined with "coarse pointer + small screen" (so a
   * touchscreen laptop with a big display doesn't trigger it).
   */
  function isMobileDevice() {
    try {
      if (navigator.userAgentData && typeof navigator.userAgentData.mobile === 'boolean') {
        return navigator.userAgentData.mobile;
      }
    } catch (e) { /* ignore */ }
    const uaMobile = /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(navigator.userAgent || '');
    const coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) <= 480;
    return uaMobile || (coarsePointer && smallScreen);
  }

  if (dom.mobileWarningOverlay && isMobileDevice()) {
    dom.mobileWarningOverlay.classList.add('show');
  }
  dom.mobileWarningContinueBtn?.addEventListener('click', () => {
    dom.mobileWarningOverlay.classList.remove('show');
  });

  // ---------------------------------------------------------------------
  // 3. Menu screen wiring
  // ---------------------------------------------------------------------
  dom.heartsPicker.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    chosenLives = parseInt(btn.dataset.v, 10);
    [...dom.heartsPicker.children].forEach((b) => {
      const isActive = parseInt(b.dataset.v, 10) <= chosenLives;
      b.classList.toggle('active', isActive);
      const img = b.querySelector('img');
      if (img) img.src = isActive ? 'Iconos/Cor_2.png' : 'Iconos/Cor_1.png';
    });
    dom.livesValue.innerHTML = `${chosenLives} <img class="heart-icon" src="Iconos/Cor_2.png" alt="">`;
  });

  dom.timeSlider.addEventListener('input', () => {
    dom.timeValue.textContent = `${dom.timeSlider.value} s`;
  });

  dom.boardSizePicker.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    chosenBoardSize = parseInt(btn.dataset.v, 10);
    [...dom.boardSizePicker.children].forEach((b) => b.classList.toggle('active', b === btn));
    const xSize = chosenBoardSize * 2 + 10; // matches GRID_MAX_X in configureBoard()
    dom.boardSizeValue.textContent = `${xSize}×${chosenBoardSize}`;
  });

  dom.rulesToggle.addEventListener('click', () => {
    const isHidden = dom.rulesBox.hidden;
    dom.rulesBox.hidden = !isHidden;
    dom.rulesToggle.textContent = isHidden ? 'Ver reglas ▴' : 'Ver reglas ▾';
  });

  /** Sets an icon's data-level (mute/low/high) to match a 0..1 volume value. */
  function setVolumeIconLevel(el, level01) {
    if (!el) return;
    el.dataset.level = level01 <= 0 ? 'mute' : level01 < 0.5 ? 'low' : 'high';
  }

  /** Same as above, plus a quick "kick" bump so the icon visibly reacts to a live slider drag. */
  function reactVolumeIcon(el, level01) {
    if (!el) return;
    setVolumeIconLevel(el, level01);
    el.classList.remove('kick');
    void el.offsetWidth; // force reflow so the animation can restart
    el.classList.add('kick');
  }

  dom.musicVolumeSlider.addEventListener('input', () => {
    musicVolume = parseInt(dom.musicVolumeSlider.value, 10) / 100;
    applyVolumes();
    ensureMusicStarted();
    reactVolumeIcon(dom.musicIcon, musicVolume);
  });

  dom.soundVolumeSlider.addEventListener('input', () => {
    sfxVolume = parseInt(dom.soundVolumeSlider.value, 10) / 100;
    applyVolumes();
    reactVolumeIcon(dom.soundIcon, sfxVolume);
  });

  // Set the icons to match the sliders' starting values right away.
  setVolumeIconLevel(dom.musicIcon, musicVolume);
  setVolumeIconLevel(dom.soundIcon, sfxVolume);

  // ---- Main menu navigation (Jugar / Configuración / Créditos) ----
  dom.gotoPlayBtn.addEventListener('click', () => {
    startGame();
  });

  dom.gotoConfigBtn.addEventListener('click', () => {
    dom.mainMenuScreen.style.display = 'none';
    dom.configScreen.style.display = 'flex';
  });

  dom.backToMenuBtn.addEventListener('click', () => {
    dom.configScreen.style.display = 'none';
    dom.mainMenuScreen.style.display = 'flex';
  });

  dom.gotoRulesBtn.addEventListener('click', () => dom.rulesOverlay.classList.add('show'));
  dom.gotoCreditsBtn.addEventListener('click', () => dom.creditsOverlay.classList.add('show'));
  dom.closeCreditsBtn.addEventListener('click', () => dom.creditsOverlay.classList.remove('show'));
  dom.creditsPhotoBtn.addEventListener('click', () => dom.photoZoomOverlay.classList.add('show'));
  dom.closePhotoZoomBtn.addEventListener('click', () => dom.photoZoomOverlay.classList.remove('show'));

  dom.playAgainBtn.addEventListener('click', () => {
    dom.winnerOverlay.classList.remove('show');
    startGame();
  });

  dom.winnerExitBtn.addEventListener('click', () => {
    dom.winnerOverlay.classList.remove('show');
    playBackgroundTrack(music);
    dom.gameScreen.style.display = 'none';
    dom.configScreen.style.display = 'none';
    dom.brandHeader.style.display = 'block';
    dom.mainMenuScreen.style.display = 'flex';
  });

  // ---- Exit confirmation (in-game "Salir") ----
  dom.menuBtn.addEventListener('click', () => {
    dom.exitConfirmOverlay.classList.add('show');
  });

  dom.cancelExitBtn.addEventListener('click', () => {
    dom.exitConfirmOverlay.classList.remove('show');
  });

  dom.confirmExitBtn.addEventListener('click', () => {
    dom.exitConfirmOverlay.classList.remove('show');
    attackToken++;
    if (state && state.timerId) clearInterval(state.timerId);
    playBackgroundTrack(music);
    dom.gameScreen.style.display = 'none';
    dom.configScreen.style.display = 'none';
    dom.brandHeader.style.display = 'block';
    dom.mainMenuScreen.style.display = 'flex';
  });

  // ---- Restart confirmation (same pattern as "Salir") ----
  dom.restartBtn.addEventListener('click', () => {
    dom.restartConfirmOverlay.classList.add('show');
  });

  dom.cancelRestartBtn.addEventListener('click', () => {
    dom.restartConfirmOverlay.classList.remove('show');
  });

  dom.confirmRestartBtn.addEventListener('click', () => {
    dom.restartConfirmOverlay.classList.remove('show');
    startGame();
  });

  dom.rulesBtn2.addEventListener('click', () => dom.rulesOverlay.classList.add('show'));
  dom.closeRulesBtn.addEventListener('click', () => dom.rulesOverlay.classList.remove('show'));

  dom.sendBtn.addEventListener('click', submitFormula);
  dom.formulaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      submitFormula();
      return;
    }
    // ArrowUp -> insert exponent operator; ArrowDown -> insert square root.
    // These keys don't do anything useful in a single-line input, so it's
    // safe to repurpose them as quick symbol shortcuts.
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      playSfx(sfxClick);
      insertAtCursor(dom.formulaInput, '^');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      playSfx(sfxClick);
      insertAtCursor(dom.formulaInput, '√()', 2);
      return;
    }
    // "m" -> insert "+". Not used by any function/variable name in this
    // game's formula syntax, so it's safe to repurpose as a quick shortcut.
    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      insertAtCursor(dom.formulaInput, '+');
      return;
    }
    // "s" is a real letter used while typing "sin(...)", so it keeps typing
    // normally — it just also gets a click sound alongside it.
    if (e.key === 's' || e.key === 'S') {
      playSfx(sfxClick);
      return;
    }
  });
  dom.formulaInput.addEventListener('input', onFormulaInputChange);

  /**
   * Inserts text at the current caret position of an <input>, replacing any
   * selection, then places the caret `cursorOffset` chars after the start
   * of the inserted text (defaults to right after the inserted text).
   */
  function insertAtCursor(input, text, cursorOffset) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const val = input.value;
    input.value = val.slice(0, start) + text + val.slice(end);
    const pos = start + (cursorOffset !== undefined ? cursorOffset : text.length);
    input.focus();
    input.setSelectionRange(pos, pos);
    // Let the live preview / validation logic react to the change too.
    onFormulaInputChange();
  }

  // ---------------------------------------------------------------------
  // 4. Turn / lifecycle helpers
  // ---------------------------------------------------------------------
  function dist(a, b) {
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  }

  function randPoint(avoid) {
    let p;
    let tries = 0;
    // keep a margin from the outer edge of the board, scaled to its size,
    // independently for each axis since the board is wider than it is tall
    const marginX = Math.max(1, Math.round(GRID_MAX_X * 0.2));
    const marginY = Math.max(1, Math.round(GRID_MAX_Y * 0.2));
    const rangeX = GRID_MAX_X - marginX;
    const rangeY = GRID_MAX_Y - marginY;
    do {
      p = { x: Math.round(Math.random() * 2 * rangeX - rangeX), y: Math.round(Math.random() * 2 * rangeY - rangeY) };
      tries++;
    } while (avoid && dist(p, avoid) < MIN_RESPAWN_DISTANCE && tries < 60);
    return p;
  }

  function startGame() {
    configureBoard(chosenBoardSize);
    attackToken++;
    playBackgroundTrack(musicBattle);

    const p1name = dom.p1NameInput.value.trim() || 'Jugador 1';
    const p2name = dom.p2NameInput.value.trim() || 'Jugador 2';
    const lives = chosenLives;
    const turnTime = parseInt(dom.timeSlider.value, 10);

    const p1point = randPoint(null);
    const p2point = randPoint(p1point);

    state = {
      names: [p1name, p2name],
      lives: [lives, lives],
      maxLives: lives,
      points: [p1point, p2point],
      shields: [[], []], // per player: array of { cx, cy, r, hits }, oldest first, capped at SHIELD_MAX_PER_PLAYER
      lastAttacks: [null, null], // [{pts}|null, {pts}|null] - each player's most recently fired shot, drawn on the board until *that* player fires again
      turn: 0, // 0 = player 1, 1 = player 2
      turnTime,
      timeLeft: turnTime,
      timerId: null,
      over: false,
    };

    dom.brandHeader.style.display = 'none';
    dom.mainMenuScreen.style.display = 'none';
    dom.configScreen.style.display = 'none';
    dom.gameScreen.style.display = 'flex';
    dom.p1Tag.textContent = p1name.toUpperCase();
    dom.p2Tag.textContent = p2name.toUpperCase();
    dom.historyList.innerHTML = '';
    dom.msg.textContent = '';
    dom.formulaInput.value = '';
    dom.winnerOverlay.classList.remove('show');

    renderHearts();
    renderTurnUI();
    drawGraph();
    startTimer();
  }

  function renderHearts() {
    const build = (playerIdx) => {
      const filled = state.lives[playerIdx];
      const empty = state.maxLives - filled;
      const cls = playerIdx === 0 ? 'p1' : 'p2';
      return (
        `<span class="filled ${cls}">${'❤'.repeat(filled)}</span>` +
        `<span class="empty">${'♡'.repeat(empty)}</span>`
      );
    };
    dom.p1Hearts.innerHTML = build(0);
    dom.p2Hearts.innerHTML = build(1);
    dom.p1HeartsSide.innerHTML = build(0);
    dom.p2HeartsSide.innerHTML = build(1);
    renderAvatars();
  }

  /** Mirrors each player's current (x, y) point into the right-side panel. */
  function renderCoords() {
    if (!state) return;
    const fmt = (p) => `(${p.x}, ${p.y})`;
    dom.p1CoordsSide.textContent = fmt(state.points[0]);
    dom.p2CoordsSide.textContent = fmt(state.points[1]);
  }

  /**
   * Maps a player's current lives to a sprite number (1-4) following the
   * naming scheme: 1=normal, 2=perdió vida(s), 3=última vida, 4=derrota.
   */
  function avatarStateFor(lives, maxLives) {
    if (lives <= 0) return 4;
    if (lives === 1) return 3;
    const hitsTaken = maxLives - lives;
    const threshold = maxLives <= 3 ? 1 : 2; // 3-corazones: 1 golpe basta; más: 2 golpes
    return hitsTaken >= threshold ? 2 : 1;
  }

  function setAvatarSprite(playerIdx, n) {
    const img = playerIdx === 0 ? dom.p1AvatarImg : dom.p2AvatarImg;
    img.src = `${AVATAR_DIR}/${AVATAR_PREFIX[playerIdx]}_${n}.png`;
  }

  function renderAvatars() {
    if (!state) return;
    setAvatarSprite(0, avatarStateFor(state.lives[0], state.maxLives));
    setAvatarSprite(1, avatarStateFor(state.lives[1], state.maxLives));
  }

  function renderTurnUI() {
    dom.turnBox.className = `turn-box ${state.turn === 0 ? 'p1' : 'p2'}`;
    dom.turnWho.textContent = `${state.names[state.turn].toUpperCase()} (${state.turn === 0 ? 'AZUL' : 'ROJO'})`;
    dom.turnTimer.textContent = state.timeLeft;
    dom.formulaInput.className = state.turn === 0 ? 'p1-turn' : 'p2-turn';
    dom.formulaInput.disabled = false;
    dom.formulaInput.value = '';
    clearValidationError();
    clearPreview();
    dom.formulaInput.focus();
  }

  function startTimer() {
    if (state.timerId) clearInterval(state.timerId);
    state.timeLeft = state.turnTime;
    dom.turnTimer.textContent = state.timeLeft;
    state.timerId = setInterval(() => {
      state.timeLeft--;
      dom.turnTimer.textContent = state.timeLeft;
      if (state.timeLeft <= 0) {
        addHistory(state.turn, '(sin jugar)', 'err', '¡TIEMPO!');
        endTurn();
      }
    }, 1000);
  }

  function endTurn() {
    if (state.over) return;
    state.turn = 1 - state.turn;
    renderTurnUI();
    startTimer();
  }

  function finishGame(winnerIdx) {
    state.over = true;
    if (state.timerId) clearInterval(state.timerId);
    playSfx(sfxEndgame);

    // Loser is already on sprite 4 (0 lives) via renderHearts(). The winner
    // swaps from their normal progression (1/2/3) to a victory pose:
    // 5 = ganó habiendo llegado a la última vida, 6 = ganó sin llegar a ella.
    const winnerWasOnLastLife = avatarStateFor(state.lives[winnerIdx], state.maxLives) === 3;
    setAvatarSprite(winnerIdx, winnerWasOnLastLife ? 5 : 6);

    const winnerImg = winnerIdx === 0 ? dom.p1AvatarImg : dom.p2AvatarImg;
    dom.winnerPhoto.src = winnerImg.src;
    dom.winnerPhoto.alt = `${state.names[winnerIdx]} - victoria`;

    dom.winnerName.textContent = `${state.names[winnerIdx]} gana 🏆`;
    dom.winnerOverlay.classList.add('show');

    // Music: the match track stops, Victoria.mp3 plays once, then after a
    // 5s pause the regular out-of-match music picks back up.
    stopScheduledMusicResume();
    music.pause();
    musicBattle.pause();
    musicVictory.currentTime = 0;
    if (musicStarted) musicVictory.play().catch(() => {});
    musicVictory.onended = () => {
      musicResumeTimeoutId = setTimeout(() => {
        playBackgroundTrack(music);
      }, 5000);
    };
  }

  function addHistory(playerIdx, formula, cls, label) {
    const div = document.createElement('div');
    div.className = `entry ${playerIdx === 0 ? 'p1' : 'p2'}`;
    div.innerHTML =
      `<span class="tag">${playerIdx === 0 ? 'J1' : 'J2'}:</span> ${escapeHtml(formula)}` +
      `<br><span class="result ${cls}">${label}</span>`;
    dom.historyList.appendChild(div);
    dom.historyPanel.scrollTop = dom.historyPanel.scrollHeight;
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  // ---------------------------------------------------------------------
  // 5. Formula parsing
  // ---------------------------------------------------------------------

  /**
   * Parses circle formulas like "(x-2)^2+(y+1)^2=9" or "x^2+y^2=16".
   * @returns {{cx:number, cy:number, r:number}|null}
   */
  function tryParseCircle(raw) {
    const re = /\(?\s*x\s*([+-]\s*\d+(?:\.\d+)?)?\s*\)?\s*\^?\*{0,2}\s*2\s*\+\s*\(?\s*y\s*([+-]\s*\d+(?:\.\d+)?)?\s*\)?\s*\^?\*{0,2}\s*2\s*=\s*(\d+(?:\.\d+)?)\s*$/i;
    const m = raw.replace(/\s+/g, ' ').trim().match(re);
    if (!m) return null;

    const gx = m[1] ? parseFloat(m[1].replace(/\s+/g, '')) : 0;
    const gy = m[2] ? parseFloat(m[2].replace(/\s+/g, '')) : 0;
    const r2 = parseFloat(m[3]);
    if (r2 <= 0) return null;

    return { cx: -gx, cy: -gy, r: Math.sqrt(r2) };
  }

  /**
   * Parses function formulas like "y = 2x + 1" or "y = sin(x)".
   * @returns {(function(number):number)|null}
   */
  function tryParseFunction(raw) {
    const m = raw.trim().match(/^y\s*=\s*(.+)$/i);
    if (!m) return null;

    let expr = m[1];
    expr = expr.replace(/√/g, 'sqrt'); // the ↓ shortcut inserts "√(...)"
    expr = expr.replace(/\^/g, '**');
    // implicit multiplication: "2x" -> "2*x", "3(x+1)" -> "3*(x+1)", "x(x+1)" -> "x*(x+1)"
    expr = expr.replace(/(\d)(\s*)(x|\()/gi, '$1*$3');
    expr = expr.replace(/(\))(\s*)(\d|x|\()/gi, '$1*$3');
    expr = expr.replace(/(x)(\s*)(\()/gi, '$1*$3');

    try {
      const fn = new Function('x', `with (Math) { return (${expr}); }`);
      const testVal = fn(1);
      if (typeof testVal !== 'number') return null;
      return fn;
    } catch (e) {
      return null;
    }
  }

  /**
   * Checks whether fn behaves like a straight line (y = mx + b) by sampling
   * a few points and verifying the slope is constant. Returns the slope, or
   * null if fn isn't a line (or breaks) at those samples.
   */
  function isLinearFn(fn) {
    try {
      const xs = [-2, -1, 0, 1, 2];
      const ys = xs.map((x) => fn(x));
      if (ys.some((y) => typeof y !== 'number' || !isFinite(y))) return null;
      const slopes = [];
      for (let i = 1; i < xs.length; i++) slopes.push((ys[i] - ys[i - 1]) / (xs[i] - xs[i - 1]));
      const m = slopes[0];
      const consistent = slopes.every((s) => Math.abs(s - m) < 1e-6);
      return consistent ? m : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Samples fn starting at the attacker's own point and traveling toward
   * the board edge on the rival's side (so the shot always "departs" from
   * the shooter and heads in their direction). Sampling stops early if the
   * function becomes undefined/asymptotic, so the line just fades out there.
   */
  function computeAttackPath(fn, fromP, toP) {
    const edgeX = toP.x >= fromP.x ? GRID_MAX_X : GRID_MIN_X;
    const span = Math.max(Math.abs(edgeX - fromP.x), CURVE_SAMPLE_STEP);
    const steps = Math.max(30, Math.round(span / CURVE_SAMPLE_STEP));
    const pts = [];
    let started = false;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = fromP.x + (edgeX - fromP.x) * t;
      let y;
      try {
        y = fn(x);
      } catch (e) {
        y = NaN;
      }
      const valid = typeof y === 'number' && isFinite(y) && Math.abs(y) <= GRID_MAX_Y * 3;
      if (!valid) {
        // Once the curve has actually started drawing, hitting an
        // undefined/asymptotic patch means it's done - stop here so it
        // fades out naturally. But if it hasn't started yet (e.g. y =
        // sqrt(x) with the shooter sitting at a negative x), this is just
        // the domain not having kicked in yet - keep sampling forward
        // instead of giving up with an empty path.
        if (started) break;
        continue;
      }
      started = true;
      pts.push({ x, y });
    }
    return pts;
  }

  // ---------------------------------------------------------------------
  // 6. Collision detection
  // ---------------------------------------------------------------------
  /**
   * Walks the sampled path in order (i.e. in the order it will be drawn,
   * starting at the attacker) and returns the index of the first point that
   * collides with the rival's shield or the rival's point — whichever comes
   * first along the path. Returns null if the shot never connects (a miss).
   */
  function findFirstCollision(pts, enemyPoint, enemyShields) {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (enemyShields) {
        for (const sh of enemyShields) {
          const ds = Math.sqrt((p.x - sh.cx) ** 2 + (p.y - sh.cy) ** 2);
          if (ds <= sh.r || Math.abs(ds - sh.r) <= HIT_TOLERANCE * 2) {
            return { index: i, type: 'shield', shield: sh };
          }
        }
      }
      const de = Math.sqrt((p.x - enemyPoint.x) ** 2 + (p.y - enemyPoint.y) ** 2);
      if (de <= HIT_TOLERANCE) {
        return { index: i, type: 'hit' };
      }
    }
    return null;
  }

  /**
   * Enforces the two shield rules: it can't be bigger than SHIELD_MAX_DIAMETER
   * grid squares (which scales with the chosen board size), and it can't
   * enclose the rival's point (no trapping the opponent inside a shield).
   * Returns {ok:true} or {ok:false, reason}.
   */
  function validateCircleConstraints(circle) {
    if (circle.r <= 0) {
      return { ok: false, reason: 'El radio del escudo debe ser mayor que 0.' };
    }
    if (circle.r * 2 > SHIELD_MAX_DIAMETER + 1e-9) {
      const d = Math.round(SHIELD_MAX_DIAMETER * 10) / 10;
      return { ok: false, reason: `El escudo no puede medir más de ${d}×${d} cuadros.` };
    }
    const rival = state.points[1 - state.turn];
    const distRival = Math.sqrt((circle.cx - rival.x) ** 2 + (circle.cy - rival.y) ** 2);
    if (distRival < circle.r) {
      return { ok: false, reason: 'El escudo no puede encerrar al rival dentro de él.' };
    }
    return { ok: true };
  }

  function showValidationError(text) {
    dom.validationMsg.textContent = text;
    dom.formulaInput.classList.add('input-invalid');
    dom.sendBtn.disabled = true;
  }

  function clearValidationError() {
    dom.validationMsg.textContent = '';
    dom.formulaInput.classList.remove('input-invalid');
    dom.sendBtn.disabled = false;
  }

  /** Runs shield validation against the current input; returns true if it's fine to submit. */
  function checkFormulaValidity() {
    if (!state || state.over) return true;
    const raw = dom.formulaInput.value.trim();
    if (!raw) {
      clearValidationError();
      return true;
    }
    const circle = tryParseCircle(raw);
    if (circle) {
      const check = validateCircleConstraints(circle);
      if (!check.ok) {
        showValidationError(check.reason);
        return false;
      }
    }
    clearValidationError();
    return true;
  }

  function clearPreview() {
    const existing = dom.graph.querySelector('#preview-arrow');
    if (existing) existing.remove();
  }

  /** While typing, if the formula is a straight line, shows a thin dashed arrow from the player's own point pointing toward where it will travel. */
  function updatePreview() {
    clearPreview();
    if (!state || state.over) return;
    const raw = dom.formulaInput.value.trim();
    if (!raw) return;

    const fn = tryParseFunction(raw);
    if (!fn) return;
    const slope = isLinearFn(fn);
    if (slope === null) return;

    const me = state.points[state.turn];
    const enemy = state.points[1 - state.turn];
    const dir = enemy.x >= me.x ? 1 : -1;
    const len = Math.max(PREVIEW_ARROW_MIN_LEN, GRID_MAX_X * 0.25);
    const dx = (dir * len) / Math.sqrt(1 + slope * slope);
    const dy = slope * dx;

    const g = document.createElementNS(NS, 'g');
    g.setAttribute('id', 'preview-arrow');
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', toSvgX(me.x));
    line.setAttribute('y1', toSvgY(me.y));
    line.setAttribute('x2', toSvgX(me.x + dx));
    line.setAttribute('y2', toSvgY(me.y + dy));
    line.setAttribute('stroke', '#999');
    line.setAttribute('stroke-width', 1);
    line.setAttribute('stroke-dasharray', '4 3');
    line.setAttribute('opacity', '0.8');
    line.setAttribute('marker-end', 'url(#arrow-preview)');
    g.appendChild(line);
    dom.graph.appendChild(g);
  }

  function onFormulaInputChange() {
    checkFormulaValidity();
    updatePreview();
  }

  function submitFormula() {
    if (!state || state.over || dom.sendBtn.disabled) return;
    const raw = dom.formulaInput.value.trim();
    if (!raw) {
      dom.msg.textContent = 'Escribe una fórmula primero.';
      dom.msg.className = 'msg err';
      return;
    }

    const attacker = state.turn;
    const defender = 1 - state.turn;

    // This player is acting again: their previous line (if any) disappears
    // now, right as they take their new turn — not before, and not because
    // the rival moved.
    if (state.lastAttacks[attacker]) {
      state.lastAttacks[attacker] = null;
      drawGraph();
    }

    // Circle formula -> add a new shield for the attacker (blocked if it
    // breaks the size limit or would enclose the rival's point). Up to
    // SHIELD_MAX_PER_PLAYER can be active; a new one past that cap bumps
    // off the oldest.
    const circle = tryParseCircle(raw);
    if (circle) {
      const check = validateCircleConstraints(circle);
      if (!check.ok) {
        showValidationError(check.reason);
        return;
      }
      const myShields = state.shields[attacker];
      myShields.push({
        cx: circle.cx,
        cy: circle.cy,
        r: circle.r,
        hits: SHIELD_MAX_HITS,
      });
      // Max SHIELD_MAX_PER_PLAYER shields up at once: adding a new one past
      // that cap pops the oldest one off first (FIFO).
      let replacedOld = false;
      while (myShields.length > SHIELD_MAX_PER_PLAYER) {
        myShields.shift();
        replacedOld = true;
      }
      addHistory(attacker, raw, 'shield', replacedOld ? 'ESCUDO CREADO (el más antiguo desapareció)' : 'ESCUDO CREADO');
      dom.msg.textContent = '';
      clearValidationError();
      afterMove();
      return;
    }

    // Function formula -> attack
    const fn = tryParseFunction(raw);
    if (!fn) {
      dom.msg.textContent = 'Fórmula no reconocida. Usa "y = ..." o "(x-a)²+(y-b)²=r²".';
      dom.msg.className = 'msg err';
      addHistory(attacker, raw, 'err', 'FÓRMULA INVÁLIDA');
      clearValidationError();
      afterMove();
      return;
    }

    // The shot is now "in flight": stop the turn clock (it resumes for the
    // next player once the animation finishes) and lock the controls so
    // nothing else can be submitted mid-draw.
    if (state.timerId) clearInterval(state.timerId);
    clearPreview();
    clearValidationError();
    dom.msg.textContent = '';
    dom.formulaInput.disabled = true;
    dom.sendBtn.disabled = true;

    const enemyPoint = state.points[defender];
    const enemyShields = state.shields[defender];
    const fullPath = computeAttackPath(fn, state.points[attacker], enemyPoint);
    const collision = findFirstCollision(fullPath, enemyPoint, enemyShields);
    // If it collides, the line only gets drawn up to that point (it stops
    // exactly where it lands). If it never collides, it draws all the way
    // to the edge of the board, i.e. a clean miss.
    const drawnPath = collision ? fullPath.slice(0, collision.index + 1) : fullPath;

    animateAttackLine(drawnPath, attacker, () => {
      resolveAttack(attacker, defender, raw, collision);
    });
  }

  /**
   * Draws `pts` growing in from the attacker's point, always traveling at
   * ATTACK_SPEED_PXPS regardless of the path's length — so a short shot and
   * a long shot both feel equally fast, instead of taking the same fixed
   * time no matter the distance. Nothing about the game state changes while
   * this runs — onComplete fires only once the line has finished drawing
   * (which is also the instant it reaches whatever it hit, since the path
   * was already trimmed to stop there).
   */
  function animateAttackLine(pts, attackerIdx, onComplete) {
    if (pts.length < 2) {
      onComplete();
      return;
    }
    const svg = dom.graph;
    const color = attackerIdx === 0 ? 'var(--blue)' : 'var(--red)';
    const svgPts = pts.map((p) => ({ x: toSvgX(p.x), y: toSvgY(p.y) }));
    const d = svgPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

    let total = 0;
    for (let i = 1; i < svgPts.length; i++) {
      total += Math.hypot(svgPts[i].x - svgPts[i - 1].x, svgPts[i].y - svgPts[i - 1].y);
    }
    if (total <= 0) total = 1;
    const drawMs = Math.max(ATTACK_MIN_MS, (total / ATTACK_SPEED_PXPS) * 1000);

    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', 2.5);
    path.setAttribute('stroke-linecap', 'round');
    path.style.strokeDasharray = String(total);
    path.style.strokeDashoffset = String(total);
    svg.appendChild(path);

    // Double rAF so the browser paints the "hidden" starting state before
    // the transition to 0 kicks in — otherwise it can just snap to drawn.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        path.style.transition = `stroke-dashoffset ${drawMs}ms linear`;
        path.style.strokeDashoffset = '0';
      });
    });

    const myToken = attackToken;
    setTimeout(() => {
      if (myToken !== attackToken || !state) return; // game was restarted/exited mid-flight
      state.lastAttacks[attackerIdx] = { pts };
      onComplete();
    }, drawMs);
  }

  /** Applies the actual game-state consequences of a shot, once its draw-in animation has finished. */
  function resolveAttack(attacker, defender, raw, collision) {
    if (collision && collision.type === 'shield' && collision.shield) {
      playSfx(sfxShield);
      const sh = collision.shield;
      sh.hits--;
      const damageTaken = SHIELD_MAX_HITS - sh.hits;
      let label = `ESCUDO AGRIETADO (${damageTaken}/${SHIELD_MAX_HITS})`;
      if (sh.hits <= 0) {
        const list = state.shields[defender];
        const idx = list.indexOf(sh);
        if (idx !== -1) list.splice(idx, 1);
        label = 'ESCUDO DESTRUIDO';
      }
      addHistory(attacker, raw, 'shield', label);
    } else if (collision && collision.type === 'hit') {
      playSfx(sfxHit);
      state.lives[defender]--;
      renderHearts();
      if (state.lives[defender] <= 0) {
        addHistory(attacker, raw, 'hit', '¡IMPACTO FINAL!');
        dom.formulaInput.disabled = false;
        finishGame(attacker);
        return;
      }
      addHistory(attacker, raw, 'hit', 'IMPACTO!');
      state.points[defender] = randPoint(state.points[attacker]);
      state.shields[defender] = [];
    } else {
      addHistory(attacker, raw, 'miss', 'FALLÓ');
    }

    dom.msg.textContent = '';
    dom.formulaInput.disabled = false;
    afterMove();
  }

  function afterMove() {
    drawGraph();
    endTurn();
  }

  // ---------------------------------------------------------------------
  // 7. Rendering
  // ---------------------------------------------------------------------
  function toSvgX(x) {
    return ORIGIN_X + x * SCALE;
  }
  function toSvgY(y) {
    return ORIGIN_Y - y * SCALE;
  }

  /** Adds <marker> arrowhead defs (used by both the fired-shot line and the live typing preview). */
  function addArrowMarkers(svg) {
    const defs = document.createElementNS(NS, 'defs');
    [
      ['arrow-p1', 'var(--blue)'],
      ['arrow-p2', 'var(--red)'],
      ['arrow-preview', '#999'],
    ].forEach(([id, color]) => {
      const marker = document.createElementNS(NS, 'marker');
      marker.setAttribute('id', id);
      marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '8');
      marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '6');
      marker.setAttribute('markerHeight', '6');
      marker.setAttribute('orient', 'auto-start-reverse');
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
      path.setAttribute('fill', color);
      marker.appendChild(path);
      defs.appendChild(marker);
    });
    svg.appendChild(defs);
  }

  /** Draws each player's most recently fired shot that's still "standing": the curve segment from their point toward the rival, with an arrowhead. Each one stays until that same player fires again. */
  function drawLastAttack(svg) {
    state.lastAttacks.forEach((attack, playerIdx) => {
      if (!attack || attack.pts.length < 2) return;
      const color = playerIdx === 0 ? 'var(--blue)' : 'var(--red)';
      const d = attack.pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toSvgX(p.x)} ${toSvgY(p.y)}`).join(' ');
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', 2.5);
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('opacity', '0.85');
      path.setAttribute('marker-end', `url(#${playerIdx === 0 ? 'arrow-p1' : 'arrow-p2'})`);
      svg.appendChild(path);
    });
  }

  function drawGrid(svg) {
    // Vertical lines (one per integer x), spanning the full board height.
    for (let i = GRID_MIN_X; i <= GRID_MAX_X; i++) {
      const isAxis = i === 0;
      const isMajor = i % MAJOR_STEP === 0;
      const strokeColor = isAxis ? '#1c1c1c' : isMajor ? '#c9c4b4' : '#e7e3d6';
      const strokeWidth = isAxis ? 2 : 1;

      const vLine = document.createElementNS(NS, 'line');
      vLine.setAttribute('x1', toSvgX(i));
      vLine.setAttribute('y1', 0);
      vLine.setAttribute('x2', toSvgX(i));
      vLine.setAttribute('y2', SVG_HEIGHT);
      vLine.setAttribute('stroke', strokeColor);
      vLine.setAttribute('stroke-width', strokeWidth);
      svg.appendChild(vLine);
    }

    // Horizontal lines (one per integer y), spanning the full board width.
    for (let i = GRID_MIN_Y; i <= GRID_MAX_Y; i++) {
      const isAxis = i === 0;
      const isMajor = i % MAJOR_STEP === 0;
      const strokeColor = isAxis ? '#1c1c1c' : isMajor ? '#c9c4b4' : '#e7e3d6';
      const strokeWidth = isAxis ? 2 : 1;

      const hLine = document.createElementNS(NS, 'line');
      hLine.setAttribute('x1', 0);
      hLine.setAttribute('y1', toSvgY(i));
      hLine.setAttribute('x2', SVG_WIDTH);
      hLine.setAttribute('y2', toSvgY(i));
      hLine.setAttribute('stroke', strokeColor);
      hLine.setAttribute('stroke-width', strokeWidth);
      svg.appendChild(hLine);
    }
  }

  function drawShields(svg) {
    state.shields.forEach((shieldList, idx) => {
      const color = idx === 0 ? 'var(--blue)' : 'var(--red)';
      shieldList.forEach((sh) => {
        // Full, solid color when fresh; fades toward transparent with each
        // hit absorbed, until it disappears entirely on the 3rd hit.
        const opacity = sh.hits / SHIELD_MAX_HITS;

        const circle = document.createElementNS(NS, 'circle');
        circle.setAttribute('cx', toSvgX(sh.cx));
        circle.setAttribute('cy', toSvgY(sh.cy));
        circle.setAttribute('r', sh.r * SCALE);
        circle.setAttribute('fill', color);
        circle.setAttribute('fill-opacity', opacity * 0.55);
        circle.setAttribute('stroke', color);
        circle.setAttribute('stroke-width', 2);
        circle.setAttribute('stroke-opacity', opacity);
        svg.appendChild(circle);
      });
    });
  }

  function drawPoints(svg) {
    state.points.forEach((p, idx) => {
      const circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('cx', toSvgX(p.x));
      circle.setAttribute('cy', toSvgY(p.y));
      circle.setAttribute('r', 8);
      circle.setAttribute('fill', idx === 0 ? 'var(--blue)' : 'var(--red)');
      circle.setAttribute('stroke', '#fff');
      circle.setAttribute('stroke-width', 2);
      svg.appendChild(circle);
    });
  }

  function drawGraph() {
    const svg = dom.graph;
    svg.innerHTML = '';
    addArrowMarkers(svg);
    drawGrid(svg);
    drawShields(svg);
    drawLastAttack(svg);
    drawPoints(svg);
    renderCoords();
  }
})();
