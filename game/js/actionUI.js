// ─── Action UI — targeting banner, ability panel, reveal modal ───────────────
// HTML overlays that sit on top of the PixiJS canvas. Keeps party flow clear:
// every click-to-target action shows a banner telling the player what to do.

const ActionUI = (() => {

  // ── Global dismissal — overlays close on click-away and Escape ──────────────
  document.addEventListener('pointerdown', (e) => {
    const panel = document.getElementById('char-panel');
    if (panel && !panel.contains(e.target)) closeCharPanel();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeCharPanel();
    const banner = document.getElementById('target-banner');
    if (banner?.classList.contains('visible')) {
      PixiBoard?.exitTargetMode?.();
      hideTargetBanner();
      showToast('Cancelled.', 'info');
    }
  });

  // ── Auto-roll countdown ("ADAM ROLLS IN 3…") ────────────────────────────────
  function showRollCountdown(name, n) {
    let el = document.getElementById('roll-countdown');
    if (!el) {
      el = document.createElement('div');
      el.id = 'roll-countdown';
      el.innerHTML = '<div class="rc-name"></div><div class="rc-num"></div><div class="rc-hint">press ROLL NOW to skip</div>';
      document.body.appendChild(el);
    }
    el.querySelector('.rc-name').textContent = `${name.toUpperCase()} ROLLS IN`;
    const num = el.querySelector('.rc-num');
    num.textContent = n;
    el.classList.add('visible');
    num.classList.remove('tick');
    void num.offsetWidth;
    num.classList.add('tick');
  }

  function hideRollCountdown() {
    document.getElementById('roll-countdown')?.classList.remove('visible');
  }

  // ── Target instruction banner ───────────────────────────────────────────────
  function showTargetBanner(text) {
    let el = document.getElementById('target-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'target-banner';
      document.body.appendChild(el);
    }
    el.innerHTML = `🎯 ${text} <span class="tb-cancel">(click empty space to cancel)</span>`;
    el.classList.add('visible');
  }

  function hideTargetBanner() {
    document.getElementById('target-banner')?.classList.remove('visible');
  }

  // ── Character ability panel ─────────────────────────────────────────────────
  function openCharPanel(char, owner) {
    closeCharPanel();

    const isOwnerTurn = owner === GameState.currentTurn;
    const src     = char._sourceCard ?? {};
    const ability = char.abilities?.[0];
    const mana    = GameState.getMana(owner);
    const abilityCost = ability
      ? (GameState.getModifiedManaCost?.(owner, ability.manaCost) ?? ability.manaCost)
      : 0;
    const inCombat = isOwnerTurn && PhaseManager.canUseAbilities();
    const gate    = GameState.canCharacterUseAbility(char);
    const acted   = !gate.ok && /spent their action/i.test(gate.reason ?? '');
    const atk     = GameState.getEffectiveAttack(char);
    const sourcePassives = Array.isArray(src.heroPassive ?? src.passives)
      ? (src.heroPassive ?? src.passives)
      : ((src.heroPassive ?? src.passives) ? [src.heroPassive ?? src.passives] : []);
    const passives = (char.passives?.length ? [...char.passives] : [...sourcePassives]);
    const passiveOnly = /^(Passive|Durability)$/i.test(char.roleType || src.roleType || '');
    const heroAbilityText = src.heroAbility ?? src.docAbility;
    if (passiveOnly && heroAbilityText && passives.length === 0) {
      passives.push({ name: 'Hero Passive', description: heroAbilityText });
    }
    const passiveHtml = passives.map(p => `
      <div class="cp-ability passive">
        <div class="cp-ability-name">${p.name ?? 'Passive'}</div>
        <div class="cp-ability-desc">${p.description ?? ''}</div>
      </div>`).join('');
    const role = char.classType || src.classType || '';
    const rolePassive = src.rolePassive;
    const roleHtml = role ? `
      <div class="cp-ability role">
        <div class="cp-ability-name">${role}${rolePassive?.name ? ` - ${rolePassive.name}` : ''}</div>
        ${rolePassive?.description ? `<div class="cp-ability-desc">${rolePassive.description}</div>` : ''}
      </div>` : '';

    const canUse = isOwnerTurn && ability && !acted && inCombat && gate.ok && mana >= abilityCost;
    let hint = '';
    if (!isOwnerTurn) hint = '';
    else if (!ability && !passives.length) hint = 'No active ability.';
    else if (acted) hint = 'Already acted this turn.';
    else if (!inCombat) hint = 'Abilities unlock in the Chaos Phase after rolling the Death Die.';
    else if (!gate.ok) hint = gate.reason;
    else if (ability && mana < abilityCost) hint = `Need ${abilityCost} ◆ (you have ${mana}).`;

    const panel = document.createElement('div');
    panel.id = 'char-panel';
    panel.innerHTML = `
      <div class="cp-head">
        <span class="cp-name">${char.name}</span>
        <span class="cp-stats">⚔${atk} · ♥${char.currentHp}/${char.maxHp}</span>
      </div>
      ${ability ? `
      <div class="cp-ability">
        <div class="cp-ability-name">◆${abilityCost} — ${ability.abilityName}</div>
        <div class="cp-ability-desc">${ability.description}</div>
      </div>` : ''}
      ${roleHtml}
      ${passiveHtml || (!ability ? '<div class="cp-ability-desc">This character has no active ability.</div>' : '')}
      ${hint ? `<div class="cp-hint">${hint}</div>` : ''}
      <div class="cp-actions">
        ${isOwnerTurn && ability ? `<button id="cp-use" class="menu-btn primary" ${canUse ? '' : 'disabled'}>⚡ Use Ability</button>` : ''}
        <button id="cp-close" class="menu-btn secondary">✕</button>
      </div>
      ${isOwnerTurn ? '<div class="cp-tip">Drag this card onto an enemy to attack</div>' : ''}`;
    document.body.appendChild(panel);

    panel.querySelector('#cp-close')?.addEventListener('click', closeCharPanel);
    panel.querySelector('#cp-use')?.addEventListener('click', () => {
      closeCharPanel();
      AbilityDispatcher.useAbility(char.instanceId, 0);
    });
  }

  function closeCharPanel() {
    document.getElementById('char-panel')?.remove();
  }

  // ── Reveal modal — peek at the opponent's hand ─────────────────────────────
  function showRevealModal(opponentId) {
    const p = GameState.getPlayerState(opponentId);
    const modal = document.getElementById('modal-card');
    const content = document.getElementById('modal-card-content');
    if (!modal || !content) return;

    const heroRows = p.hand.heroes.map(c =>
      `<div class="reveal-row"><span class="reveal-type hero">HERO</span> ${c.name} <span class="reveal-cost">◆${c.manaCost} · ♥${c.hp} · ⚔${c.baseAttack}</span></div>`
    ).join('');
    const actionRows = p.hand.actions.map(c =>
      `<div class="reveal-row"><span class="reveal-type action">ACTION</span> ${c.name} <span class="reveal-cost">${c.manaCost === 0 ? 'Free' : '◆' + c.manaCost}</span></div>`
    ).join('');

    content.innerHTML = `
      <div class="reveal-panel">
        <h2>👁 ${GameState.getPlayerLabel(opponentId)}'s Hand</h2>
        ${heroRows || '<div class="reveal-row muted">No hero cards</div>'}
        ${actionRows || '<div class="reveal-row muted">No action cards</div>'}
      </div>`;

    document.getElementById('btn-modal-card-close')?.addEventListener('click', () => {
      modal.classList.add('hidden');
    }, { once: true });
    modal.classList.remove('hidden');
  }

  // ─── Discard Modal Controller ───────────────────────────────────────────────
  function showDiscardModal(playerId, onDiscardComplete = null) {
    const p = GameState.getPlayerState(playerId);
    const modal = document.getElementById('modal-discard');
    const list = document.getElementById('discard-list');
    if (!modal || !list || !p) return;

    list.innerHTML = '';

    const allCards = [
      ...(p.hand.heroes ?? []).map(c => ({ ...c, cardType: 'hero' })),
      ...(p.hand.actions ?? []).map(c => ({ ...c, cardType: 'action' })),
    ];

    if (allCards.length === 0) {
      modal.classList.add('hidden');
      return;
    }

    allCards.forEach(card => {
      const item = document.createElement('div');
      item.className = 'discard-item';
      item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:8px; margin:4px 0; background:rgba(255,255,255,0.05); border-radius:4px;';

      const info = document.createElement('span');
      info.textContent = `[${card.cardType.toUpperCase()}] ${card.name} (${card.manaCost ?? 0} mana)`;

      const btn = document.createElement('button');
      btn.className = 'menu-btn secondary danger';
      btn.textContent = 'Discard';
      btn.style.width = 'auto';
      btn.style.padding = '4px 12px';

      btn.addEventListener('click', () => {
        const res = GameState.forceDiscardFromHand(playerId, card.id, card.cardType);
        if (res.ok) {
          showToast(`Discarded ${card.name}.`, 'info');
          if (typeof renderHand === 'function') renderHand();
          if (typeof renderBoard === 'function') renderBoard();
          if (typeof PixiBoard !== 'undefined' && PixiBoard.renderBoard) PixiBoard.renderBoard();

          const stillOver = GameState.isHandAtLimit(playerId);
          if (!stillOver) {
            modal.classList.add('hidden');
            if (typeof onDiscardComplete === 'function') onDiscardComplete();
          } else {
            showDiscardModal(playerId, onDiscardComplete);
          }
        }
      });

      item.appendChild(info);
      item.appendChild(btn);
      list.appendChild(item);
    });

    modal.classList.remove('hidden');
  }

// ── Sleuth Seance modal — In-Specter picks any action card to cast for free ──
  function showSleuthSeanceModal(playerId, onSelectCard, onCancel = null) {
    let modal = document.getElementById('modal-sleuth-seance');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-sleuth-seance';
      modal.className = 'overlay-bg';
      modal.innerHTML = `
        <div class="shop-panel" style="max-height:85vh; display:flex; flex-direction:column;">
          <div class="shop-header">
            <div>
              <h2>👁 In-Specter: Sleuth Seance</h2>
              <div class="shop-mana-line">Choose <strong>any 1 Action Card</strong> to cast for <strong>FREE</strong></div>
            </div>
            <button id="btn-sleuth-close" class="menu-btn secondary" style="width:auto;">✕ Cancel</button>
          </div>
          <div id="sleuth-grid" class="shop-grid" style="overflow-y:auto; padding:10px;"></div>
        </div>`;
      document.body.appendChild(modal);
    }

    let cardChosen = false;

    // Handle cancel button
    const closeBtn = modal.querySelector('#btn-sleuth-close');
    closeBtn.onclick = () => {
      modal.classList.add('hidden');
      if (!cardChosen && typeof onCancel === 'function') {
        onCancel();
      }
    };

    const grid = modal.querySelector('#sleuth-grid');
    grid.innerHTML = '';

    const actions = GAME_DATA_INLINE?.actions ?? GameData?.actions ?? [];

    actions.forEach(card => {
      const cardEl = document.createElement('div');
      cardEl.className = 'shop-card';
      cardEl.style.cssText = 'display:flex; flex-direction:column; justify-content:space-between; padding:10px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); border-radius:6px; cursor:pointer;';

      cardEl.innerHTML = `
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <strong style="color:#00e5ff; font-size:15px;">${card.name}</strong>
            <span style="color:#ffd700; font-weight:bold;"><s style="color:#888; margin-right:4px;">◆${card.manaCost ?? 0}</s>FREE</span>
          </div>
          <p style="font-size:12px; color:#ddd; margin:0 0 10px 0; line-height:1.4;">${card.description ?? ''}</p>
        </div>
        <button class="menu-btn primary" style="width:100%; padding:6px; font-size:13px;">⚡ Cast for Free</button>
      `;

      cardEl.querySelector('button').addEventListener('click', () => {
        cardChosen = true;
        modal.classList.add('hidden');
        if (typeof onSelectCard === 'function') {
          onSelectCard(card);
        }
      });

      grid.appendChild(cardEl);
    });

    modal.classList.remove('hidden');
  }

  return {
    showTargetBanner,
    hideTargetBanner,
    openCharPanel,
    closeCharPanel,
    showRevealModal,
    showRollCountdown,
    hideRollCountdown,
    showDiscardModal,
    showSleuthSeanceModal,
  };
})();