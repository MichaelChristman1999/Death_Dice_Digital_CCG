// ─── Phase Manager ────────────────────────────────────────────────────────────
// Flow: Roll-Off -> Order (one round) -> Chaos (until winner)

const PhaseManager = (() => {
  const STEPS = {
    ROLLOFF:    'rolloff',    // pre-game: determine first player
    AWAIT_ROLL: 'await_roll', // start of a turn: waiting for dice
    MAIN:       'main',       // active turn: can deploy, attack, shop
    ENDED:      'ended',      // game over
  };

  let _step = STEPS.ROLLOFF;
  let _rolloffDone = { p1: false, p2: false };
  let _rolloffHadTie = false;
  let _qualifiesForCaptainSetup = false;
  let _etiquetteRoundDone = { p1: false, p2: false };

  function _setStep(step) {
    _step = step;
    GameState.setPhaseStep?.(step);
  }

  // ── Start ──────────────────────────────────────────────────────────────────
  function start() {
    _setStep(STEPS.ROLLOFF);
    _rolloffDone = { p1: false, p2: false };
    _rolloffHadTie = false;
    _qualifiesForCaptainSetup = false;
    _etiquetteRoundDone = { p1: false, p2: false };
    GameState.setPhase('rolloff');
    RollEngine.setRequired(null);
    _showRolloffOverlay();
    _updateUI();
  }

  function resumeFromState() {
    const savedStep = GameState.getPhaseStep?.() ?? STEPS.AWAIT_ROLL;
    const isKnownStep = Object.values(STEPS).includes(savedStep);
    _setStep(isKnownStep ? savedStep : STEPS.AWAIT_ROLL);

    const rolls = GameState.getRolloffRolls();
    _rolloffDone = { p1: rolls.p1 != null, p2: rolls.p2 != null };
    _rolloffHadTie = false;
    _etiquetteRoundDone = { p1: false, p2: false };

    if (_step === STEPS.ROLLOFF) {
      _showRolloffOverlay();
    } else {
      document.getElementById('overlay-rolloff')?.classList.add('hidden');
      _updateUI();
      if (_step === STEPS.AWAIT_ROLL) _startAutoRoll();
      if (_step === STEPS.ENDED) _checkWinCondition();
    }
  }

  // ── Roll-Off ───────────────────────────────────────────────────────────────
  function _showRolloffOverlay() {
    const overlay = document.getElementById('overlay-rolloff');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    _updateRolloffResult('');
    _updateRolloffUI();
    AdventureMode?.onRolloffShown?.();
  }

  function handleRolloffRoll(playerId) {
    if (_step !== STEPS.ROLLOFF) return;
    if (_rolloffDone[playerId]) return;
    if (!_rolloffDone.p1 && !_rolloffDone.p2) _updateRolloffResult('');

    if (typeof SoundManager !== 'undefined') SoundManager.play?.('diceRoll');
    const roll = RollEngine.rollDie();
    GameState.setRolloffRoll(playerId, roll);
    _rolloffDone[playerId] = true;
    _updateRolloffUI();
    AdventureMode?.onRolloffUpdate?.();

    // Both players have rolled
    if (_rolloffDone.p1 && _rolloffDone.p2) {
      const rolls = GameState.getRolloffRolls();
      if (rolls.p1 === rolls.p2) {
        _rolloffHadTie = true;
        _updateRolloffResult("It's a tie! Roll again!", 'tie');
        setTimeout(() => {
          _rolloffDone = { p1: false, p2: false };
          GameState.setRolloffRoll('p1', null);
          GameState.setRolloffRoll('p2', null);
          _updateRolloffUI();
          AdventureMode?.onRolloffUpdate?.();
        }, 1200);
        return;
      }

      const winner = rolls.p1 >= rolls.p2 ? 'p1' : 'p2';
      GameState.setFirstPlayer(winner);
      GameState.setMana(rolls.p1, 'p1');
      GameState.setMana(rolls.p2, 'p2');

      // TASK 1: Captain setup ONLY occurs if there was a tie during Rolloff
      _qualifiesForCaptainSetup = _rolloffHadTie;

      // TASK 6: Low rolloff (1-2) grants +1 extra free draw from Draw Pile
      if ((rolls.p1 ?? 0) <= 2) {
        GameState.addFreeDrawPileUses?.('p1', 1);
        showToast(`${GameState.getPlayerLabel('p1')} rolled low (1-2): gained an extra free card draw!`, 'info');
      }
      if ((rolls.p2 ?? 0) <= 2) {
        GameState.addFreeDrawPileUses?.('p2', 1);
        showToast(`${GameState.getPlayerLabel('p2')} rolled low (1-2): gained an extra free card draw!`, 'info');
      }

      const winnerLabel = GameState.getPlayerLabel(winner);
      _updateRolloffResult(`${winnerLabel} goes first!`, 'winner');

      setTimeout(() => {
        document.getElementById('overlay-rolloff')?.classList.add('hidden');
        _beginEtiquette();
      }, 1800);
    }
  }

  function _updateRolloffUI() {
    const rolls = GameState.getRolloffRolls();
    const el = document.getElementById('overlay-rolloff');
    if (!el) return;

    const p1Roll = el.querySelector('#rolloff-p1-roll');
    const p2Roll = el.querySelector('#rolloff-p2-roll');
    const p1Btn  = el.querySelector('#btn-rolloff-p1');
    const p2Btn  = el.querySelector('#btn-rolloff-p2');

    if (p1Roll) p1Roll.textContent = rolls.p1 ?? '?';
    if (p2Roll) p2Roll.textContent = rolls.p2 ?? '?';
    if (p1Btn)  p1Btn.disabled = _rolloffDone.p1 || (AdventureMode?.isCpuPlayer?.('p1') ?? false);
    if (p2Btn)  p2Btn.disabled = _rolloffDone.p2 || (AdventureMode?.isCpuPlayer?.('p2') ?? false);
  }

  function _updateRolloffResult(msg, tone = '') {
    const el = document.getElementById('rolloff-result');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('tie', tone === 'tie');
  }

  function _beginEtiquette() {
    GameState.setPhase('etiquette');
    _setStep(STEPS.MAIN);
    _etiquetteRoundDone = { p1: false, p2: false };

    // TASK 1: If rolled off with a tie, assign starting hero to captain slot
    if (_qualifiesForCaptainSetup) {
      const p1Setup = GameState.deploySetupCaptain?.('p1');
      const p2Setup = GameState.deploySetupCaptain?.('p2');
      if (p1Setup?.ok || p2Setup?.ok) {
        showToast('Rolloff tie bonus: starting heroes moved to captain slots.', 'info');
      }
      _qualifiesForCaptainSetup = false;
    }

    showToast('Order Phase begins. Deploy heroes and use the shop.', 'phase');
    _updateUI();
    if (typeof renderBoard === 'function') renderBoard();
    if (typeof renderHand === 'function') renderHand();
    if (typeof PixiBoard !== 'undefined' && PixiBoard.renderBoard) PixiBoard.renderBoard();
    AdventureMode?.onPhaseStep?.();
  }

  // ── Auto-roll countdown ─────────────────────────────────────────────────────
  let _autoRollTimer = null;

  function _startAutoRoll() {
    _cancelAutoRoll();
    const name = GameState.getPlayerLabel(GameState.currentTurn);
    let n = 3;
    ActionUI?.showRollCountdown?.(name, n);
    _autoRollTimer = setInterval(() => {
      n--;
      if (n <= 0) {
        _cancelAutoRoll();
        handleRoll();
      } else {
        ActionUI?.showRollCountdown?.(name, n);
      }
    }, 1000);
  }

  function _cancelAutoRoll() {
    if (_autoRollTimer) { clearInterval(_autoRollTimer); _autoRollTimer = null; }
    ActionUI?.hideRollCountdown?.();
  }

  // ── Roll Handler ───────────────────────────────────────────────────────────
  function handleRoll() {
    if (_step !== STEPS.AWAIT_ROLL) return;
    _cancelAutoRoll();
    window._isDiceRolling = true;

    const activePlayer = GameState.currentTurn;
    const forced = AdminPanel.consumeForcedRoll?.();
    const drunkCap = GameState.hasPlayerStatus?.(activePlayer, 'status_drunk') ? 3 : null;
    const rawRoll = forced ?? RollEngine.rollDie(drunkCap);
    const baseRoll = drunkCap ? Math.min(rawRoll, drunkCap) : rawRoll;
    const blessBonus = GameState.getDeathDieRollBonus?.(activePlayer) ?? 0;
    const roll = Math.min(GameData.rules.dice.sides, baseRoll + blessBonus);

    GameState.setLastRoll(roll);
    if (GameState.currentPhase === 'combat') {
      GameState.recordChaosRoll?.(activePlayer, roll);
      GameState.disableOpponentForceFieldForFirstPlayerRoll?.(activePlayer, roll);
    }
    GameState.ensureRoundOneForceField?.(activePlayer);

    const required = RollEngine.getRequired();
    let damage = 0;
    let bombDamage = 0;
    let pendingBombMessages = [];
    let failedRollPassiveMessages = [];

    if (GameState.currentPhase === 'combat' && required !== null && roll < required) {
      const baseDamage = required - roll;
      const before = GameState.getPlayerState?.(activePlayer)?.hp ?? 0;
      const hit = GameState.damageTarget?.(
        { type: 'player', id: activePlayer },
        baseDamage,
        { source: 'death_die_failed_roll', ignoreSidestep: true }
      ) ?? { hp: GameState.damagePlayer(activePlayer, baseDamage, { source: 'death_die_failed_roll', ignoreSidestep: true }), actualDamage: 0 };
      damage = hit.actualDamage ?? Math.max(0, before - Math.max(0, hit.hp ?? before));
      if (GameData.rules.dice?.roll5Bomb && required === 5) {
        bombDamage = baseDamage;
        [...GameState.getPlayerState(activePlayer).board].forEach(char => {
          const beforeHp = char.currentHp ?? 0;
          const hpAfter = GameState.damageCharacter(char.instanceId, bombDamage, {
            source: 'bombs_away',
            ignoreSidestep: true,
            roleEvasion: false,
          });
          const actual = Math.max(0, beforeHp - Math.max(0, hpAfter ?? beforeHp));
          PixiBoard?.showHitEffect?.('character', char.instanceId, actual);
        });
      }
      failedRollPassiveMessages = GameState.resolveFailedRollHeroPassives?.(activePlayer)?.messages ?? [];
    }

    if (GameState.currentPhase === 'combat') {
      const pendingBomb = _resolvePendingBomb(activePlayer, roll);
      if (pendingBomb) {
        damage += pendingBomb.playerDamage ?? 0;
        pendingBombMessages = pendingBomb.messages ?? [];
      }
    }

    const rollManaGained = GameState.gainMana(roll, activePlayer);
    const roleResults = GameState.currentPhase === 'combat'
      ? _resolveCaptainRollPassives(activePlayer)
      : { enchantMana: 0, messages: [] };
    const aplombResult = GameState.resolveAplombPassive?.(activePlayer, roll);
    if (aplombResult?.triggered) {
      const healed = (aplombResult.healedPlayer ?? 0) + (aplombResult.healedHero ?? 0);
      roleResults.messages.push(`Aplomb cleansed ${aplombResult.removed ?? 0} and healed ${healed} HP.`);
    }
    const equinoxResult = GameState.resolveEquinoxPassive?.(activePlayer, roll);
    if (equinoxResult?.triggered) {
      roleResults.messages.push(`Stellar Stability healed ${equinoxResult.healed ?? 0} HP.`);
    }
    const successRollResult = GameState.resolveSuccessfulRollHeroPassives?.(activePlayer, roll, required);
    if (successRollResult?.messages?.length) {
      successRollResult.messages.forEach(msg => roleResults.messages.push(msg));
    }
    failedRollPassiveMessages.forEach(msg => roleResults.messages.push(msg));
    const enchantMana = roleResults.enchantMana;
    const manaGained = rollManaGained + enchantMana;

    const nextRequired = (GameData.rules.dice?.roll6ResetsRequired && roll === GameData.rules.dice.sides)
      ? null : roll;
    RollEngine.setRequired(nextRequired);

   _setStep(STEPS.MAIN);

    // Structured info → dice overlay renders a punchy result readout
    const info = { name: GameState.getPlayerLabel(activePlayer).toUpperCase(), roll, mana: manaGained, damage };

    DiceAnimation.roll(roll, info, () => {
      try {
        if (bombDamage) showToast('Bomb hits your field!', 'combat');
        pendingBombMessages.forEach(msg => showToast(msg, 'combat'));
        roleResults.messages.forEach(msg => showToast(msg, 'info'));
        animateManaGain(manaGained);
        _updateUI();
        renderBoard();
        _checkWinCondition();
        AdventureMode?.onTurnReady?.();
      } finally {
        window._isDiceRolling = false;
        if (typeof flushQueuedToasts === 'function') flushQueuedToasts();
      }
    });
  }

function _resolveCaptainRollPassives(playerId) {
    const messages = [];
    let enchantMana = 0;
    const rollText = (result) => result?.automatic
      ? `${result.tier?.label ?? 'tier'} automatic`
      : `${result?.roll}/${result?.threshold}+`;

// Check if player already used their 1 role passive for this round
    if (!GameState.canUseRolePassive?.(playerId)) {
      return { enchantMana: 0, messages: [] };
    }

    if (GameState.hasManaCaptain?.(playerId)) {
      const result = GameState.rollRolePassive?.(playerId, 'Mana');
      if (result?.success) {
        const amount = GameState.getEnchantManaAmount?.(result) ?? 0;
        enchantMana = GameState.gainMana(amount, playerId, { source: 'mana_enchant' });
        GameState.markEnchantSucceeded?.(playerId, true);
        GameState.recordRolePassiveUsed?.(playerId, 'Mana');
        messages.push(`Enchant ${rollText(result)}: +${enchantMana} mana.`);
      } else {
        GameState.markEnchantSucceeded?.(playerId, false);
      }
    }

    if (GameState.hasSpeedCaptain?.(playerId) && GameState.canUseRolePassive?.(playerId)) {
      const result = GameState.rollRolePassive?.(playerId, 'Speed');
      if (result?.success) {
        GameState.recordRolePassiveUsed?.(playerId, 'Speed');
        const playerResult = GameState.applyStatusToTarget?.(
          { type: 'player', id: playerId },
          'status_accelerated',
          { allowSafeguard: false, splashCaptain: false }
        );
        const board = GameState.getPlayerState?.(playerId)?.board ?? [];
        let accelerated = playerResult?.applied ? 1 : 0;
        for (const ally of board) {
          const allyResult = GameState.applyStatusToTarget?.(
            { type: 'character', id: ally.instanceId },
            'status_accelerated',
            { allowSafeguard: false, sharePlayer: false }
          );
          if (allyResult?.applied) accelerated++;
        }
        messages.push(`Enhanced Reflex ${rollText(result)}: accelerated team.`);
      }
    }

    if (GameState.hasCaptainClass?.(playerId, 'Passive') && GameState.canUseRolePassive?.(playerId)) {
      const result = GameState.rollRolePassive?.(playerId, 'Passive');
      if (result?.success) {
        GameState.recordRolePassiveUsed?.(playerId, 'Passive');
        const imbue = GameState.applyImbueRolePassive?.(playerId, { includeCaptain: false });
        messages.push(`Imbue ${rollText(result)}: refreshed passive pressure.`);
      }
    }

    if (GameState.hasCaptainClass?.(playerId, 'Balanced') && GameState.canUseRolePassive?.(playerId)) {
      const result = GameState.rollRolePassive?.(playerId, 'Balanced');
      if (result?.success) {
        if (!GameState.hasPlayerOrCaptainStatus?.(playerId, 'status_locked_out')) {
          GameState.recordRolePassiveUsed?.(playerId, 'Balanced');
          const drawn = drawFreeActions(2);
          messages.push(`Enact ${rollText(result)}: drew ${drawn} free action card${drawn === 1 ? '' : 's'}.`);
        }
      }
    }

    if (GameState.hasCaptainClass?.(playerId, 'Legendary') && GameState.canUseRolePassive?.(playerId)) {
      const result = GameState.rollRolePassive?.(playerId, 'Legendary');
      if (result?.success) {
        if (!GameState.hasPlayerOrCaptainStatus?.(playerId, 'status_locked_out')) {
          GameState.recordRolePassiveUsed?.(playerId, 'Legendary');
          const drawn = drawFreeHeroes(2);
          messages.push(`Invocation ${rollText(result)}: drew ${drawn} free hero card${drawn === 1 ? '' : 's'}.`);
        }
      }
    }

    return { enchantMana, messages };
  }

  // ── End Turn ───────────────────────────────────────────────────────────────
  function _resolvePendingBomb(playerId, roll) {
    const bomb = GameState.consumePendingBomb?.(playerId);
    if (!bomb) return null;

    const required = bomb.requiredRoll ?? 5;
    const messages = [];
    if (roll >= required) {
      const refund = bomb.casterId ? GameState.gainMana?.(bomb.refundMana ?? 0, bomb.casterId) ?? 0 : 0;
      const caster = bomb.casterId ? GameState.getPlayerLabel?.(bomb.casterId) : 'Caster';
      messages.push(`Bomb defused. ${caster} refunded ${refund} mana.`);
      return { playerDamage: 0, messages };
    }

    const bombDamage = Math.max(0, required - roll) * 2;
    const safeguard = GameState.getSafeguardCaptain?.(playerId, { type: 'player', id: playerId });
    if (safeguard) {
      const before = safeguard.currentHp ?? 0;
      const hpAfter = GameState.damageCharacter?.(safeguard.instanceId, bombDamage, { roleEvasion: false, source: 'bombs_away' });
      const actual = Math.max(0, before - Math.max(0, hpAfter ?? before));
      GameState.applyStatus?.(safeguard.instanceId, 'status_impeded', { sharePlayer: false });
      PixiBoard?.showHitEffect?.('character', safeguard.instanceId, actual);
      messages.push(`Bomb hits Safeguard for ${actual} and Impedes ${safeguard.name}.`);
      return { playerDamage: 0, messages };
    }

    const beforePlayer = GameState.getPlayerState?.(playerId)?.hp ?? 0;
    const hpAfter = GameState.damagePlayer?.(playerId, bombDamage, {
      ignoreSidestep: true,
      roleEvasion: false,
      splashCaptain: false,
      source: 'bombs_away',
    });
    const playerDamage = Math.max(0, beforePlayer - Math.max(0, hpAfter ?? beforePlayer));
    PixiBoard?.showHitEffect?.('player', playerId, playerDamage);
    GameState.applyPlayerStatus?.(playerId, 'status_impeded', { splashCaptain: true });
    if (bomb.poisonOnFail) {
      GameState.applyPlayerStatus?.(playerId, 'status_poisoned', {
        splashCaptain: false,
        ignoreSidestep: true,
      });
    }

    [...(GameState.getPlayerState?.(playerId)?.board ?? [])].forEach(char => {
      const before = char.currentHp ?? 0;
      const nextHp = GameState.damageCharacter?.(char.instanceId, bombDamage, { roleEvasion: false, source: 'bombs_away' });
      const actual = Math.max(0, before - Math.max(0, nextHp ?? before));
      PixiBoard?.showHitEffect?.('character', char.instanceId, actual);
      if (bomb.poisonOnFail) {
        GameState.applyStatus?.(char.instanceId, 'status_poisoned', {
          sharePlayer: false,
          ignoreSidestep: true,
        });
      }
    });

    messages.push(`Bomb detonates for ${bombDamage} and Impedes ${GameState.getPlayerLabel?.(playerId) ?? 'player'}.`);
    if (bomb.poisonOnFail) messages.push('Gas bomb also Poisons the player and field.');
    return { playerDamage, messages };
  }

  function handleEndTurn() {
    if (_step !== STEPS.MAIN) return;

    const currentPlayer = GameState.currentTurn;

    if (GameState.currentPhase === 'etiquette') {
      _etiquetteRoundDone[currentPlayer] = true;
      if (_etiquetteRoundDone.p1 && _etiquetteRoundDone.p2) {
        window._isDiceRolling = true;
        GameState.setPhase('combat');
        GameState.ensureRoundOneForceFields?.();
        showToast('Chaos Phase begins!', 'phase');
      }
    }

    if (GameState.currentPhase === 'combat') window._isDiceRolling = true;
    GameState.advanceTurn();
    const nextStep = GameState.currentPhase === 'etiquette' ? STEPS.MAIN : STEPS.AWAIT_ROLL;
    _setStep(nextStep);
    _updateUI();
    renderBoard();
    const ticks = GameState.consumeTickEvents?.() ?? [];
    const defeatedByStatus = ticks.some(ev => ev.targetType === 'player' && ev.died);
    if (defeatedByStatus || nextStep !== STEPS.AWAIT_ROLL) {
      window._isDiceRolling = false;
      if (typeof flushQueuedToasts === 'function') flushQueuedToasts();
    }
    if (!defeatedByStatus && nextStep === STEPS.AWAIT_ROLL) _startAutoRoll();
    AdventureMode?.onPhaseStep?.();

    ticks.forEach((ev, i) => {
      setTimeout(() => {
        showToast(
          ev.died
            ? `${ev.symbol ?? ''} ${ev.charName} succumbed to ${ev.statusName}!`
            : `${ev.symbol ?? ''} ${ev.charName} takes ${ev.damage} ${ev.statusName} damage`,
          'combat'
        );
        if (!ev.died) {
          const hitType = ev.targetType === 'player' ? 'player' : 'character';
          const hitId = ev.targetType === 'player' ? ev.playerId : ev.instanceId;
          PixiBoard?.showHitEffect?.(hitType, hitId, ev.damage);
        }
      }, 400 + i * 500);
    });
    if (defeatedByStatus) {
      setTimeout(_checkWinCondition, 500 + ticks.length * 500);
    }
  }

  // ── Guards ─────────────────────────────────────────────────────────────────
  function canRoll()    { return _step === STEPS.AWAIT_ROLL; }
  function canEndTurn() { return _step === STEPS.MAIN; }
  function canAct()     { return _step === STEPS.MAIN; }
  function isRolloff()  { return _step === STEPS.ROLLOFF; }

  function canUseAbilities() {
    return canAct() && GameState.currentPhase === 'combat';
  }

  function canPlayPaidActionCards() {
    return canAct() && GameState.currentPhase === 'combat';
  }

  function canPlayFreeActionCards() {
    return canAct() && GameState.currentPhase === 'combat';
  }

  function canAttack() {
    return canAct() && GameState.currentPhase === 'combat';
  }

  function canShop() {
    return canAct();
  }

  function canDeploy() {
    return canAct();
  }

  function pause() {
    _cancelAutoRoll();
    _updateUI();
  }

  function checkWin() { return _checkWinCondition(); }

  function _checkWinCondition() {
    for (const pid of ['p1', 'p2']) {
      if (GameState.getPlayerState(pid).hp <= 0) {
        const winner = GameState.getOpponentId(pid);
        _cancelAutoRoll();
        _showWinScreen(GameState.getPlayerLabel(winner));
        _setStep(STEPS.ENDED);
        return true;
      }
    }
    return false;
  }

  function _showWinScreen(winnerLabel) {
    const el = document.getElementById('overlay-win');
    if (el) {
      const msg = el.querySelector('.win-message');
      if (msg) msg.textContent = `${winnerLabel} wins!`;
      el.classList.remove('hidden');
    }
  }

  function _updateUI() {
    const rollBtn = document.getElementById('btn-roll');
    const endBtn  = document.getElementById('btn-end-turn');
    const shopBtn = document.getElementById('btn-shop');
    const cpuTurn = AdventureMode?.isCpuTurn?.() ?? false;
    if (rollBtn) rollBtn.disabled = cpuTurn || !canRoll();
    if (endBtn)  endBtn.disabled  = cpuTurn || !canEndTurn();
    if (shopBtn) shopBtn.disabled = cpuTurn || !canShop();
  }

  return {
    start,
    resumeFromState,
    handleRoll,
    handleEndTurn,
    handleRolloffRoll,
    checkWin,
    pause,
    canRoll,
    canEndTurn,
    canAct,
    canAttack,
    canShop,
    canDeploy,
    canUseAbilities,
    canPlayPaidActionCards,
    canPlayFreeActionCards,
    isRolloff,
  };
})();

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(() => {
    toast.classList.remove('visible');
    toast.addEventListener('transitionend', () => toast.remove(), { once: true });
  }, 3000);
}

