'use strict';

/* ==========================================================================
   VaultFlow - Module 5: Smart Budget & Spending Limits
   Vanilla JS. Reads current-month expenses from vaultflow_data_v1 and keeps
   category limits in localStorage under vaultflow_budgets.
   ========================================================================== */
(() => {
  const BUDGET_KEY = 'vaultflow_budgets';
  const BUDGET_MIGRATION_KEY = 'vaultflow_budget_defaults_v2_migrated';
  const DATA_KEY = 'vaultflow_data_v1';
  const EVENT_DATA = 'vaultflow:data-changed'; // fired by charts.js storage bridge
  const EVENT_MODULES = 'vaultflow:modules-changed';
  const WARN_AT = 80;
  const RANK = { safe: 0, warn: 1, over: 2 };
  const STATUS_TEXT = { safe: 'Güvende', warn: 'Sınıra Yakın %80+', over: 'Limit Aşıldı' };

  /** Expense categories (names must match the ones used by app.js) */
  const CATEGORIES = {
    'Kira & Aidat': { icon: 'lucide:home', color: '#F43F5E' },
    'Market & Gıda': { icon: 'lucide:shopping-cart', color: '#60A5FA' },
    'Faturalar': { icon: 'lucide:zap', color: '#3B82F6' },
    'Ulaşım': { icon: 'lucide:bus', color: '#38BDF8' },
    'Teknoloji & Abonelik': { icon: 'lucide:cpu', color: '#38BDF8' },
    'Yatırım': { icon: 'lucide:trending-up', color: '#3B82F6' },
    'Kira & Sabit': { icon: 'lucide:house', color: '#FB7185' },
    'Eğlence & Sosyal': { icon: 'lucide:party-popper', color: '#C084FC' },
    'Diğer': { icon: 'lucide:ellipsis', color: '#94A3B8' }
  };

  const DEFAULT_LIMITS = {
    'Kira & Aidat': 18000,
    'Market & Gıda': 5000,
    'Faturalar': 2500,
    'Ulaşım': 1200,
    'Teknoloji & Abonelik': 1000,
    'Yatırım': 8000,
    'Diğer': 1500,
    'Kira & Sabit': 16000,
    'Eğlence & Sosyal': 2500
  };

  /* ---------- Utilities ---------- */
  const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const percent = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const signedMoney = (value) => (value < 0 ? '−' : '') + money.format(Math.abs(value));
  const toMonthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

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

  /** Current-month expense totals per category, read straight from localStorage */
  const readMonthlySpending = () => {
    const month = toMonthKey(new Date());
    const spent = {};
    try {
      const items = JSON.parse(localStorage.getItem(DATA_KEY));
      if (Array.isArray(items)) {
        items.forEach((t) => {
          if (t.type === 'expense' && String(t.date).startsWith(month)) {
            spent[t.category] = (spent[t.category] || 0) + (Number(t.amount) || 0);
          }
        });
      }
    } catch (error) { /* unreadable data is treated as no spending */ }
    return spent;
  };

  /* ==========================================================================
     BudgetStore: category limits persisted in localStorage
     ========================================================================== */
  const sanitize = (raw) => {
    const out = {};
    Object.keys(CATEGORIES).forEach((name) => {
      const value = Number(raw && raw[name]);
      if (Number.isFinite(value) && value > 0) out[name] = Math.round(value * 100) / 100;
    });
    return out;
  };

  class BudgetStore {
    read() {
      try {
        const raw = localStorage.getItem(BUDGET_KEY);
        if (raw === null) {
          const seed = { ...DEFAULT_LIMITS };
          if (this.write(seed)) localStorage.setItem(BUDGET_MIGRATION_KEY, '1');
          return seed;
        }
        const limits = sanitize(JSON.parse(raw));
        if (localStorage.getItem(BUDGET_MIGRATION_KEY) !== '1') {
          let migrated = false;
          Object.entries(DEFAULT_LIMITS).forEach(([name, value]) => {
            if (!(name in limits)) {
              limits[name] = value;
              migrated = true;
            }
          });
          if (!migrated || this.write(limits)) localStorage.setItem(BUDGET_MIGRATION_KEY, '1');
        }
        return limits;
      } catch (error) {
        return { ...DEFAULT_LIMITS };
      }
    }

    write(limits) {
      try {
        localStorage.setItem(BUDGET_KEY, JSON.stringify(limits));
        document.dispatchEvent(new CustomEvent(EVENT_MODULES));
        return true;
      } catch (error) {
        return false;
      }
    }
  }

  /* ==========================================================================
     Calculation engine (pure)
     ========================================================================== */
  const analyze = (limits, spent, now) => {
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysLeft = daysInMonth - now.getDate() + 1; // today included

    const rows = Object.entries(limits).map(([name, limit]) => {
      const used = spent[name] || 0;
      const ratio = (used / limit) * 100;
      const remaining = limit - used;
      const status = ratio >= 100 ? 'over' : ratio >= WARN_AT ? 'warn' : 'safe';
      return { name, limit, used, ratio, remaining, status, daily: Math.max(0, remaining) / daysLeft };
    }).sort((a, b) => b.ratio - a.ratio);

    const total = rows.reduce((sum, r) => sum + r.limit, 0);
    const used = rows.reduce((sum, r) => sum + r.used, 0);
    const remaining = total - used;
    const unbudgeted = Object.entries(spent)
      .filter(([name]) => !(name in limits))
      .reduce((sum, [, value]) => sum + value, 0);
    const exceeded = rows.filter((r) => r.status === 'over').length;
    // Health score = remaining budget share minus 10 points per exceeded category
    const score = total > 0 ? clamp(Math.round((remaining / total) * 100) - exceeded * 10, 0, 100) : 0;

    return {
      rows, total, used, remaining, unbudgeted, score, daysLeft,
      usage: total > 0 ? (used / total) * 100 : 0,
      daily: Math.max(0, remaining) / daysLeft,
      monthPct: (now.getDate() / daysInMonth) * 100
    };
  };

  /* ==========================================================================
     Styles (theme-aware, uses the global CSS variables only)
     ========================================================================== */
  const STYLES = `
  #budgets-module.bud{display:block}
  .bud-kpis{margin-bottom:22px}
  .bud-grid{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(250px,.72fr);gap:16px;align-items:start}
  .bud-side{display:grid;gap:18px}
  .bud-side h3,.bud-main h3{font-size:15px;font-weight:700;margin-bottom:12px}
  .bud-daily-value{font-family:var(--mono);font-size:30px;font-weight:600;margin:6px 0 4px;color:var(--accent-text);font-variant-numeric:tabular-nums}
  .bud-sub{font-size:12px;color:var(--muted);line-height:1.5}
  .bud-pace{display:grid;gap:6px;margin-top:16px;font-size:12px;color:var(--muted)}
  .bud-pace .meter{margin:0}
  .bud-add{display:grid;gap:10px}
  .bud-add[hidden],.bud-note[hidden]{display:none}
  .bud-limit-wrap{position:relative}
  .bud-limit-wrap span{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--gold);font-family:var(--mono);font-size:12px;font-weight:600;pointer-events:none}
  .bud-limit-wrap .input{padding-left:30px;font-family:var(--mono);font-weight:600}
  .bud-limit-wrap .input:focus,.bud-input:focus{border-color:var(--primary);box-shadow:0 0 0 3px var(--glow)}
  .bud-controls{display:flex;align-items:center;gap:6px;margin-top:12px}
  .bud-controls .bud-limit-wrap{flex:1;max-width:180px}
  .bud-controls .icon-btn{margin-left:auto}
  .bud-alerts{display:grid;gap:8px;margin-bottom:16px}
  .bud-alert{display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;font-size:13px;font-weight:600;border:1px solid transparent}
  .bud-alert.safe{color:var(--income);background:color-mix(in srgb,var(--income) 10%,transparent);border-color:color-mix(in srgb,var(--income) 28%,transparent)}
  .bud-alert.warn{color:var(--warn);background:color-mix(in srgb,var(--warn) 11%,transparent);border-color:color-mix(in srgb,var(--warn) 32%,transparent)}
  .bud-alert.over{color:var(--expense);background:color-mix(in srgb,var(--expense) 11%,transparent);border-color:color-mix(in srgb,var(--expense) 32%,transparent)}
  .bud-list{list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
  .bud-row{min-width:0;padding:16px;border-radius:18px;background:var(--card);border:1px solid var(--border);transition:transform .25s,border-color .25s,box-shadow .25s}
  .bud-row:hover{transform:translateY(-3px);border-color:var(--border-strong);box-shadow:0 12px 28px rgba(37,99,235,.11)}
  .bud-row.warn{border-color:color-mix(in srgb,var(--warn) 45%,transparent)}
  .bud-row.over{border-color:color-mix(in srgb,var(--expense) 50%,transparent);box-shadow:0 0 22px color-mix(in srgb,var(--expense) 14%,transparent)}
  .bud-top{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;margin-bottom:14px}
  .bud-icon{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:19px;padding:0}
  .bud-title strong{display:block;font-size:12px;margin-bottom:4px}
  .bud-title small{font-size:10px;color:var(--muted);font-family:var(--mono)}
  .bud-pill{font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;white-space:nowrap}
  .bud-pill.safe{color:var(--income);background:color-mix(in srgb,var(--income) 14%,transparent)}
  .bud-pill.warn{color:var(--warn);background:color-mix(in srgb,var(--warn) 15%,transparent)}
  .bud-pill.over{color:var(--expense);background:color-mix(in srgb,var(--expense) 15%,transparent)}
  .bud-input{width:100%;height:34px;border-radius:9px;padding:0 8px 0 25px;font-family:var(--mono);font-size:11px;font-weight:600;text-align:right}
  .bud-limit-step{width:27px;height:27px;flex:none;border:1px solid var(--border);border-radius:8px;background:var(--field);color:var(--accent-text);font-weight:700;cursor:pointer}
  .bud-limit-step:hover{border-color:var(--primary);background:var(--hover)}
  .bud-row .meter{margin:0}
  .bud-meta{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:9px;font-size:12px;color:var(--muted)}
  .bud-meta .neg{color:var(--expense);font-weight:700}
  #budgets-module .meter-fill{transition:width .8s cubic-bezier(.22,1,.36,1),background-color .3s ease,background-image .3s ease}
  #budgets-module .meter-fill.safe{background:linear-gradient(90deg,#2563EB,#60A5FA)}
  #budgets-module .meter-fill.warn{background:linear-gradient(90deg,#F59E0B,#FBBF24)}
  #budgets-module .meter-fill.over{background:linear-gradient(90deg,#F43F5E,#FB7185)}
  #budgets-module .meter-fill.pace{background:linear-gradient(90deg,#3B82F6,#38BDF8)}
  .bud-health-card{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(180px,.6fr);align-items:center;gap:18px;margin:0 0 16px;padding:18px 20px;border-radius:19px;border:1px solid var(--border)}
  .bud-health-copy strong{display:block;font:600 19px var(--mono);font-variant-numeric:tabular-nums}
  .bud-health-copy span{display:block;margin-top:5px;color:var(--muted);font-size:11px}
  .bud-ticks{display:grid;grid-template-columns:repeat(32,minmax(2px,1fr));gap:3px;height:42px;align-items:end}
  .bud-tick{height:60%;border-radius:999px;background:var(--border);transition:background .35s ease,transform .35s ease}
  .bud-tick:nth-child(3n){height:82%}.bud-tick:nth-child(5n){height:100%}
  .bud-tick.filled.safe{background:linear-gradient(180deg,#60A5FA,#2563EB)}
  .bud-tick.filled.warn{background:linear-gradient(180deg,#FBBF24,#F59E0B)}
  .bud-tick.filled.over{background:linear-gradient(180deg,#FB7185,#F43F5E)}
  .bud-empty{text-align:center;padding:36px 10px;color:var(--muted);font-size:13px}
  @media(max-width:960px){.bud-grid{grid-template-columns:1fr}}
  @media(max-width:640px){
    .bud-health-card{grid-template-columns:1fr}
    .bud-list{grid-template-columns:1fr}
  }
  `;

  /* ==========================================================================
     BudgetManager: UI controller
     ========================================================================== */
  class BudgetManager {
    constructor() {
      this.store = new BudgetStore();
      this.limits = this.store.read();
      this.lastStatus = {};
      this.armed = false; // toasts only after the first full page load
      this.el = {};
    }

    mount() {
      let host = document.getElementById('budgets-module');
      if (!host) {
        host = document.createElement('section');
        host.id = 'budgets-module';
        host.className = 'reveal';
        host.style.setProperty('--d', 9);
        const simulator = document.getElementById('simulator-module');
        const analytics = document.getElementById('analytics-module');
        if (simulator) simulator.before(host);
        else if (analytics) analytics.after(host);
        else (document.querySelector('main') || document.body).appendChild(host);
      }
      host.classList.add('bud');
      host.innerHTML = this.template();

      if (!document.getElementById('budgets-styles')) {
        const style = document.createElement('style');
        style.id = 'budgets-styles';
        style.textContent = STYLES;
        document.head.appendChild(style);
      }

      const ids = ['kpi-total', 'kpi-used', 'kpi-used-sub', 'kpi-remaining', 'kpi-remaining-sub', 'kpi-score', 'score-bar',
        'score-label', 'daily-value', 'daily-sub', 'month-label', 'month-bar', 'use-label', 'use-bar', 'form', 'category',
        'limit', 'form-note', 'alerts', 'list', 'health-ticks', 'remaining-label'];
      ids.forEach((id) => { this.el[id] = host.querySelector(`#bud-${id}`); });
      if (!Object.values(this.el).every(Boolean)) {
        console.warn('VaultFlow: budget markup is incomplete; module initialization was skipped.');
        return;
      }

      this.bindEvents();
      this.render(false);

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { this.armed = true; });
      } else {
        this.armed = true;
      }
      document.addEventListener(EVENT_DATA, () => this.render(true));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.render(false); });
    }

    template() {
      return `
      <div class="section-head">
        <h2><iconify-icon icon="lucide:gauge"></iconify-icon>Kategori Bütçe Limitleri</h2>
        <p>Bu ayki harcamalarınız kategori limitlerinizle otomatik karşılaştırılır.</p>
      </div>
      <div class="kpi-grid bud-kpis">
        <article class="card kpi" style="--c:#3B82F6">
          <div class="kpi-head"><span>Toplam Bütçe</span><span class="kpi-chip"><iconify-icon icon="lucide:wallet"></iconify-icon></span></div>
          <div class="kpi-value" id="bud-kpi-total">₺0,00</div>
          <div class="kpi-sub">Tüm kategori limitlerinin toplamı</div>
        </article>
        <article class="card kpi" style="--c:#F43F5E">
          <div class="kpi-head"><span>Harcanan Tutar</span><span class="kpi-chip"><iconify-icon icon="lucide:trending-down"></iconify-icon></span></div>
          <div class="kpi-value" id="bud-kpi-used">₺0,00</div>
          <div class="kpi-sub" id="bud-kpi-used-sub"></div>
        </article>
        <article class="card kpi" style="--c:#10B981">
          <div class="kpi-head"><span>Kalan Tutar</span><span class="kpi-chip"><iconify-icon icon="lucide:piggy-bank"></iconify-icon></span></div>
          <div class="kpi-value" id="bud-kpi-remaining">₺0,00</div>
          <div class="kpi-sub" id="bud-kpi-remaining-sub"></div>
        </article>
        <article class="card kpi" style="--c:#2DD4BF">
          <div class="kpi-head"><span>Genel Bütçe Sağlık Skoru</span><span class="kpi-chip"><iconify-icon icon="lucide:heart-pulse"></iconify-icon></span></div>
          <div class="kpi-value" id="bud-kpi-score">%0</div>
          <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="meter-fill" id="bud-score-bar"></div></div>
          <div class="kpi-sub" id="bud-score-label"></div>
        </article>
      </div>

      <article class="card bud-health-card">
        <div class="bud-health-copy"><strong id="bud-remaining-label">Kalan limit ₺0,00</strong><span>Genel bütçe sağlığı · 32 kademeli kullanım göstergesi</span></div>
        <div class="bud-ticks" id="bud-health-ticks" role="img" aria-label="Genel bütçe sağlık göstergesi"></div>
      </article>

      <div class="bud-grid">
        <div class="card bud-main">
          <h3>Kategori Limitleri</h3>
          <div class="bud-alerts" id="bud-alerts"></div>
          <ul class="bud-list" id="bud-list"></ul>
        </div>
        <div class="bud-side">
          <div class="card">
            <h3>Günlük Güvenli Harcama Limiti</h3>
            <div class="bud-daily-value" id="bud-daily-value">₺0,00</div>
            <div class="bud-sub" id="bud-daily-sub"></div>
            <div class="bud-pace">
              <span id="bud-month-label"></span>
              <div class="meter"><div class="meter-fill pace" id="bud-month-bar"></div></div>
              <span id="bud-use-label"></span>
              <div class="meter"><div class="meter-fill" id="bud-use-bar"></div></div>
            </div>
          </div>
          <div class="card">
            <h3>Yeni Bütçe Limiti</h3>
            <form class="bud-add" id="bud-form" novalidate>
              <select class="input" id="bud-category" aria-label="Kategori"></select>
              <div class="bud-limit-wrap"><span>₺</span><input class="input" id="bud-limit" type="number" min="1" step="any" inputmode="decimal" placeholder="Aylık limit" aria-label="Aylık limit"></div>
              <button class="btn btn-primary" type="submit"><iconify-icon icon="lucide:plus"></iconify-icon>Bütçe Ekle</button>
            </form>
            <p class="bud-sub bud-note" id="bud-form-note" hidden>Tüm kategoriler için bütçe tanımlı.</p>
          </div>
        </div>
      </div>`;
    }

    bindEvents() {
      this.el.form?.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = this.el.category.value;
        const value = parseFloat(this.el.limit.value);
        if (!name) return;
        if (!Number.isFinite(value) || value <= 0) {
          showToast('Lütfen geçerli bir limit tutarı girin.', '#F43F5E', 'lucide:alert-circle');
          return;
        }
        if (!this.setLimit(name, value)) return;
        this.el.limit.value = '';
        showToast(`${name} için bütçe eklendi.`, '#10B981', 'lucide:check-circle-2');
      });

      this.el.list?.addEventListener('change', (event) => {
        const input = event.target?.closest?.('[data-limit]');
        if (!input) return;
        const value = parseFloat(input.value);
        if (!Number.isFinite(value) || value <= 0) {
          showToast('Limit sıfırdan büyük olmalıdır.', '#F43F5E', 'lucide:alert-circle');
          this.render(false);
          return;
        }
        if (!this.setLimit(input.dataset.limit, value)) return;
        showToast(`${input.dataset.limit} limiti güncellendi.`, '#10B981', 'lucide:check-circle-2');
      });

      this.el.list?.addEventListener('click', (event) => {
        const step = event.target?.closest?.('[data-limit-step]');
        if (step) {
          const row = step.closest('.bud-row');
          const input = row?.querySelector('[data-limit]');
          if (!input) return;
          const base = Number(input.value) || Number(input.dataset.current) || 500;
          const value = Math.max(1, base + Number(step.dataset.limitStep) * 500);
          if (this.setLimit(input.dataset.limit, value)) {
            showToast(`${input.dataset.limit} limiti güncellendi.`, '#10B981', 'lucide:check-circle-2');
          }
          return;
        }
        const button = event.target?.closest?.('[data-remove]');
        if (!button) return;
        const name = button.dataset.remove;
        const previous = this.limits[name];
        delete this.limits[name];
        if (!this.store.write(this.limits)) {
          this.limits[name] = previous;
          showToast('Bütçe limiti kaldırılamadı.', '#F43F5E', 'lucide:alert-circle');
          this.render(false);
          return;
        }
        this.render(false);
        showToast(`${name} bütçesi kaldırıldı.`, '#F43F5E', 'lucide:trash-2');
      });
    }

    setLimit(name, value) {
      if (!(name in CATEGORIES)) return false;
      const previous = this.limits[name];
      this.limits[name] = Math.round(value * 100) / 100;
      if (!this.store.write(this.limits)) {
        if (previous === undefined) delete this.limits[name];
        else this.limits[name] = previous;
        showToast('Bütçe limiti kaydedilemedi.', '#F43F5E', 'lucide:alert-circle');
        this.render(false);
        return false;
      }
      this.render(false);
      return true;
    }

    setFill(el, pct, status) {
      if (!el) return;
      el.style.width = `${clamp(pct, 0, 100)}%`;
      el.className = `meter-fill ${status}`;
    }

    /* ---------- Rendering ---------- */
    render(notify) {
      const data = analyze(this.limits, readMonthlySpending(), new Date());
      const hasBudget = data.rows.length > 0;
      const scoreStatus = data.score >= 70 ? 'safe' : data.score >= 40 ? 'warn' : 'over';
      const usageStatus = data.usage >= 100 ? 'over' : data.usage >= WARN_AT ? 'warn' : 'safe';

      // Summary cards
      this.el['kpi-total'].textContent = money.format(data.total);
      this.el['kpi-used'].textContent = money.format(data.used);
      this.el['kpi-used-sub'].textContent = data.unbudgeted > 0
        ? `Bütçesiz kategorilerde ayrıca ${money.format(data.unbudgeted)} harcama var`
        : 'Bu ay bütçeli kategorilerdeki harcama';
      this.el['kpi-remaining'].textContent = signedMoney(data.remaining);
      this.el['kpi-remaining'].style.color = data.remaining < 0 ? 'var(--expense)' : '';
      this.el['kpi-remaining-sub'].textContent = data.remaining < 0 ? 'Toplam bütçe aşıldı' : `Ayın bitmesine ${data.daysLeft} gün kaldı`;
      this.el['kpi-score'].textContent = hasBudget ? `%${data.score}` : '—';
      this.setFill(this.el['score-bar'], hasBudget ? data.score : 0, scoreStatus);
      this.el['score-label'].textContent = !hasBudget
        ? 'Skor için en az bir bütçe limiti tanımlayın'
        : { safe: 'Sağlıklı: bütçeniz kontrol altında', warn: 'Dikkat: bütçeniz zorlanıyor', over: 'Riskli: bütçe sınırlarını aşıyorsunuz' }[scoreStatus];
      this.el['remaining-label'].textContent = `Kalan limit ${signedMoney(data.remaining)}`;
      const filledTicks = Math.round((hasBudget ? data.score : 0) / 100 * 32);
      this.el['health-ticks'].innerHTML = Array.from({ length: 32 }, (_, index) =>
        `<span class="bud-tick ${index < filledTicks ? `filled ${scoreStatus}` : ''}"></span>`
      ).join('');
      this.el['health-ticks'].setAttribute('aria-label', `Bütçe sağlık skoru yüzde ${hasBudget ? data.score : 0}`);

      // Daily safe spending limit
      this.el['daily-value'].textContent = hasBudget ? money.format(data.daily) : '—';
      this.el['daily-sub'].textContent = !hasBudget
        ? 'Henüz bütçe tanımlanmadı.'
        : data.remaining <= 0
          ? 'Toplam bütçe doldu; bu ay yeni harcama yapmamanız önerilir.'
          : `Ayın bitmesine ${data.daysLeft} gün kaldı (bugün dahil). Kalan ${money.format(data.remaining)} bu hızla harcanırsa bütçe aşılmaz.`;
      this.el['month-label'].textContent = `Ayın %${percent.format(data.monthPct)}'i geçti`;
      this.setFill(this.el['month-bar'], data.monthPct, 'pace');
      this.el['use-label'].textContent = `Bütçenin %${percent.format(data.usage)}'i harcandı`;
      this.setFill(this.el['use-bar'], data.usage, usageStatus);

      this.renderAlerts(data);
      this.renderList(data);
      this.renderForm();
      if (notify && this.armed) this.notifyChanges(data);
      this.lastStatus = Object.fromEntries(data.rows.map((r) => [r.name, r.status]));
    }

    renderAlerts(data) {
      if (!data.rows.length) {
        this.el.alerts.innerHTML = '';
        return;
      }
      const items = data.rows.filter((r) => r.status !== 'safe').map((r) => (r.status === 'over'
        ? `<div class="bud-alert over"><iconify-icon icon="lucide:alert-circle"></iconify-icon><span>${escapeHTML(r.name)} limiti aşıldı: ${money.format(-r.remaining)} fazla harcama.</span></div>`
        : `<div class="bud-alert warn"><iconify-icon icon="lucide:alert-triangle"></iconify-icon><span>${escapeHTML(r.name)} limitinin %${percent.format(r.ratio)}'ine ulaştı; kalan ${money.format(r.remaining)}.</span></div>`));
      this.el.alerts.innerHTML = items.length
        ? items.join('')
        : '<div class="bud-alert safe"><iconify-icon icon="lucide:check-circle-2"></iconify-icon><span>Tüm kategoriler güvenli sınırlar içinde.</span></div>';
    }

    rowTemplate(r) {
      const meta = CATEGORIES[r.name];
      const name = escapeHTML(r.name);
      const tail = r.remaining < 0
        ? `<span class="neg">Aşım: ${money.format(-r.remaining)}</span>`
        : `<span>Kalan: ${money.format(r.remaining)}</span>`;
      const daily = r.remaining > 0 ? `Günlük güvenli ≈ ${money.format(r.daily)}` : 'Günlük güvenli: ₺0,00';
      return `<li class="bud-row ${r.status}">
        <div class="bud-top">
          <span class="badge bud-icon" style="--c:${meta.color}"><iconify-icon icon="${meta.icon}"></iconify-icon></span>
          <div class="bud-title"><strong>${name}</strong><small>${money.format(r.used)} / ${money.format(r.limit)}</small></div>
          <span class="bud-pill ${r.status}">${STATUS_TEXT[r.status]}</span>
        </div>
        <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(r.ratio))}"><div class="meter-fill ${r.status}" data-w="${clamp(r.ratio, 0, 100)}"></div></div>
        <div class="bud-meta"><span>%${percent.format(r.ratio)} kullanıldı</span>${tail}<span>${daily}</span></div>
        <div class="bud-controls">
          <button class="bud-limit-step" type="button" data-limit-step="-1" aria-label="${name} limitini 500 TL azalt">−</button>
          <label class="bud-limit-wrap"><span>₺</span><input class="input bud-input" type="number" min="1" step="any" value="${r.limit}" data-current="${r.limit}" data-limit="${name}" aria-label="${name} aylık limiti"></label>
          <button class="bud-limit-step" type="button" data-limit-step="1" aria-label="${name} limitini 500 TL artır">+</button>
          <button class="icon-btn" type="button" data-remove="${name}" aria-label="${name} bütçesini kaldır"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>
        </div>
      </li>`;
    }

    renderList(data) {
      if (!this.el.list) return;
      if (!data.rows.length) {
        this.el.list.innerHTML = '<li class="bud-empty">Henüz bütçe limiti tanımlamadınız. Soldaki formdan ilk limitinizi ekleyin.</li>';
        return;
      }
      this.el.list.innerHTML = data.rows.map((r) => this.rowTemplate(r)).join('');
      // Two frames so the width transition runs from 0 on freshly created bars
      requestAnimationFrame(() => requestAnimationFrame(() => {
        this.el.list?.querySelectorAll('.meter-fill[data-w]').forEach((bar) => { bar.style.width = `${bar.dataset.w}%`; });
      }));
    }

    renderForm() {
      const free = Object.keys(CATEGORIES).filter((name) => !(name in this.limits));
      const previous = this.el.category.value;
      this.el.category.innerHTML = free.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('');
      if (free.includes(previous)) this.el.category.value = previous;
      this.el.form.hidden = free.length === 0;
      this.el['form-note'].hidden = free.length > 0;
    }

    /** Toast when a category gets worse after new transactions arrive */
    notifyChanges(data) {
      data.rows.forEach((r) => {
        const before = this.lastStatus[r.name];
        if (before === undefined || RANK[r.status] <= RANK[before]) return;
        if (r.status === 'over') showToast(`${r.name} bütçesi aşıldı!`, '#F43F5E', 'lucide:alert-circle');
        else showToast(`${r.name} limitinin %${Math.round(r.ratio)}'ine ulaştı.`, '#FB923C', 'lucide:alert-triangle');
      });
    }
  }

  /* ---------- Bootstrap ---------- */
  const start = () => new BudgetManager().mount();
  if (document.getElementById('analytics-module') || document.readyState !== 'loading') start();
  else document.addEventListener('DOMContentLoaded', start);
})();
