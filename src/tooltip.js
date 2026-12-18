/**
 * Delayed, viewport-aware popover tooltip system using event delegation.
 * Any element with `data-tip="..."` (and optional `data-tip-title="..."`)
 * shows a clean explanation after hovering or focusing for `delayMs`.
 */
export function initPopovers({ delayMs = 420 } = {}) {
  const el = document.createElement('div');
  el.id = 'aetherPopover';
  el.setAttribute('role', 'tooltip');
  el.className = 'aether-popover';
  el.innerHTML = `
    <div class="aether-popover-title"></div>
    <div class="aether-popover-body"></div>
  `;
  document.body.appendChild(el);

  const titleEl = el.querySelector('.aether-popover-title');
  const bodyEl = el.querySelector('.aether-popover-body');

  let activeTarget = null;
  let showTimer = null;
  let visible = false;

  function hide() {
    clearTimeout(showTimer);
    showTimer = null;
    activeTarget = null;
    if (visible) {
      visible = false;
      el.classList.remove('is-visible');
    }
  }

  function positionFor(target) {
    const rect = target.getBoundingClientRect();
    const pad = 10;
    const gap = 10;

    // Measure popover dimensions
    el.style.left = '0px';
    el.style.top = '0px';
    const popW = el.offsetWidth;
    const popH = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer above the element; flip below if not enough room
    let top = rect.top - popH - gap;
    let placedBelow = false;
    if (top < pad) {
      top = rect.bottom + gap;
      placedBelow = true;
    }
    if (top + popH > vh - pad) {
      top = Math.max(pad, vh - popH - pad);
    }

    let left = rect.left + rect.width * 0.5 - popW * 0.5;
    left = Math.max(pad, Math.min(vw - popW - pad, left));

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.placement = placedBelow ? 'bottom' : 'top';
  }

  function showFor(target) {
    if (!target || !document.contains(target)) return;
    const tip = target.getAttribute('data-tip');
    if (!tip) return;

    const title = target.getAttribute('data-tip-title') || '';
    titleEl.textContent = title;
    titleEl.style.display = title ? 'block' : 'none';
    bodyEl.textContent = tip;

    positionFor(target);
    visible = true;
    el.classList.add('is-visible');
  }

  function scheduleFor(target) {
    if (target === activeTarget) return;
    hide();
    activeTarget = target;
    showTimer = setTimeout(() => {
      showFor(activeTarget);
    }, delayMs);
  }

  document.addEventListener('pointerover', (e) => {
    const target = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    if (target) {
      scheduleFor(target);
    } else if (activeTarget) {
      hide();
    }
  });

  document.addEventListener('pointerout', (e) => {
    if (!activeTarget) return;
    const related = e.relatedTarget instanceof Element ? e.relatedTarget.closest('[data-tip]') : null;
    if (related !== activeTarget) {
      hide();
    }
  });

  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('wheel', hide, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });

  document.addEventListener('focusin', (e) => {
    const target = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    if (target) scheduleFor(target);
  });

  document.addEventListener('focusout', () => {
    hide();
  });

  return { hide };
}
