'use strict';

/* ==========================================================================
   VaultFlow - Module 4: Smart Savings & Compound Growth Simulator
   Renders into #simulator-module (below the analytics charts) and reuses the
   Carbon & Emerald/Gold theme variables, so Light/Dark mode works natively.
   ========================================================================== */
(() => {
  const GOALS_KEY = 'vaultflow_goals';
  const DATA_KEY = 'vaultflow_data_v1';
  const EVENT_DATA = 'vaultflow:data-changed';
  const EVENT_THEME = 'vaultflow:theme-changed';
  const EVENT_MODULES = 'vaultflow:modules-changed';
  const MAX_GOALS = 3;
  const MAX_MONTHS = 1200;
  const LIMITS = {
    target: { min: 5000, max: 1000000, step: 500 },
    initial: { min: 0, max: 1000000, step: 500 },
    monthly: { min: 0, max: 100000, step: 250 },
    rate: { min: 0, max: 60, step: 0.5 },
    inflation: { min: 0, max: 100, step: 1 },
    horizon: { min: 1, max: 10, step: 1 }
  };

  const DEFAULTS = {
    name: 'Acil Durum Fonu',
    target: 100000,
    initial: 10000,
    monthly: 5000,
    rate: 30,
    inflationOn: false,
    inflation: 30,
    horizon: 5
  };

  const FIELDS = [
    { key: 'target', label: 'Hedef Tutar', unit: '₺', side: 'left' },
    { key: 'initial', label: 'Mevcut Başlangıç Birikimi', unit: '₺', side: 'left', quickFill: true },
    { key: 'monthly', label: 'Aylık Ek Birikim', unit: '₺', side: 'left' },
    { key: 'rate', label: 'Yıllık Getiri Beklentisi', unit: '%', side: 'right' },
    { key: 'horizon', label: 'Vade Süresi', unit: 'yıl', side: 'right' }
  ];
  const INFLATION_FIELD = { key: 'inflation', label: 'Tahmini Yıllık Enflasyon', unit: '%', side: 'right' };
  const SCENARIOS = {
    conservative: { monthly: 5000, rate: 15, inflation: 30, horizon: 3 },
    balanced: { monthly: 7500, rate: 25, inflation: 25, horizon: 5 },
    growth: { monthly: 10000, rate: 35, inflation: 20, horizon: 10 }
  };

  /* ---------- Utilities ---------- */
  const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const money0 = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const round2 = (value) => Math.round(value * 100) / 100;
  const uid = () => `goal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const addMonths = (date, count) => new Date(date.getFullYear(), date.getMonth() + count, 1);
  const monthLabel = (now, offset) => addMonths(now, offset).toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' });
  const formatDuration = (months) => {
    if (months <= 0) return 'Hedefe ulaşıldı';
    const years = Math.floor(months / 12);
    const rest = months % 12;
    return [years ? `${years} yıl` : '', rest ? `${rest} ay` : ''].filter(Boolean).join(' ');
  };

  /** Net balance (all income minus all expenses) straight from localStorage */
  const readNetBalance = () => {
    try {
      const items = JSON.parse(localStorage.getItem(DATA_KEY));
      if (!Array.isArray(items)) return 0;
      return items.reduce((sum, t) => {
        if (t.type !== 'income' && t.type !== 'expense') return sum;
        return sum + (t.type === 'income' ? 1 : -1) * (Number(t.amount) || 0);
      }, 0);
    } catch (error) {
      return 0;
    }
  };

  const showToast = (message, color, icon) => {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.setProperty('--c', color);
    const iconEl = document.createElement('iconify-icon');
    iconEl.setAttribute('icon', icon);
    const text = document.createElement('span');
    text.textContent = message;
    el.append(iconEl, text);
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 3200);
  };

  const normalizeGoal = (raw) => ({
    id: String(raw.id || uid()),
    name: String(raw.name || 'Adsız Hedef').trim().slice(0, 40) || 'Adsız Hedef',
    target: clamp(Number(raw.target) || DEFAULTS.target, LIMITS.target.min, LIMITS.target.max),
    initial: clamp(Number(raw.initial) || 0, LIMITS.initial.min, LIMITS.initial.max),
    monthly: clamp(Number(raw.monthly) || 0, LIMITS.monthly.min, LIMITS.monthly.max),
    rate: clamp(Number(raw.rate) || 0, LIMITS.rate.min, LIMITS.rate.max),
    inflationOn: Boolean(raw.inflationOn),
    inflation: clamp(Number(raw.inflation) || 0, LIMITS.inflation.min, LIMITS.inflation.max),
    horizon: clamp(Math.trunc(Number(raw.horizon) || DEFAULTS.horizon), LIMITS.horizon.min, LIMITS.horizon.max)
  });

  /* ==========================================================================
     Calculation engine (pure functions)
     ========================================================================== */
  /**
   * Month-by-month projection. Interest is applied to the running balance and
   * the contribution is added at the end of each month. When inflation is on,
   * balances are deflated to today's purchasing power before they are compared
   * with the (today's-money) target.
   */
  const simulate = (p) => {
    const monthlyRate = Math.pow(1 + p.rate / 100, 1 / 12) - 1;
    const inflationRate = p.inflationOn ? Math.pow(1 + p.inflation / 100, 1 / 12) - 1 : 0;
    const deflate = (value, month) => value / Math.pow(1 + inflationRate, month);

    const rows = [];
    let growth = p.initial;
    let plain = p.initial;
    let reach = null;
    let plainReach = null;

    for (let month = 0; month <= MAX_MONTHS; month += 1) {
      if (month > 0) {
        growth = growth * (1 + monthlyRate) + p.monthly;
        plain += p.monthly;
      }
      const growthReal = deflate(growth, month);
      const plainReal = deflate(plain, month);
      rows.push({ month, growth, plain, growthReal, plainReal, principal: p.initial + p.monthly * month });

      if (reach === null && growthReal >= p.target) reach = month;
      if (plainReach === null && plainReal >= p.target) plainReach = month;
    }
    return { rows, reach, plainReach };
  };

  /* ==========================================================================
     GoalStore: up to 3 presets in localStorage (vaultflow_goals)
     ========================================================================== */
  class GoalStore {
    read() {
      try {
        const parsed = JSON.parse(localStorage.getItem(GOALS_KEY));
        return Array.isArray(parsed) ? parsed.slice(0, MAX_GOALS).map(normalizeGoal) : [];
      } catch (error) {
        return [];
      }
    }

    write(list) {
      try {
        localStorage.setItem(GOALS_KEY, JSON.stringify(list));
        return true;
      } catch (error) {
        return false;
      }
    }
  }

  /* ==========================================================================
     Styles (theme-aware: only uses the global CSS variables)
     ========================================================================== */
  const STYLES = `
  #simulator-module.sim{display:block}
  .sim-grid{display:grid;grid-template-columns:minmax(300px,2fr) 3fr;gap:22px;align-items:start}
  .sim-output{display:grid;gap:18px;min-width:0}
  .sim-controls h3{font-size:14px;font-weight:700;margin-bottom:10px}
  .sim-controls h3 span{color:var(--muted);font-weight:600}
  .sim-presets{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}
  .sim-chip-wrap{display:flex;align-items:center;border:1px solid var(--border);border-radius:11px;background:var(--field);overflow:hidden;transition:all .2s}
  .sim-chip-wrap:hover{border-color:var(--border-strong)}
  .sim-chip-wrap.active{border-color:var(--gold);background:color-mix(in srgb,var(--gold) 14%,transparent);box-shadow:0 0 18px var(--glow)}
  .sim-chip{flex:1;min-width:0;border:0;background:none;padding:10px 4px 10px 10px;font-size:12px;font-weight:700;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sim-chip-x{border:0;background:none;color:var(--muted);cursor:pointer;padding:0 8px;height:34px;font-size:14px;transition:color .2s}
  .sim-chip-x:hover{color:var(--expense)}
  .sim-slot{display:grid;place-items:center;height:36px;border:1px dashed var(--border-strong);border-radius:11px;font-size:11px;color:var(--muted)}
  .sim-preset-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .sim-preset-actions .btn{height:38px;font-size:13px;padding:0 10px}
  .sim-divider{border:0;border-top:1px solid var(--border);margin:18px 0}
  .sim-field{margin-bottom:18px}
  .sim-label-row{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:9px;font-size:12px;font-weight:600;color:var(--muted)}
  .sim-label-row label{flex:1}
  .sim-input-wrap{position:relative}
  .sim-unit{position:absolute;top:50%;transform:translateY(-50%);color:var(--gold);font-family:var(--mono);font-size:12px;font-weight:600;pointer-events:none}
  .sim-unit.left{left:11px}.sim-unit.right{right:11px}
  .sim-num{width:138px;height:36px;border-radius:10px;text-align:right;font-family:var(--mono);font-size:13px;font-weight:600;-moz-appearance:textfield}
  .sim-num.pad-left{padding-left:26px}.sim-num.pad-right{padding-right:26px}
  .sim-num::-webkit-inner-spin-button,.sim-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
  .sim-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:7px;border-radius:99px;outline:0;cursor:pointer;border:1px solid rgba(15,61,54,.2);background:linear-gradient(90deg,#0F3D36 0%,#10B981 var(--p,0%),color-mix(in srgb,var(--muted) 26%,transparent) var(--p,0%))}
  .sim-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:linear-gradient(135deg,#10B981,#0F3D36);border:2px solid var(--card-solid);box-shadow:0 2px 10px var(--glow);transition:transform .15s}
  .sim-range::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:linear-gradient(135deg,#10B981,#0F3D36);border:2px solid var(--card-solid);box-shadow:0 2px 10px var(--glow)}
  .sim-range::-moz-range-track{height:6px;border-radius:99px;background:color-mix(in srgb,var(--muted) 26%,transparent)}
  .sim-range::-moz-range-progress{height:6px;border-radius:99px;background:linear-gradient(90deg,#0F3D36,#10B981)}
  .sim-range:hover::-webkit-slider-thumb{transform:scale(1.2)}
  .sim-range:focus-visible{box-shadow:0 0 0 3px var(--glow)}
  .sim-fill-btn{margin-top:10px;width:100%;height:36px;font-size:12px;border-style:dashed}
  .sim-hint{display:block;margin-top:6px;font-size:11px;color:var(--muted);font-family:var(--mono)}
  .sim-switch{display:flex;align-items:center;gap:12px;margin-bottom:18px;cursor:pointer;font-size:13px;font-weight:600}
  .sim-switch input{position:absolute;opacity:0;pointer-events:none}
  .sim-track{position:relative;flex:none;width:44px;height:24px;border-radius:99px;background:color-mix(in srgb,var(--muted) 30%,transparent);border:1px solid var(--border);transition:background .25s}
  .sim-track::after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .25s}
  .sim-switch input:checked + .sim-track{background:linear-gradient(135deg,#10B981,#0F3D36)}
  .sim-switch input:checked + .sim-track::after{transform:translateX(20px)}
  .sim-switch input:focus-visible + .sim-track{box-shadow:0 0 0 3px var(--glow)}
  .sim-result{display:grid;gap:14px}
  .sim-result-top{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap}
  .sim-eyebrow{display:block;font-size:12px;font-weight:600;color:var(--muted);margin-bottom:6px;overflow-wrap:anywhere}
  .sim-duration{font-family:var(--mono);font-size:30px;font-weight:700;line-height:1.25;color:var(--accent-text);font-variant-numeric:tabular-nums}
  .sim-date-box{text-align:right}
  .sim-date-box strong{font-family:var(--mono);font-size:18px;font-weight:600}
  .sim-progress-label{font-size:12px;color:var(--muted)}
  .sim-compare{font-size:13px;line-height:1.55;padding:12px 14px;border-radius:12px;background:color-mix(in srgb,var(--gold) 9%,transparent);border:1px solid color-mix(in srgb,var(--gold) 26%,transparent)}
  .sim-compare.bad{background:color-mix(in srgb,var(--warn) 11%,transparent);border-color:color-mix(in srgb,var(--warn) 34%,transparent)}
  .sim-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  .sim-kpis .kpi-value{font-size:20px;margin:12px 0 6px;overflow-wrap:anywhere}
  .sim-grid{grid-template-columns:minmax(290px,.85fr) minmax(0,1.55fr);gap:16px}
  .sim-controls,.sim-result,.sim-output>.card{border-radius:20px;border:1px solid var(--border);box-shadow:inset 0 1px 0 rgba(255,255,255,.035)}
  .sim-controls{padding:18px}
  .sim-control-section{padding:14px;border:1px solid var(--border);border-radius:16px;background:var(--field);margin-bottom:13px}
  .sim-num{height:39px;width:148px;padding-right:13px;border-radius:999px;border-color:var(--border-strong);background:color-mix(in srgb,var(--primary) 8%,var(--card-solid));color:var(--text);font-size:13px}
  .sim-num.pad-left{padding-left:29px}.sim-num.pad-right{padding-right:30px}
  .sim-unit{z-index:1}
  .sim-control-section h3{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
  .sim-scenario-buttons{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px}
  .sim-scenario-button{padding:8px 5px;border:1px solid var(--border);border-radius:10px;background:var(--field);color:var(--muted);font-size:10px;font-weight:700;cursor:pointer;transition:all .2s}
  .sim-scenario-button:hover,.sim-scenario-button.active{border-color:var(--border-strong);background:var(--hover);color:var(--text);box-shadow:0 6px 16px var(--glow)}
  .sim-output{gap:14px}
  .sim-kpis .card{padding:15px;border-radius:17px}
  .sim-milestones{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}
  .sim-milestone{padding:11px 12px;border:1px solid var(--border);border-radius:13px;background:var(--field)}
  .sim-milestone span{display:block;color:var(--muted);font-size:10px}
  .sim-milestone strong{display:block;margin-top:6px;color:var(--accent-text);font:600 12px var(--mono);overflow-wrap:anywhere}
  .sim-empty{display:grid;place-items:center;height:100%;color:var(--muted);font-size:13px;text-align:center}
  @media(max-width:1100px){.sim-kpis{grid-template-columns:1fr}}
  @media(max-width:960px){.sim-grid{grid-template-columns:1fr}}
  @media(max-width:520px){.sim-presets{grid-template-columns:1fr}.sim-num{width:118px}.sim-duration{font-size:28px}.sim-date-box{text-align:left}}
  `;

  /* ==========================================================================
     GoalSimulator: UI controller
     ========================================================================== */
  class GoalSimulator {
    constructor() {
      this.store = new GoalStore();
      this.goals = this.store.read();
      this.activeId = null;
      this.state = { ...DEFAULTS };
      this.chart = null;
      this.raf = 0;
      this.el = { fields: {} };
    }

    mount() {
      let host = document.getElementById('simulator-module');
      if (!host) {
        host = document.createElement('section');
        host.id = 'simulator-module';
        const anchor = document.getElementById('analytics-module');
        if (anchor) anchor.after(host);
        else (document.querySelector('main') || document.body).appendChild(host);
      }
      host.classList.remove('module-slot');
      host.classList.add('sim');
      host.innerHTML = this.template();

      if (!document.getElementById('simulator-styles')) {
        const style = document.createElement('style');
        style.id = 'simulator-styles';
        style.textContent = STYLES;
        document.head.appendChild(style);
      }

      if (!this.cacheElements(host)) {
        console.warn('VaultFlow: simulator markup is incomplete; module initialization was skipped.');
        return;
      }
      this.bindEvents();
      this.chart = this.buildChart();
      this.applyTheme(false);
      this.syncAll();
      this.renderPresets();
      this.renderScenarioButtons();
      this.updateBalanceHint();
      this.render();

      document.addEventListener(EVENT_THEME, () => this.applyTheme(true));
      document.addEventListener(EVENT_DATA, () => this.updateBalanceHint());
    }

    /* ---------- Markup ---------- */
    fieldTemplate(f) {
      const { min, max, step } = LIMITS[f.key];
      const quick = f.quickFill
        ? `<button class="btn sim-fill-btn" id="sim-fill-balance" type="button"><iconify-icon icon="lucide:arrow-down-to-line"></iconify-icon>Mevcut Kasadan Aktar</button>
           <span class="sim-hint" id="sim-balance-hint"></span>`
        : '';
      return `<div class="sim-field">
        <div class="sim-label-row">
          <label for="sim-${f.key}-num">${f.label}</label>
          <div class="sim-input-wrap">
            <span class="sim-unit ${f.side}">${f.unit}</span>
            <input class="input sim-num pad-${f.side}" id="sim-${f.key}-num" type="number" inputmode="decimal" min="${min}" max="${max}" step="${f.key === 'horizon' ? step : 'any'}">
          </div>
        </div>
        <input class="sim-range" id="sim-${f.key}-range" type="range" min="${min}" max="${max}" step="${step}" aria-label="${f.label}">
        ${quick}
      </div>`;
    }

    template() {
      return `
      <div class="section-head">
        <h2><iconify-icon icon="lucide:chart-no-axes-column-increasing"></iconify-icon>Gelecek Projeksiyonu &amp; Simülasyon</h2>
        <p>Aylık birikim, getiri ve enflasyon varsayımlarını değiştirerek farklı vadeleri karşılaştırın.</p>
      </div>
      <div class="sim-grid">
        <div class="card sim-controls">
          <div class="sim-control-section">
            <h3>Senaryo Seçimi <span class="sub-badge">CANLI</span></h3>
            <div class="sim-scenario-buttons" id="sim-scenario-presets" role="group" aria-label="Projeksiyon senaryosu">
              <button type="button" class="sim-scenario-button" data-scenario="conservative">Muhafazakâr</button>
              <button type="button" class="sim-scenario-button" data-scenario="balanced">Dengeli</button>
              <button type="button" class="sim-scenario-button" data-scenario="growth">Agresif Büyüme</button>
            </div>
          </div>
          <div class="sim-control-section">
          <h3>Kayıtlı Hedefler <span id="sim-preset-count"></span></h3>
          <div class="sim-presets" id="sim-presets"></div>
          <div class="sim-preset-actions">
            <button class="btn" id="sim-new-btn" type="button"><iconify-icon icon="lucide:plus"></iconify-icon>Yeni Hedef</button>
            <button class="btn" id="sim-save-btn" type="button"><iconify-icon icon="lucide:save"></iconify-icon><span id="sim-save-label">Hedefi Kaydet</span></button>
          </div>
          </div>
          <hr class="sim-divider">
          <label class="sim-switch">
            <input type="checkbox" id="sim-inflation-toggle">
            <span class="sim-track"></span>
            <span>Enflasyonu hesaba kat (reel alım gücü)</span>
          </label>
          <div id="sim-inflation-wrap">${this.fieldTemplate(INFLATION_FIELD)}</div>
          <div class="sim-field">
            <div class="sim-label-row"><label for="sim-name">Hedef Adı</label></div>
            <input class="input" id="sim-name" type="text" maxlength="40" placeholder="Örn. Acil Durum Fonu, Yeni Ekipman" autocomplete="off">
          </div>
          ${FIELDS.map((f) => this.fieldTemplate(f)).join('')}
        </div>

        <div class="sim-output">
          <div class="card sim-result">
            <div class="sim-result-top">
              <div>
                <span class="sim-eyebrow" id="sim-result-title"></span>
                <div class="sim-duration" id="sim-duration">—</div>
              </div>
              <div class="sim-date-box">
                <span class="sim-eyebrow">Tahmini Tamamlanma</span>
                <strong id="sim-date">—</strong>
              </div>
            </div>
            <div>
              <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" id="sim-progress"><div class="meter-fill" id="sim-progress-bar"></div></div>
              <span class="sim-progress-label" id="sim-progress-label"></span>
            </div>
            <p class="sim-compare" id="sim-compare"></p>
          </div>

          <div class="sim-kpis">
            <article class="card kpi" style="--c:#10B981">
              <div class="kpi-head"><span>Pasif Getiri Kazancı</span><span class="kpi-chip"><iconify-icon icon="lucide:sparkles"></iconify-icon></span></div>
              <div class="kpi-value" id="sim-kpi-interest">₺0,00</div>
              <div class="kpi-sub" id="sim-kpi-interest-sub"></div>
            </article>
            <article class="card kpi" style="--c:#2DD4BF">
              <div class="kpi-head"><span>Tahmini Toplam Birikim</span><span class="kpi-chip"><iconify-icon icon="lucide:landmark"></iconify-icon></span></div>
              <div class="kpi-value" id="sim-kpi-final">₺0,00</div>
              <div class="kpi-sub" id="sim-kpi-final-sub"></div>
            </article>
            <article class="card kpi" style="--c:#0F3D36">
              <div class="kpi-head"><span>Reel Alım Gücü</span><span class="kpi-chip"><iconify-icon icon="lucide:coins"></iconify-icon></span></div>
              <div class="kpi-value" id="sim-kpi-principal">₺0,00</div>
              <div class="kpi-sub" id="sim-kpi-principal-sub"></div>
            </article>
          </div>

          <div class="card">
            <div class="chart-head"><h3>Canlı Projeksiyon Sahnesi</h3><span id="sim-chart-sub"></span></div>
            <div class="chart-box"><canvas id="sim-canvas" role="img" aria-label="Faizsiz birikim ve bileşik getiri projeksiyon grafiği"></canvas></div>
            <div class="sim-milestones" id="sim-milestones" aria-label="Yıllık kilometre taşları"></div>
          </div>
        </div>
      </div>`;
    }

    cacheElements(host) {
      if (!host) return false;
      const $ = (id) => host.querySelector(`#${id}`);
      [...FIELDS, INFLATION_FIELD].forEach((f) => {
        this.el.fields[f.key] = { num: $(`sim-${f.key}-num`), range: $(`sim-${f.key}-range`) };
      });
      ['name', 'inflation-toggle', 'inflation-wrap', 'presets', 'preset-count', 'new-btn', 'save-btn', 'save-label',
        'fill-balance', 'balance-hint', 'result-title', 'duration', 'date', 'progress', 'progress-bar', 'progress-label',
        'compare', 'kpi-principal', 'kpi-principal-sub', 'kpi-interest', 'kpi-interest-sub', 'kpi-final', 'kpi-final-sub',
        'chart-sub', 'canvas', 'scenario-presets', 'milestones'
      ].forEach((id) => { this.el[id] = $(`sim-${id}`); });
      return Object.values(this.el).every(Boolean)
        && Object.values(this.el.fields).every(({ num, range }) => Boolean(num && range));
    }

    /* ---------- Events ---------- */
    bindEvents() {
      [...FIELDS, INFLATION_FIELD].forEach(({ key }) => {
        const { num, range } = this.el.fields[key];
        if (!num || !range) return;
        range.addEventListener('input', () => this.setValue(key, parseFloat(range.value), 'range'));
        num.addEventListener('input', () => {
          const value = parseFloat(num.value);
          if (Number.isFinite(value)) this.setValue(key, value, 'number');
        });
        num.addEventListener('change', () => this.syncControl(key));
      });

      this.el.name?.addEventListener('input', () => {
        this.state.name = this.el.name.value;
        this.schedule();
      });

      this.el['inflation-toggle']?.addEventListener('change', () => {
        this.state.inflationOn = this.el['inflation-toggle'].checked;
        this.schedule();
      });

      this.el['fill-balance']?.addEventListener('click', () => this.fillFromBalance());
      this.el['new-btn']?.addEventListener('click', () => this.startNewGoal());
      this.el['save-btn']?.addEventListener('click', () => this.saveGoal());
      this.el.presets?.addEventListener('click', (event) => {
        const remove = event.target?.closest?.('[data-remove]');
        const load = event.target?.closest?.('[data-load]');
        if (remove) this.removeGoal(remove.dataset.remove);
        else if (load) this.loadGoal(load.dataset.load);
      });
      this.el['scenario-presets']?.addEventListener('click', (event) => {
        const button = event.target?.closest?.('[data-scenario]');
        const scenario = SCENARIOS[button?.dataset?.scenario];
        if (!scenario) return;
        Object.assign(this.state, scenario, { inflationOn: true });
        this.syncAll();
        this.renderScenarioButtons();
        this.schedule();
      });
    }

    fillRange(range) {
      if (!range) return;
      const span = Number(range.max) - Number(range.min);
      const ratio = span ? ((Number(range.value) - Number(range.min)) / span) * 100 : 0;
      range.style.setProperty('--p', `${clamp(ratio, 0, 100)}%`);
    }

    setValue(key, raw, source) {
      const { min, max } = LIMITS[key];
      const value = clamp(key === 'horizon' ? Math.round(raw) : raw, min, max);
      const { num, range } = this.el.fields[key];
      this.state[key] = value;
      if (!num || !range) return;
      if (source === 'range') num.value = value;
      else range.value = value;
      this.fillRange(range);
      this.schedule();
    }

    /** Pushes the stored state value into both the number box and the slider */
    syncControl(key) {
      const { num, range } = this.el.fields[key];
      if (!num || !range) return;
      num.value = this.state[key];
      range.value = this.state[key];
      this.fillRange(range);
    }

    syncAll() {
      [...FIELDS, INFLATION_FIELD].forEach(({ key }) => this.syncControl(key));
      this.el.name.value = this.state.name;
      this.el['inflation-toggle'].checked = this.state.inflationOn;
    }

    updateBalanceHint() {
      this.el['balance-hint'].textContent = `Güncel net bakiye: ${money.format(readNetBalance())}`;
    }

    fillFromBalance() {
      const balance = readNetBalance();
      if (balance <= 0) {
        showToast('Aktarılabilecek pozitif bir net bakiye bulunamadı.', '#FB923C', 'lucide:alert-triangle');
        return;
      }
      const amount = Math.min(Math.floor(balance * 100) / 100, LIMITS.initial.max);
      this.state.initial = amount;
      this.syncControl('initial');
      this.schedule();
      showToast(`Net bakiye (${money.format(amount)}) başlangıç birikimine aktarıldı.`, '#10B981', 'lucide:check-circle-2');
    }

    /* ---------- Presets ---------- */
    snapshot() {
      return normalizeGoal({ ...this.state, id: this.activeId || uid() });
    }

    saveGoal() {
      const goal = this.snapshot();
      const previousGoals = [...this.goals];
      const previousActiveId = this.activeId;
      const index = this.goals.findIndex((g) => g.id === this.activeId);
      if (index >= 0) {
        this.goals[index] = goal;
      } else if (this.goals.length >= MAX_GOALS) {
        showToast('En fazla 3 hedef kaydedebilirsiniz. Birini silin veya kayıtlı bir hedefi güncelleyin.', '#FB923C', 'lucide:alert-triangle');
        return;
      } else {
        this.goals.push(goal);
        this.activeId = goal.id;
      }
      if (!this.store.write(this.goals)) {
        this.goals = previousGoals;
        this.activeId = previousActiveId;
        showToast('Hedef kaydedilemedi.', '#F43F5E', 'lucide:alert-circle');
        return;
      }
      document.dispatchEvent(new CustomEvent(EVENT_MODULES));
      this.renderPresets();
      showToast(index >= 0 ? 'Hedef güncellendi.' : 'Hedef kaydedildi.', '#10B981', 'lucide:check-circle-2');
    }

    loadGoal(id) {
      const goal = this.goals.find((g) => g.id === id);
      if (!goal) return;
      this.activeId = id;
      this.state = { ...goal };
      this.syncAll();
      this.renderPresets();
      this.schedule();
    }

    removeGoal(id) {
      const previous = this.goals;
      const previousActiveId = this.activeId;
      this.goals = this.goals.filter((g) => g.id !== id);
      if (this.activeId === id) this.activeId = null;
      if (!this.store.write(this.goals)) {
        this.goals = previous;
        this.activeId = previousActiveId;
        showToast('Kayıtlı hedef silinemedi.', '#F43F5E', 'lucide:alert-circle');
        return;
      }
      document.dispatchEvent(new CustomEvent(EVENT_MODULES));
      this.renderPresets();
      showToast('Kayıtlı hedef silindi.', '#F43F5E', 'lucide:trash-2');
    }

    startNewGoal() {
      this.activeId = null;
      this.state = { ...DEFAULTS };
      this.syncAll();
      this.renderPresets();
      this.schedule();
    }

    renderPresets() {
      const chips = this.goals.map((g) => `
        <div class="sim-chip-wrap ${g.id === this.activeId ? 'active' : ''}">
          <button type="button" class="sim-chip" data-load="${escapeHTML(g.id)}" title="${escapeHTML(g.name)}">${escapeHTML(g.name)}</button>
          <button type="button" class="sim-chip-x" data-remove="${escapeHTML(g.id)}" aria-label="Hedefi sil"><iconify-icon icon="lucide:x"></iconify-icon></button>
        </div>`);
      const slots = Array.from({ length: MAX_GOALS - this.goals.length }, () => '<div class="sim-slot">Boş slot</div>');
      this.el.presets.innerHTML = chips.concat(slots).join('');
      this.el['preset-count'].textContent = `(${this.goals.length}/${MAX_GOALS})`;
      this.el['save-label'].textContent = this.activeId ? 'Hedefi Güncelle' : 'Hedefi Kaydet';
      this.renderScenarioButtons();
    }

    renderScenarioButtons() {
      const activeScenario = this.state.inflationOn
        ? Object.entries(SCENARIOS).find(([, values]) =>
          Object.entries(values).every(([key, value]) => Number(this.state[key]) === value)
        )?.[0]
        : undefined;
      this.el['scenario-presets']?.querySelectorAll('[data-scenario]').forEach((button) => {
        button.classList.toggle('active', button.dataset.scenario === activeScenario);
        button.setAttribute('aria-pressed', String(button.dataset.scenario === activeScenario));
      });
    }

    /* ---------- Rendering ---------- */
    schedule() {
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.render();
      });
    }

    render() {
      const p = this.state;
      const sim = simulate(p);
      this.renderScenarioButtons();
      const reached = sim.reach !== null;
      const horizonMonths = p.horizon * 12;
      const row = sim.rows[Math.min(horizonMonths, sim.rows.length - 1)];
      const now = new Date();
      const goalName = (p.name || '').trim() || 'Hedefiniz';

      // Headline result
      this.el['result-title'].textContent = `“${goalName}” hedefine ulaşma süreniz`;
      if (reached) {
        this.el.duration.textContent = sim.reach === 0 ? 'Hedefe ulaşıldı' : formatDuration(sim.reach);
        this.el.date.textContent = sim.reach === 0
          ? 'Şimdi'
          : addMonths(now, sim.reach).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
      } else {
        this.el.duration.textContent = 'Ulaşılamıyor';
        this.el.date.textContent = '—';
      }

      // Progress of the starting savings towards the target
      const progress = clamp((p.initial / p.target) * 100, 0, 100);
      this.el['progress-bar'].style.width = `${Math.max(progress, 2)}%`;
      this.el.progress.setAttribute('aria-valuenow', String(Math.round(progress)));
      this.el['progress-label'].textContent = progress >= 100
        ? 'Başlangıç birikiminiz hedef tutara zaten ulaşmış durumda.'
        : `Başlangıç birikiminiz hedefin %${percent.format(progress)}'i kadar.`;

      // Interest vs. plain saving comparison note
      const compare = this.el.compare;
      compare.classList.toggle('bad', !reached);
      if (!reached) {
        compare.textContent = 'Bu parametrelerle hedefe 100 yıl içinde ulaşılamıyor. Aylık tasarrufu veya getiri oranını artırmayı deneyin.';
      } else if (sim.plainReach === null) {
        compare.textContent = 'Faizsiz birikimle hedefe 100 yıl içinde ulaşılamazdı; bileşik getiri hedefi mümkün kılıyor.';
      } else if (sim.plainReach - sim.reach > 0) {
        compare.textContent = `Faizsiz birikimle hedef ${formatDuration(sim.plainReach)} sürerdi. Bileşik getiri size ${formatDuration(sim.plainReach - sim.reach)} kazandırıyor.`;
      } else {
        compare.textContent = 'Bu parametrelerde getirinin hedefe ulaşma süresine etkisi bulunmuyor.';
      }

      // Projection KPIs at the selected horizon; goal timing remains available above.
      const principal = row.principal;
      const interest = Math.max(0, row.growth - principal);
      const realBalance = p.inflationOn ? row.growthReal : row.growth;
      this.el['kpi-principal'].textContent = money.format(realBalance);
      this.el['kpi-principal-sub'].textContent = p.inflationOn
        ? `${p.horizon} yıl sonunda bugünkü alım gücü`
        : 'Enflasyon hesaba katılmadı · nominal değer';
      this.el['kpi-interest'].textContent = money.format(interest);
      this.el['kpi-interest-sub'].textContent = principal > 0
        ? `${p.horizon} yıl · yatırılan ana paranın %${percent.format((interest / principal) * 100)}'i`
        : 'Henüz ana para yok';
      this.el['kpi-final'].textContent = money.format(row.growth);
      this.el['kpi-final-sub'].textContent = `${p.horizon} yıl · aylık ${money0.format(p.monthly)} ek birikim`;

      const modeText = p.inflationOn ? 'Bugünkü alım gücüyle' : 'Nominal değerler';
      this.el['chart-sub'].textContent = `${modeText} · ${p.horizon} yıllık vade`;
      this.renderMilestones(sim, p.horizon);
      this.updateChart(sim, horizonMonths, now);
    }

    renderMilestones(sim, horizon) {
      if (!this.el.milestones) return;
      const milestoneYears = [1, 3, 5];
      this.el.milestones.innerHTML = milestoneYears.map((year) => {
        const row = sim.rows[Math.min(year * 12, sim.rows.length - 1)];
        const value = this.state.inflationOn ? row.growthReal : row.growth;
        return `<div class="sim-milestone"><span>${year}. Yıl${year > horizon ? ' · vade sonrası' : ''}</span><strong>${money0.format(value)}</strong></div>`;
      }).join('');
    }

    /* ---------- Chart ---------- */
    buildChart() {
      const canvas = this.el.canvas;
      if (!canvas) return null;
      if (typeof Chart === 'undefined') {
        if (canvas.parentElement) canvas.parentElement.innerHTML = '<div class="sim-empty">Grafik kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin.</div>';
        return null;
      }
      const gradient = (chart, rgb, top, bottom) => {
        const { ctx, chartArea } = chart;
        if (!chartArea) return `rgba(${rgb}, ${top})`;
        const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
        g.addColorStop(0, `rgba(${rgb}, ${top})`);
        g.addColorStop(1, `rgba(${rgb}, ${bottom})`);
        return g;
      };
      return new Chart(canvas, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            {
              label: 'Bileşik Getiri ile Büyüme', data: [], borderColor: '#10B981', borderWidth: 3, tension: 0.35,
              pointRadius: 0, pointHoverRadius: 5, fill: true, order: 1,
              backgroundColor: (ctx) => gradient(ctx.chart, '16, 185, 129', 0.34, 0.02)
            },
            {
              label: 'Sadece Birikim (Faizsiz)', data: [], borderColor: '#F97316', borderWidth: 2.5, tension: 0.2,
              pointRadius: 0, pointHoverRadius: 5, fill: true, order: 2,
              backgroundColor: (ctx) => gradient(ctx.chart, '249, 115, 22', 0.2, 0.01)
            },
            {
              label: 'Hedef Tutar', data: [], borderColor: '#94A3B8', borderDash: [6, 6], borderWidth: 1.5,
              pointRadius: 0, pointHoverRadius: 0, fill: false, order: 3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          animation: { duration: 350, easing: 'easeOutQuart' },
          scales: {
            x: { grid: { color: cssVar('--grid') }, border: { display: false }, ticks: { maxTicksLimit: 8, maxRotation: 0 } },
            y: { beginAtZero: true, border: { display: false }, ticks: { callback: (value) => `₺${compact.format(value)}` } }
          },
          plugins: {
            legend: { labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 16 } },
            tooltip: {
              enabled: false,
              external: (context) => this.renderExternalTooltip(context),
              padding: 12, cornerRadius: 10, boxPadding: 5, borderWidth: 1, usePointStyle: true,
              callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${money.format(ctx.parsed.y)}` }
            }
          }
        }
      });
    }

    renderExternalTooltip({ chart, tooltip }) {
      const parent = chart.canvas?.parentElement;
      if (!parent || !tooltip) return;
      let element = parent.querySelector('.chartjs-tooltip');
      if (!element) {
        element = document.createElement('div');
        element.className = 'chartjs-tooltip';
        element.setAttribute('role', 'status');
        parent.appendChild(element);
      }
      if (!tooltip.opacity) {
        element.classList.remove('visible');
        return;
      }

      element.replaceChildren();
      const title = document.createElement('div');
      title.className = 'chartjs-tooltip-title';
      title.textContent = (tooltip.title || []).join(' ');
      element.appendChild(title);
      (tooltip.dataPoints || []).forEach((point, index) => {
        const row = document.createElement('div');
        row.className = 'chartjs-tooltip-line';
        const swatch = document.createElement('span');
        swatch.className = 'chartjs-tooltip-swatch';
        swatch.style.background = point.dataset.borderColor;
        const text = document.createElement('span');
        text.textContent = tooltip.body?.[index]?.lines?.[0] || `${point.dataset.label}: ${point.formattedValue}`;
        row.append(swatch, text);
        element.appendChild(row);
      });

      const { offsetLeft: left, offsetTop: top } = chart.canvas;
      element.style.left = `${left + tooltip.caretX}px`;
      element.style.top = `${top + tooltip.caretY + 12}px`;
      element.classList.add('visible');
    }

    /** Re-reads the CSS variables so the chart follows Light/Dark mode */
    applyTheme(animate) {
      if (!this.chart) return;
      const text = cssVar('--chart-text');
      const ink = cssVar('--text');
      const grid = cssVar('--grid');
      const surface = cssVar('--card-solid');
      const opts = this.chart.options;
      opts.scales.x.ticks.color = text;
      opts.scales.y.ticks.color = text;
      opts.scales.y.grid.color = grid;
      opts.scales.x.grid.color = grid;
      opts.plugins.legend.labels.color = text;
      Object.assign(opts.plugins.tooltip, {
        backgroundColor: surface, titleColor: ink, bodyColor: text, borderColor: cssVar('--border-strong')
      });
      this.chart.data.datasets[2].borderColor = text;
      this.chart.update(animate ? undefined : 'none');
    }

    updateChart(sim, horizon, now) {
      if (!this.chart) return;
      const real = this.state.inflationOn;
      const rows = sim.rows.slice(0, horizon + 1);
      const { datasets } = this.chart.data;
      this.chart.data.labels = rows.map((r) => monthLabel(now, r.month));
      datasets[0].data = rows.map((r) => round2(real ? r.growthReal : r.growth));
      datasets[1].data = rows.map((r) => round2(real ? r.plainReal : r.plain));
      datasets[2].data = rows.map(() => this.state.target);
      this.chart.update();
    }
  }

  /* ---------- Bootstrap ---------- */
  const start = () => new GoalSimulator().mount();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
