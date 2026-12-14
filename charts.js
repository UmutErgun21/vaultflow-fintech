'use strict';

/* ==========================================================================
   VaultFlow - Stage 2 enhancements
   Live analytics (Chart.js), theme manager, KPI count-up, list animations,
   sample data reset. Works alongside the untouched Stage 1 app.js.
   ========================================================================== */
(() => {
  const DATA_KEY = 'vaultflow_data_v1';
  const RESET_FLAG = 'vaultflow_reset_done';
  const EVENT_DATA = 'vaultflow:data-changed';
  const EVENT_THEME = 'vaultflow:theme-changed';
  const EVENT_UPDATED = 'vaultflow:updated';

  const CATEGORY_COLORS = {
    'Maaş': '#10B981',
    'Freelance/Ek Gelir': '#0F766E',
    'Kira & Aidat': '#F97316',
    'Market & Gıda': '#34D399',
    'Faturalar': '#0F3D36',
    'Ulaşım': '#A7F3D0',
    'Teknoloji & Abonelik': '#059669',
    'Yatırım': '#064E3B',
    'Diğer': '#94A3B8'
  };

  const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const rateFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const compactFmt = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const rgbFromHex = (hex) => hex.match(/[a-f\d]{2}/gi).map((part) => parseInt(part, 16)).join(', ');

  /** Reads transactions straight from localStorage (single source of truth) */
  const readTransactions = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(DATA_KEY));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  };

  /** Small toast helper that reuses the .toast styles from index.html */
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

  /* ------------------------------------------------------------------------
     Storage bridge: same-tab writes do not fire the native "storage" event,
     so writes to the VaultFlow data key are wrapped to emit a custom event.
     ------------------------------------------------------------------------ */
  const installStorageBridge = () => {
    const nativeSet = Storage.prototype.setItem;
    const nativeRemove = Storage.prototype.removeItem;
    const notify = (storage, key, operation) => {
      const storageKey = String(key);
      if (storageKey.startsWith('vaultflow_') && storage === window.localStorage) {
        document.dispatchEvent(new CustomEvent(EVENT_UPDATED, { detail: { key: storageKey, operation } }));
      }
      if (storageKey === DATA_KEY && storage === window.localStorage) {
        document.dispatchEvent(new CustomEvent(EVENT_DATA));
      }
    };
    Storage.prototype.setItem = function (key, value) {
      nativeSet.call(this, key, value);
      notify(this, key, 'set');
    };
    Storage.prototype.removeItem = function (key) {
      nativeRemove.call(this, key);
      notify(this, key, 'remove');
    };
  };

  /* ------------------------------------------------------------------------
     KPI count-up: watches the KPI elements that app.js writes to and animates
     from the previously shown value to the new one.
     ------------------------------------------------------------------------ */
  class KpiCountUp {
    constructor(ids) {
      this.items = ids
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((el) => ({ el, shown: 0, written: null, frame: 0, isRate: false }));
      this.items.forEach((item) => {
        new MutationObserver(() => this.onChange(item))
          .observe(item.el, { childList: true, characterData: true, subtree: true });
      });
    }

    parse(text) {
      const negative = /[−-]/.test(text);
      const value = parseFloat(text.replace(/[^\d,]/g, '').replace(',', '.'));
      return Number.isFinite(value) ? (negative ? -value : value) : null;
    }

    format(item, value) {
      if (item.isRate) return `%${rateFmt.format(value)}`;
      return (value < 0 ? '−' : '') + moneyFmt.format(Math.abs(value));
    }

    onChange(item) {
      const { el } = item;
      const finalText = el.textContent;
      if (finalText === item.written) return; // our own animation frame
      const target = this.parse(finalText);
      if (target === null) return;

      item.isRate = finalText.trim().startsWith('%');
      cancelAnimationFrame(item.frame);
      const from = item.shown;
      if (reducedMotion || from === target) {
        item.shown = target;
        item.written = finalText;
        return;
      }

      const startText = this.format(item, from);
      item.written = startText;
      el.textContent = startText;

      const duration = 950;
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - t, 3);
        const value = from + (target - from) * eased;
        const output = t < 1 ? this.format(item, value) : finalText;
        item.shown = t < 1 ? value : target;
        item.written = output;
        el.textContent = output;
        if (t < 1) item.frame = requestAnimationFrame(tick);
      };
      item.frame = requestAnimationFrame(tick);
    }
  }

  /* ------------------------------------------------------------------------
     Transaction list animations: staggered intro on first render and a
     slide-in highlight for newly added rows only.
     ------------------------------------------------------------------------ */
  class ListAnimator {
    constructor(listId) {
      this.list = document.getElementById(listId);
      if (!this.list) return;
      this.known = new Set(readTransactions().map((t) => t.id));
      this.pending = new Set();
      this.introDone = false;

      document.addEventListener(EVENT_DATA, () => {
        const ids = readTransactions().map((t) => t.id);
        ids.forEach((id) => { if (!this.known.has(id)) this.pending.add(id); });
        this.known = new Set(ids);
      });
      new MutationObserver(() => this.onRender()).observe(this.list, { childList: true });
    }

    onRender() {
      const rows = [...this.list.querySelectorAll('.tx')];
      if (!rows.length) return;
      if (!this.introDone) {
        this.introDone = true;
        rows.forEach((row, index) => {
          row.style.setProperty('--i', index);
          row.classList.add('tx-intro');
        });
        this.pending.clear();
        return;
      }
      rows.forEach((row) => {
        const button = row.querySelector('[data-delete]');
        if (button && this.pending.has(button.dataset.delete)) row.classList.add('tx-new');
      });
      this.pending.clear();
    }
  }

  /* ------------------------------------------------------------------------
     Sample data reset: clears the data key and reloads so app.js re-seeds.
     ------------------------------------------------------------------------ */
  const initReset = () => {
    const button = document.getElementById('reset-data-btn');
    if (button) {
      button.addEventListener('click', () => {
        const message = 'Tüm işlemleriniz silinecek ve örnek veriler geri yüklenecek. Devam etmek istiyor musunuz?';
        if (!window.confirm(message)) return;
        try {
          sessionStorage.setItem(RESET_FLAG, '1');
          localStorage.removeItem(DATA_KEY);
        } catch (error) { /* storage unavailable */ }
        window.location.reload();
      });
    }
    try {
      if (sessionStorage.getItem(RESET_FLAG)) {
        sessionStorage.removeItem(RESET_FLAG);
        showToast('Örnek veriler geri yüklendi.', '#D4AF37', 'lucide:rotate-ccw');
      }
    } catch (error) { /* storage unavailable */ }
  };

  /* ------------------------------------------------------------------------
     Live analytics (Chart.js)
     ------------------------------------------------------------------------ */
  const gradientFill = (chart, rgb, topAlpha, bottomAlpha) => {
    const { ctx, chartArea } = chart;
    if (!chartArea) return `rgba(${rgb}, ${topAlpha})`;
    const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
    gradient.addColorStop(0, `rgba(${rgb}, ${topAlpha})`);
    gradient.addColorStop(1, `rgba(${rgb}, ${bottomAlpha})`);
    return gradient;
  };

  /** Draws the total expense in the middle of the doughnut */
  const centerTextPlugin = {
    id: 'centerText',
    afterDraw(chart) {
      if (!chart.$theme || !chart.chartArea) return;
      const { ctx, chartArea } = chart;
      const cx = (chartArea.left + chartArea.right) / 2;
      const cy = (chartArea.top + chartArea.bottom) / 2;
      const arc = chart.getDatasetMeta(0).data[0];
      const inner = arc ? arc.innerRadius : 80;
      const activeIndex = chart.$activeIndex;
      const active = Number.isInteger(activeIndex) && activeIndex >= 0;
      const amountValue = active ? chart.$categoryTotals?.[activeIndex] || 0 : chart.$total || 0;
      const amount = moneyFmt.format(amountValue);
      const label = active ? chart.data.labels[activeIndex] : 'Toplam Gider';
      const percent = active && chart.$total ? `%${rateFmt.format(amountValue / chart.$total * 100)}` : '';
      const size = Math.max(10, Math.min(18, (inner * 1.55) / (amount.length * 0.62)));
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = chart.$theme.text;
      ctx.font = "600 10px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText(label, cx, cy - (active ? size * 1.15 : size * 0.82));
      ctx.fillStyle = chart.$theme.ink;
      ctx.font = `600 ${size}px 'JetBrains Mono', monospace`;
      ctx.fillText(amount, cx, cy + (active ? 0 : size * 0.32));
      if (percent) {
        ctx.fillStyle = chart.$theme.text;
        ctx.font = "600 9px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(percent, cx, cy + size * 1.05);
      }
      ctx.restore();
    }
  };

  const summarize = (items) => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      return {
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        label: d.toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' }),
        income: 0,
        expense: 0
      };
    });
    const monthMap = new Map(months.map((m) => [m.key, m]));
    const byCategory = {};
    let totalExpense = 0;

    items.forEach((t) => {
      if (t.type === 'expense') {
        byCategory[t.category] = (byCategory[t.category] || 0) + t.amount;
        totalExpense += t.amount;
      }
      const month = monthMap.get(String(t.date).slice(0, 7));
      if (month && (t.type === 'income' || t.type === 'expense')) month[t.type] += Number(t.amount) || 0;
    });

    let balance = items.reduce((total, t) => {
      if (String(t.date).slice(0, 7) >= months[0].key) return total;
      if (t.type !== 'income' && t.type !== 'expense') return total;
      const amount = Number(t.amount) || 0;
      return total + (t.type === 'income' ? amount : -amount);
    }, 0);
    months.forEach((month) => {
      balance += month.income - month.expense;
      month.balance = Math.round(balance * 100) / 100;
    });

    const categories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
    return { categories, totalExpense, months };
  };

  const summarizeDashboardTrend = (items, period) => {
    const now = new Date();
    const starts = [];
    if (period === 'weekly') {
      const currentMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      currentMonday.setDate(currentMonday.getDate() - ((currentMonday.getDay() + 6) % 7));
      for (let offset = 11; offset >= 0; offset -= 1) {
        const start = new Date(currentMonday);
        start.setDate(start.getDate() - offset * 7);
        starts.push(start);
      }
    } else if (period === 'yearly') {
      for (let offset = 4; offset >= 0; offset -= 1) {
        starts.push(new Date(now.getFullYear() - offset, 0, 1));
      }
    } else {
      for (let offset = 11; offset >= 0; offset -= 1) {
        starts.push(new Date(now.getFullYear(), now.getMonth() - offset, 1));
      }
    }

    const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const firstStart = starts[0];
    const startKey = keyOf(firstStart);
    const buckets = starts.map((start) => ({
      start,
      key: keyOf(start),
      label: period === 'weekly'
        ? start.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
        : period === 'yearly'
          ? String(start.getFullYear())
          : start.toLocaleDateString('tr-TR', { month: 'short' }),
      income: 0,
      expense: 0,
      balance: 0
    }));

    let openingBalance = 0;
    items.forEach((transaction) => {
      const dateKey = String(transaction.date || '');
      const amount = Number(transaction.amount);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Number.isFinite(amount)) return;
      if (dateKey < startKey) {
        if (transaction.type === 'income') openingBalance += amount;
        else if (transaction.type === 'expense') openingBalance -= amount;
        return;
      }
      const date = new Date(`${dateKey}T00:00:00`);
      let index;
      if (period === 'weekly') {
        const calendarDays = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
          - Date.UTC(firstStart.getFullYear(), firstStart.getMonth(), firstStart.getDate())) / 86400000;
        index = Math.floor(calendarDays / 7);
      }
      else if (period === 'yearly') index = date.getFullYear() - firstStart.getFullYear();
      else index = (date.getFullYear() - firstStart.getFullYear()) * 12 + date.getMonth() - firstStart.getMonth();
      const bucket = buckets[index];
      if (!bucket) return;
      if (transaction.type === 'income') bucket.income += amount;
      else if (transaction.type === 'expense') bucket.expense += amount;
    });

    let runningBalance = openingBalance;
    buckets.forEach((bucket) => {
      runningBalance += bucket.income - bucket.expense;
      bucket.balance = Math.round(runningBalance * 100) / 100;
    });
    return buckets;
  };

  class AnalyticsCharts {
    constructor() {
      this.refs = {
        category: { canvas: document.getElementById('category-chart'), empty: document.getElementById('category-empty') },
        cashflow: { canvas: document.getElementById('cashflow-chart'), empty: document.getElementById('cashflow-empty') },
        balance: { canvas: document.getElementById('balance-chart'), empty: document.getElementById('balance-empty') },
        cockpitFlow: {
          canvas: document.getElementById('cockpit-cashflow-chart'),
          empty: document.getElementById('cockpit-cashflow-empty')
        },
        dashboardTrend: {
          canvas: document.getElementById('dashboard-trend-chart'),
          empty: document.getElementById('dashboard-trend-empty')
        },
        dashboardCategory: {
          canvas: document.getElementById('dashboard-category-chart'),
          empty: document.getElementById('dashboard-category-empty')
        }
      };
      if (!this.refs.category.canvas || !this.refs.category.empty
        || !this.refs.cashflow.canvas || !this.refs.cashflow.empty
        || !this.refs.balance.canvas || !this.refs.balance.empty
        || !this.refs.cockpitFlow.canvas || !this.refs.cockpitFlow.empty) return;

      if (typeof Chart === 'undefined') {
        Object.values(this.refs).forEach(({ canvas, empty }) => {
          canvas.style.opacity = '0';
          empty?.querySelector('span') && (empty.querySelector('span').textContent = 'Grafik kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin.');
          if (empty) empty.hidden = false;
        });
        return;
      }

      Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, sans-serif";
      Chart.defaults.font.size = 13;
      this.categoryChart = this.buildCategoryChart();
      this.cashChart = this.buildCashflowChart();
      this.balanceChart = this.buildBalanceChart();
      this.cockpitFlowChart = this.buildCockpitFlowChart();
      this.dashboardTrendPeriod = 'monthly';
      this.dashboardTrendChart = this.buildDashboardTrendChart();
      this.dashboardCategoryChart = this.buildDashboardCategoryChart();
      const categoryList = document.getElementById('dashboard-category-list');
      categoryList?.addEventListener('pointerover', (event) => {
        const row = event.target.closest('[data-chart-index]');
        if (row) this.setDashboardCategoryActive(Number(row.dataset.chartIndex));
      });
      categoryList?.addEventListener('focusin', (event) => {
        const row = event.target.closest('[data-chart-index]');
        if (row) this.setDashboardCategoryActive(Number(row.dataset.chartIndex));
      });
      categoryList?.addEventListener('pointerleave', () => this.setDashboardCategoryActive(null));
      categoryList?.addEventListener('focusout', (event) => {
        if (!categoryList.contains(event.relatedTarget)) this.setDashboardCategoryActive(null);
      });
      document.querySelectorAll('[data-trend-period]').forEach((button) => {
        button.addEventListener('click', () => {
          this.dashboardTrendPeriod = button.dataset.trendPeriod || 'monthly';
          document.querySelectorAll('[data-trend-period]').forEach((item) => {
            item.setAttribute('aria-pressed', String(item === button));
          });
          this.refreshDashboardCharts();
        });
      });
      this.applyTheme(false);
      this.refresh();

      document.addEventListener(EVENT_DATA, () => this.refresh());
      document.addEventListener(EVENT_THEME, () => this.applyTheme(true));
    }

    tooltipBase() {
      return {
        enabled: false,
        external: (context) => this.renderExternalTooltip(context),
        padding: 12, cornerRadius: 10, boxPadding: 5, borderWidth: 1, usePointStyle: true
      };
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
        const color = point.dataset.backgroundColor;
        const fallback = point.dataset.label === 'Gelir' ? '#10B981'
          : point.dataset.label === 'Gider' ? '#F97316' : '#0F3D36';
        const swatchColor = Array.isArray(color) ? color[point.dataIndex] : color;
        swatch.style.background = point.chart.$categoryHex?.[point.dataIndex]
          || (typeof swatchColor === 'string' ? swatchColor : point.dataset.borderColor || fallback);
        const text = document.createElement('span');
        const line = tooltip.body?.[index]?.lines?.[0];
        text.textContent = line || `${point.dataset.label || point.label}: ${point.formattedValue}`;
        row.append(swatch, text);
        element.appendChild(row);
      });

      const { offsetLeft: left, offsetTop: top } = chart.canvas;
      element.style.left = `${left + tooltip.caretX}px`;
      element.style.top = `${top + tooltip.caretY + 12}px`;
      element.classList.add('visible');
    }

    buildCategoryChart() {
      return new Chart(this.refs.category.canvas, {
        type: 'doughnut',
        data: {
          labels: [],
          datasets: [{
            data: [],
            backgroundColor: (ctx) => {
              const rgb = ctx.chart.$categoryRgb?.[ctx.dataIndex];
              return rgb ? gradientFill(ctx.chart, rgb, 0.98, 0.58) : '#0F3D36';
            },
            borderWidth: 3,
            hoverOffset: 10
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '70%',
          layout: { padding: 8 },
          animation: { duration: 900, easing: 'easeOutQuart' },
          plugins: {
            legend: { position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 14 } },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: {
                label: (ctx) => {
                  const total = ctx.chart.$total || 1;
                  const percent = (ctx.parsed / total) * 100;
                  return ` ${ctx.label}: ${moneyFmt.format(ctx.parsed)} (%${rateFmt.format(percent)})`;
                }
              }
            }
          }
        },
        plugins: [centerTextPlugin]
      });
    }

    buildCashflowChart() {
      return new Chart(this.refs.cashflow.canvas, {
        data: {
          labels: [],
          datasets: [
            {
              type: 'bar', label: 'Gelir', data: [], order: 2, borderRadius: 8, borderSkipped: false, maxBarThickness: 32,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '16, 185, 129', 0.95, 0.15)
            },
            {
              type: 'bar', label: 'Gider', data: [], order: 2, borderRadius: 8, borderSkipped: false, maxBarThickness: 32,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '249, 115, 22', 0.95, 0.15)
            },
            {
              type: 'line', label: 'Net Nakit Akışı', data: [], order: 1, tension: 0.4, borderWidth: 3, fill: true,
              borderColor: '#0F3D36', backgroundColor: (ctx) => gradientFill(ctx.chart, '15, 61, 54', 0.24, 0.015),
              pointRadius: 4, pointHoverRadius: 7, pointBorderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          animation: { duration: 900, easing: 'easeOutQuart' },
          scales: {
            x: { grid: { color: cssVar('--grid') }, border: { display: false } },
            y: { grid: { color: cssVar('--grid') }, border: { display: false }, ticks: { callback: (value) => `₺${compactFmt.format(value)}` } }
          },
          plugins: {
            legend: { labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 16 } },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${moneyFmt.format(ctx.parsed.y)}` }
            }
          }
        }
      });
    }

    buildBalanceChart() {
      return new Chart(this.refs.balance.canvas, {
        type: 'line',
        data: {
          labels: [],
          datasets: [{
            label: 'Toplam Bakiye',
            data: [],
            tension: 0.42,
            fill: true,
            borderWidth: 3,
            borderColor: '#6EE7B7',
            backgroundColor: (ctx) => gradientFill(ctx.chart, '110, 231, 183', 0.28, 0.015),
            pointRadius: 3,
            pointHoverRadius: 6,
            pointBorderWidth: 2,
            pointBackgroundColor: '#C8FFE5'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          animation: { duration: 850, easing: 'easeOutQuart' },
          scales: {
            x: { grid: { display: false }, border: { display: false } },
            y: {
              grid: { color: cssVar('--grid') },
              border: { display: false },
              ticks: { maxTicksLimit: 4, callback: (value) => `₺${compactFmt.format(value)}` }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: { label: (ctx) => ` Bakiye: ${moneyFmt.format(ctx.parsed.y)}` }
            }
          }
        },
        plugins: [{
          id: 'balance-point-glow',
          afterDatasetsDraw: (chart) => {
            const points = chart.getDatasetMeta(0).data;
            const ctx = chart.ctx;
            ctx.save();
            ctx.shadowBlur = 12;
            ctx.shadowColor = '#6EE7B7';
            points.forEach((point) => {
              const { x, y } = point.getProps(['x', 'y'], true);
              ctx.beginPath();
              ctx.arc(x, y, 3.5, 0, Math.PI * 2);
              ctx.fillStyle = '#D7FFEA';
              ctx.fill();
            });
            ctx.restore();
          }
        }]
      });
    }

    buildCockpitFlowChart() {
      return new Chart(this.refs.cockpitFlow.canvas, {
        type: 'bar',
        data: {
          labels: [],
          datasets: [
            {
              label: 'Gelir', data: [], borderRadius: 999, borderSkipped: false, maxBarThickness: 18,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '110, 231, 183', 0.98, 0.34)
            },
            {
              label: 'Gider', data: [], borderRadius: 999, borderSkipped: false, maxBarThickness: 18,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '19, 88, 65', 0.96, 0.36)
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          animation: { duration: 850, easing: 'easeOutQuart' },
          scales: {
            x: { grid: { display: false }, border: { display: false } },
            y: {
              grid: { color: cssVar('--grid') },
              border: { display: false },
              ticks: { maxTicksLimit: 3, callback: (value) => `₺${compactFmt.format(value)}` }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${moneyFmt.format(ctx.parsed.y)}` }
            }
          }
        }
      });
    }

    buildDashboardTrendChart() {
      return new Chart(this.refs.dashboardTrend.canvas, {
        data: {
          labels: [],
          datasets: [
            {
              type: 'bar', label: 'Gelir', data: [], borderRadius: 6, borderSkipped: false, maxBarThickness: 15,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '110, 231, 183', 0.88, 0.3)
            },
            {
              type: 'bar', label: 'Gider', data: [], borderRadius: 6, borderSkipped: false, maxBarThickness: 15,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '249, 115, 22', 0.82, 0.26)
            },
            {
              type: 'line', label: 'Net Bakiye', data: [], yAxisID: 'y1', tension: 0.4, borderWidth: 2,
              borderColor: '#34D399', pointRadius: 2, pointHoverRadius: 5, fill: true,
              backgroundColor: (ctx) => gradientFill(ctx.chart, '110, 231, 183', 0.18, 0.01)
            }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 7, color: cssVar('--chart-text') } },
            y: { position: 'left', grid: { color: cssVar('--grid') }, border: { display: false }, ticks: { maxTicksLimit: 4, callback: (value) => `₺${compactFmt.format(value)}` } },
            y1: { position: 'right', grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 3, callback: (value) => `₺${compactFmt.format(value)}` } }
          },
          plugins: {
            legend: { labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 7, padding: 10, color: cssVar('--chart-text') } },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${moneyFmt.format(ctx.parsed.y)}` }
            }
          }
        }
      });
    }

    buildDashboardCategoryChart() {
      return new Chart(this.refs.dashboardCategory.canvas, {
        type: 'doughnut',
        data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderWidth: 0, borderRadius: 7, spacing: 4, hoverOffset: 4 }] },
        options: {
          responsive: true, maintainAspectRatio: false, cutout: '78%',
          onHover: (event, elements, chart) => {
            this.setDashboardCategoryActive(elements.length ? elements[0].index : null, chart);
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...this.tooltipBase(),
              callbacks: {
                label: (ctx) => {
                  const total = ctx.dataset.data.reduce((sum, value) => sum + value, 0) || 1;
                  return ` ${ctx.label}: ${moneyFmt.format(ctx.parsed)} (%${rateFmt.format(ctx.parsed / total * 100)})`;
                }
              }
            }
          }
        },
        plugins: [centerTextPlugin]
      });
    }

    setDashboardCategoryActive(index, chart = this.dashboardCategoryChart) {
      if (!chart) return;
      const activeIndex = Number.isInteger(index) && index >= 0 && index < chart.data.labels.length ? index : null;
      if (chart.$activeIndex === activeIndex) return;
      chart.$activeIndex = activeIndex;
      chart.draw();
      document.querySelectorAll('#dashboard-category-list [data-chart-index]').forEach((row) => {
        row.classList.toggle('is-active', Number(row.dataset.chartIndex) === activeIndex);
      });
    }

    /** Re-reads theme tokens from CSS variables and repaints every chart */
    applyTheme(animate) {
      const tokens = {
        text: cssVar('--chart-text'),
        ink: cssVar('--text'),
        grid: cssVar('--grid'),
        surface: cssVar('--card-solid'),
        border: cssVar('--border-strong')
      };
      const paintTooltip = (tooltip) => Object.assign(tooltip, {
        backgroundColor: tokens.surface, titleColor: tokens.ink, bodyColor: tokens.text, borderColor: tokens.border
      });

      const cat = this.categoryChart;
      cat.$theme = tokens;
      cat.options.plugins.legend.labels.color = tokens.text;
      paintTooltip(cat.options.plugins.tooltip);
      cat.data.datasets[0].borderColor = tokens.surface;

      const flow = this.cashChart;
      flow.$theme = tokens;
      flow.options.plugins.legend.labels.color = tokens.text;
      paintTooltip(flow.options.plugins.tooltip);
      flow.options.scales.x.ticks.color = tokens.text;
      flow.options.scales.x.grid.color = tokens.grid;
      flow.options.scales.y.ticks.color = tokens.text;
      flow.options.scales.y.grid.color = tokens.grid;
      flow.data.datasets[2].pointBorderColor = tokens.surface;

      const balance = this.balanceChart;
      balance.$theme = tokens;
      paintTooltip(balance.options.plugins.tooltip);
      balance.options.scales.x.ticks.color = tokens.text;
      balance.options.scales.y.ticks.color = tokens.text;
      balance.options.scales.y.grid.color = tokens.grid;
      balance.data.datasets[0].pointBorderColor = tokens.surface;

      const cockpitFlow = this.cockpitFlowChart;
      cockpitFlow.$theme = tokens;
      paintTooltip(cockpitFlow.options.plugins.tooltip);
      cockpitFlow.options.scales.x.ticks.color = tokens.text;
      cockpitFlow.options.scales.y.ticks.color = tokens.text;
      cockpitFlow.options.scales.y.grid.color = tokens.grid;

      const dashboardTrend = this.dashboardTrendChart;
      dashboardTrend.$theme = tokens;
      dashboardTrend.options.plugins.legend.labels.color = tokens.text;
      paintTooltip(dashboardTrend.options.plugins.tooltip);
      dashboardTrend.options.scales.x.ticks.color = tokens.text;
      dashboardTrend.options.scales.y.ticks.color = tokens.text;
      dashboardTrend.options.scales.y.grid.color = tokens.grid;
      dashboardTrend.options.scales.y1.ticks.color = tokens.text;
      const dashboardCategory = this.dashboardCategoryChart;
      dashboardCategory.$theme = tokens;
      paintTooltip(dashboardCategory.options.plugins.tooltip);
      dashboardCategory.data.datasets[0].borderColor = tokens.surface;

      const mode = animate ? undefined : 'none';
      cat.update(mode);
      flow.update(mode);
      balance.update(mode);
      cockpitFlow.update(mode);
      dashboardTrend.update(mode);
      dashboardCategory.update(mode);
    }

    setVisible(key, hasData) {
      this.refs[key].canvas.style.opacity = hasData ? '1' : '0';
      this.refs[key].empty.hidden = hasData;
    }

    refresh() {
      const { categories, totalExpense, months } = summarize(readTransactions());

      const cat = this.categoryChart;
      cat.data.labels = categories.map(([name]) => name);
      cat.data.datasets[0].data = categories.map(([, value]) => value);
      cat.$categoryHex = categories.map(([name]) => CATEGORY_COLORS[name] || CATEGORY_COLORS['Diğer']);
      cat.$categoryRgb = cat.$categoryHex.map(rgbFromHex);
      cat.$total = totalExpense;
      this.setVisible('category', categories.length > 0);
      cat.update();

      const flow = this.cashChart;
      flow.data.labels = months.map((m) => m.label);
      flow.data.datasets[0].data = months.map((m) => m.income);
      flow.data.datasets[1].data = months.map((m) => m.expense);
      flow.data.datasets[2].data = months.map((m) => Math.round((m.income - m.expense) * 100) / 100);
      this.setVisible('cashflow', months.some((m) => m.income || m.expense));
      flow.update();

      const balance = this.balanceChart;
      balance.data.labels = months.map((m) => m.label);
      balance.data.datasets[0].data = months.map((m) => m.balance);
      this.setVisible('balance', months.some((m) => m.income || m.expense));
      balance.update();

      const cockpitFlow = this.cockpitFlowChart;
      cockpitFlow.data.labels = months.map((m) => m.label);
      cockpitFlow.data.datasets[0].data = months.map((m) => m.income);
      cockpitFlow.data.datasets[1].data = months.map((m) => m.expense);
      this.setVisible('cockpitFlow', months.some((m) => m.income || m.expense));
      cockpitFlow.update();
      this.refreshDashboardCharts();
    }

    refreshDashboardCharts() {
      const items = readTransactions();
      const buckets = summarizeDashboardTrend(items, this.dashboardTrendPeriod);
      const trend = this.dashboardTrendChart;
      trend.data.labels = buckets.map((bucket) => bucket.label);
      trend.data.datasets[0].data = buckets.map((bucket) => Math.round(bucket.income * 100) / 100);
      trend.data.datasets[1].data = buckets.map((bucket) => Math.round(bucket.expense * 100) / 100);
      trend.data.datasets[2].data = buckets.map((bucket) => bucket.balance);
      this.setVisible('dashboardTrend', buckets.some((bucket) => bucket.income || bucket.expense));
      trend.update();

      const currentDate = new Date();
      const month = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
      const categoryTotals = new Map();
      items.forEach((transaction) => {
        if (transaction.type !== 'expense' || !String(transaction.date || '').startsWith(month)) return;
        const amount = Number(transaction.amount) || 0;
        categoryTotals.set(transaction.category, (categoryTotals.get(transaction.category) || 0) + amount);
      });
      const sortedCategories = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]);
      const total = sortedCategories.reduce((sum, [, amount]) => sum + amount, 0);
      const top = sortedCategories.slice(0, 4);
      const otherTotal = sortedCategories.slice(4).reduce((sum, [, amount]) => sum + amount, 0);
      if (otherTotal > 0) top.push(['Diğer kategoriler', otherTotal]);
      const category = this.dashboardCategoryChart;
      const colors = top.map(([name]) => CATEGORY_COLORS[name] || CATEGORY_COLORS['Diğer']);
      category.data.labels = top.map(([name]) => name);
      category.data.datasets[0].data = top.map(([, amount]) => Math.round(amount * 100) / 100);
      category.data.datasets[0].backgroundColor = colors;
      category.$categoryHex = colors;
      category.$categoryTotals = top.map(([, amount]) => amount);
      category.$total = total;
      category.$activeIndex = null;
      this.setVisible('dashboardCategory', top.length > 0);
      category.update();
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap (runs before app.js handles DOMContentLoaded)
     ------------------------------------------------------------------------ */
  installStorageBridge();
  initReset();
  new KpiCountUp([
    'kpi-balance', 'kpi-income', 'kpi-expense',
    'cockpit-balance', 'cockpit-income', 'cockpit-expense',
    'kpi-savings-rate'
  ]);
  new ListAnimator('transaction-list');
  new AnalyticsCharts();
})();
