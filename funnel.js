'use strict';

/* ==========================================================================
   VaultFlow - Revenue to savings conversion funnel
   ========================================================================== */
(() => {
  const DATA_KEY = 'vaultflow_data_v1';
  const EVENT_DATA = 'vaultflow:data-changed';
  const FIXED = new Set(['Kira & Aidat', 'Faturalar']);
  const VARIABLE = new Set(['Market & Gıda', 'Ulaşım', 'Teknoloji & Abonelik']);
  const REGULAR_INCOME = new Set(['Maaş']);
  const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const percent = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const readTransactions = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(DATA_KEY));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      console.warn('VaultFlow: funnel data could not be read.', error);
      return [];
    }
  };

  const monthKey = (offset) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  };

  const summarize = (items, month, filter) => {
    const totals = { income: 0, fixed: 0, variable: 0, investment: 0, other: 0 };
    items.forEach((transaction) => {
      if (!String(transaction.date || '').startsWith(month)) return;
      const amount = Number(transaction.amount);
      if (!Number.isFinite(amount) || amount <= 0) return;

      if (transaction.type === 'income') {
        if (filter !== 'income' || REGULAR_INCOME.has(transaction.category)) totals.income += amount;
      } else if (transaction.type === 'expense') {
        if (filter === 'income' || filter === 'all' || filter === 'fixed') {
          if (FIXED.has(transaction.category)) totals.fixed += amount;
        }
        if (filter === 'income' || filter === 'all' || filter === 'variable') {
          if (VARIABLE.has(transaction.category)) totals.variable += amount;
        }
        if (filter === 'income' || filter === 'all' || filter === 'investment') {
          if (transaction.category === 'Yatırım') totals.investment += amount;
        }
        if (!FIXED.has(transaction.category) && !VARIABLE.has(transaction.category)
          && transaction.category !== 'Yatırım' && (filter === 'all' || filter === 'income')) {
          totals.other += amount;
        }
      }
    });

    return [
      totals.income,
      totals.income - totals.fixed,
      totals.income - totals.fixed - totals.variable,
      totals.income - totals.fixed - totals.variable - totals.investment,
      totals.income - totals.fixed - totals.variable - totals.investment - totals.other
    ];
  };

  class RevenueFunnel {
    constructor(root) {
      this.root = root;
      this.filter = 'all';
      this.compare = root.querySelector('#funnel-compare-toggle');
      this.subtitle = root.querySelector('#funnel-subtitle');
      this.stages = [...root.querySelectorAll('.funnel-stage')];
      this.drops = [...root.querySelectorAll('.funnel-drop')];
      if (!this.compare || !this.subtitle || !this.stages.length) return;
      this.bindEvents();
      this.render();
    }

    bindEvents() {
      this.root.querySelector('#funnel-filters')?.addEventListener('click', (event) => {
        const button = event.target?.closest?.('[data-funnel-filter]');
        if (!button) return;
        this.filter = button.dataset.funnelFilter;
        this.render();
      });
      this.compare?.addEventListener('change', () => this.render());
      document.addEventListener(EVENT_DATA, () => this.render());
      window.addEventListener('storage', (event) => {
        if (event.key === DATA_KEY) this.render();
      });
    }

    render() {
      const items = readTransactions();
      const current = summarize(items, monthKey(0), this.filter);
      const previous = summarize(items, monthKey(1), this.filter);
      const income = current[0];
      const savingsRate = income > 0 ? (current[4] / income) * 100 : 0;
      this.subtitle.innerHTML = `Bu ayki gelirin <strong>%${percent.format(savingsRate)}</strong> kadarı net birikime dönüştü`;

      const comparison = Boolean(this.compare?.checked);
      const scale = Math.max(income, 0);
      this.stages.forEach((stage, index) => {
        const value = current[index];
        const share = income > 0 ? (value / income) * 100 : 0;
        const fill = stage.querySelector('.funnel-stage-fill');
        const valueElement = stage.querySelector('.funnel-stage-value');
        const percentElement = stage.querySelector('.funnel-stage-percent');
        const previousElement = stage.querySelector('.funnel-stage-previous');
        if (valueElement) valueElement.textContent = `${value < 0 ? '−' : ''}${money.format(Math.abs(value))}`;
        if (percentElement) percentElement.textContent = `%${percent.format(share)}`;
        if (fill) {
          fill.style.height = `${scale > 0 ? clamp((value / scale) * 100, 0, 100) : 0}%`;
          fill.style.opacity = scale > 0 && value > 0 ? '1' : '.35';
        }
        if (previousElement) previousElement.textContent = comparison
          ? `Önceki dönem ${money.format(previous[index])}`
          : '';
      });

      this.drops.forEach((drop, index) => {
        const from = current[index];
        const to = current[index + 1];
        const retention = from > 0 ? (to / from) * 100 : 0;
        const priorFrom = previous[index];
        const priorTo = previous[index + 1];
        const priorRetention = priorFrom > 0 ? (priorTo / priorFrom) * 100 : 0;
        const retentionElement = drop.querySelector('span');
        const lossElement = drop.querySelector('small');
        if (retentionElement) retentionElement.textContent = `%${percent.format(retention)}`;
        if (lossElement) lossElement.textContent = comparison
          ? `önceki %${percent.format(priorRetention)}`
          : `−%${percent.format(100 - retention)}`;
      });
    }
  }

  const start = () => {
    const root = document.getElementById('revenue-funnel');
    if (root) new RevenueFunnel(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
