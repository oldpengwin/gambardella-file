/* Pan/zoom engine for the three-rail timeline and the proof-document stringboard. */
(() => {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const DATA = window.CASE_DATA || {};
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  $$('[data-board]').forEach(root => {
    const viewport = $('.canvas-viewport, .board-viewport', root);
    const world = $('.canvas-world, .board-world', root);
    if (!viewport || !world) return;

    const worldW = parseFloat(root.dataset.worldWidth) || world.offsetWidth;
    const worldH = parseFloat(root.dataset.worldHeight) || world.offsetHeight;
    const minimap = $('.minimap', root);
    const minimapView = minimap ? $('.minimap-view', minimap) : null;
    const focusNote = $('#canvas-focus', root);
    let scale = parseFloat(root.dataset.initialScale) || 1;
    let panX = 0;
    let panY = 0;
    let dragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let panStartX = 0;
    let panStartY = 0;

    const fitScale = () => Math.min(viewport.clientWidth / worldW, viewport.clientHeight / worldH);
    const minScale = () => Math.max(0.16, fitScale() * 0.8);
    const maxScale = 1.8;

    function clampPan() {
      scale = clamp(scale, minScale(), maxScale);
      const w = worldW * scale;
      const h = worldH * scale;
      const clampAxis = (pan, viewportSize, contentSize) => {
        if (contentSize <= viewportSize) return (viewportSize - contentSize) / 2;
        return clamp(pan, viewportSize - contentSize - 80, 80);
      };
      panX = clampAxis(panX, viewport.clientWidth, w);
      panY = clampAxis(panY, viewport.clientHeight, h);
    }

    function updateMinimap() {
      if (!minimapView) return;
      const x = -panX / scale;
      const y = -panY / scale;
      const w = viewport.clientWidth / scale;
      const h = viewport.clientHeight / scale;
      minimapView.style.left = clamp(x / worldW, 0, 1) * 100 + '%';
      minimapView.style.top = clamp(y / worldH, 0, 1) * 100 + '%';
      minimapView.style.width = clamp(w / worldW, 0, 1) * 100 + '%';
      minimapView.style.height = clamp(h / worldH, 0, 1) * 100 + '%';
    }

    function apply() {
      clampPan();
      world.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
      updateMinimap();
    }

    function centerOn(wx, wy, nextScale) {
      scale = clamp(nextScale, minScale(), maxScale);
      panX = viewport.clientWidth / 2 - wx * scale;
      panY = viewport.clientHeight / 2 - wy * scale;
      apply();
    }

    function fit() {
      centerOn(worldW / 2, worldH / 2, fitScale() * 0.96);
    }

    function resetView() {
      if (root.dataset.board === 'timeline' && root.dataset.initialMode === 'lanes') {
        centerOn(parseFloat(root.dataset.initialX) || worldW / 2, worldH / 2, (viewport.clientHeight / worldH) * 0.98);
      } else {
        const initialScale = parseFloat(root.dataset.initialScale);
        if (initialScale) {
          centerOn(
            parseFloat(root.dataset.focusX) || worldW / 2,
            parseFloat(root.dataset.focusY) || worldH / 2,
            initialScale
          );
        } else {
          fit();
        }
      }
    }

    function zoomAt(clientX, clientY, factor) {
      const rect = viewport.getBoundingClientRect();
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      const wx = (cx - panX) / scale;
      const wy = (cy - panY) / scale;
      const next = clamp(scale * factor, minScale(), maxScale);
      panX = cx - wx * next;
      panY = cy - wy * next;
      scale = next;
      apply();
    }

    function focusThread(thread) {
      if (!thread || thread === 'all') return;
      const lanes = { sex: 0, money: 1, labor: 1, legal: 2, public: 2, context: 2 };
      const idx = lanes[thread];
      if (idx === undefined) return;
      const lane = root.querySelector(`.canvas-lane[data-lane="${idx}"]`);
      if (!lane) return;
      centerOn(parseFloat(lane.dataset.focusX) || 4700, lane.offsetTop + lane.offsetHeight / 2, 0.8);
      if (focusNote) {
        const meta = (DATA.threads || []).find(t => t.id === thread);
        focusNote.textContent = `Focused: ${meta ? meta.label : thread} · `;
        const clear = document.createElement('a');
        clear.href = 'timeline.html';
        clear.textContent = 'clear';
        focusNote.append(clear);
      }
    }

    viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (event.target.closest('a,button')) return;
      dragging = true;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      panStartX = panX;
      panStartY = panY;
      viewport.classList.add('is-panning');
      viewport.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    viewport.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      panX = panStartX + (event.clientX - dragStartX);
      panY = panStartY + (event.clientY - dragStartY);
      apply();
    });

    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      viewport.classList.remove('is-panning');
      if (event.pointerId !== undefined) {
        try { viewport.releasePointerCapture(event.pointerId); } catch (_) {}
      }
    };
    viewport.addEventListener('pointerup', stop);
    viewport.addEventListener('pointercancel', stop);

    viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.12 : 0.9);
      } else {
        panX -= event.deltaX;
        panY -= event.deltaY;
        apply();
      }
    }, { passive: false });

    viewport.addEventListener('keydown', (event) => {
      const step = 60;
      const midX = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
      const midY = viewport.getBoundingClientRect().top + viewport.clientHeight / 2;
      if (event.key === 'ArrowLeft') { panX += step; apply(); event.preventDefault(); }
      if (event.key === 'ArrowRight') { panX -= step; apply(); event.preventDefault(); }
      if (event.key === 'ArrowUp') { panY += step; apply(); event.preventDefault(); }
      if (event.key === 'ArrowDown') { panY -= step; apply(); event.preventDefault(); }
      if (event.key === '+' || event.key === '=') { zoomAt(midX, midY, 1.15); event.preventDefault(); }
      if (event.key === '-') { zoomAt(midX, midY, 0.87); event.preventDefault(); }
      if (event.key === '0') { fit(); event.preventDefault(); }
    });

    $$('[data-canvas-action]', root).forEach(btn => {
      btn.addEventListener('click', () => {
        const midX = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
        const midY = viewport.getBoundingClientRect().top + viewport.clientHeight / 2;
        if (btn.dataset.canvasAction === 'in') zoomAt(midX, midY, 1.18);
        if (btn.dataset.canvasAction === 'out') zoomAt(midX, midY, 0.85);
        if (btn.dataset.canvasAction === 'fit') fit();
        if (btn.dataset.canvasAction === 'reset') resetView();
      });
    });

    $$('[data-focus-x]', root).forEach(btn => {
      btn.addEventListener('click', () => centerOn(
        parseFloat(btn.dataset.focusX),
        parseFloat(btn.dataset.focusY),
        Math.max(0.86, scale)
      ));
    });

    if (minimap) {
      minimap.addEventListener('click', (event) => {
        const rect = minimap.getBoundingClientRect();
        const fx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
        const fy = clamp((event.clientY - rect.top) / rect.height, 0, 1);
        centerOn(fx * worldW, fy * worldH, scale);
      });
    }

    window.addEventListener('resize', apply);
    resetView();
    if (root.dataset.board === 'timeline') {
      focusThread(new URLSearchParams(window.location.search).get('thread'));
    }
  });
})();
