'use strict';

/* ==========================================================================
   VaultFlow - Stage 1 (Core Vault)
   ========================================================================== */

const STORAGE_KEY = 'vaultflow_data_v1';
const DEFAULT_CATEGORY = 'Diğer';

/** Category registry: display name -> icon + accent color */
const CATEGORIES = {
  'Maaş': { icon: 'lucide:briefcase', color: '#10B981' },
  'Freelance/Ek Gelir': { icon: 'lucide:laptop', color: '#22D3EE' },
  'Kira & Aidat': { icon: 'lucide:home', color: '#F43F5E' },
  'Market & Gıda': { icon: 'lucide:shopping-cart', color: '#F59E0B' },
  'Faturalar': { icon: 'lucide:zap', color: '#FACC15' },
  'Ulaşım': { icon: 'lucide:bus', color: '#38BDF8' },
  'Teknoloji & Abonelik': { icon: 'lucide:cpu', color: '#A78BFA' },
  'Yatırım': { icon: 'lucide:trending-up', color: '#6366F1' },
  'Diğer': { icon: 'lucide:ellipsis', color: '#94A3B8' }
};

/* ---------- Utilities ---------- */
const moneyFormatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
const percentFormatter = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n) => String(n).padStart(2, '0');
const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const formatDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
};
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const generateId = () => (window.crypto && crypto.randomUUID
  ? crypto.randomUUID()
  : `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;

/* ==========================================================================
   TransactionStore: persistence + CRUD
   ========================================================================== */
class TransactionStore {
  constructor(key) {
    this.key = key;
    this.items = this.load();
  }

  /** Builds 8 realistic sample transactions dated within the current month */
  static buildSeed() {
    const now = new Date();
    const dayOfMonth = (n) => toISODate(new Date(now.getFullYear(), now.getMonth(), Math.min(n, now.getDate())));
    const rows = [
      ['income', 'Aylık maaş yatışı', 'Maaş', 42500, 1],
      ['expense', 'Ev kirası ve site aidatı', 'Kira & Aidat', 14500, 2],
      ['expense', 'Haftalık market alışverişi', 'Market & Gıda', 3240.75, 4],
      ['expense', 'Elektrik ve doğalgaz faturası', 'Faturalar', 1865.4, 6],
      ['expense', 'Aylık İstanbulkart yüklemesi', 'Ulaşım', 1250, 8],
      ['expense', 'Netflix, Spotify ve iCloud', 'Teknoloji & Abonelik', 489.9, 10],
      ['income', 'Web sitesi tasarım projesi', 'Freelance/Ek Gelir', 8750, 12],
      ['expense', 'Aylık BIST fon alımı', 'Yatırım', 5000, 15]
    ];
    return rows.map(([type, description, category, amount, day], index) => ({
      id: generateId(), type, description, category, amount, date: dayOfMonth(day), createdAt: Date.now() + index
    }));
  }

  load() {
    try {
      const raw = localStorage.getItem(this.key);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (error) {
      console.warn('VaultFlow: stored data could not be read, restoring sample data.', error);
    }
    const seed = TransactionStore.buildSeed();
    this.persist(seed);
    return seed;
  }

  persist(items = this.items) {
    try {
      localStorage.setItem(this.key, JSON.stringify(items));
    } catch (error) {
      console.warn('VaultFlow: data could not be saved.', error);
    }
  }

  add(transaction) {
    const record = { id: generateId(), createdAt: Date.now(), ...transaction };
    this.items.push(record);
    this.persist();
    return record;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((t) => t.id !== id);
    this.persist();
    return this.items.length < before;
  }
}

/* ==========================================================================
   VaultFlowApp: UI controller
   ========================================================================== */
class VaultFlowApp {
  constructor() {
    this.store = new TransactionStore(STORAGE_KEY);
    this.state = { type: 'expense', filter: 'all', category: 'all', query: '' };
    this.dom = {
      balance: document.getElementById('kpi-balance'),
      income: document.getElementById('kpi-income'),
      expense: document.getElementById('kpi-expense'),
      rate: document.getElementById('kpi-savings-rate'),
      bar: document.getElementById('savings-bar'),
      meter: document.getElementById('savings-meter'),
      health: document.getElementById('savings-health'),
      form: document.getElementById('transaction-form'),
      amount: document.getElementById('tx-amount'),
      description: document.getElementById('tx-description'),
      category: document.getElementById('tx-category'),
      date: document.getElementById('tx-date'),
      typeButtons: document.querySelectorAll('.type-btn'),
      pills: document.querySelectorAll('.pill'),
      categoryFilter: document.getElementById('category-filter'),
      searchInputs: document.querySelectorAll('.js-search'),
      list: document.getElementById('transaction-list'),
      count: document.getElementById('result-count'),
      exportBtn: document.getElementById('export-csv-btn'),
      toasts: document.getElementById('toast-stack')
    };
  }

  init() {
    this.populateCategories();
    this.dom.date.value = toISODate(new Date());
    this.bindEvents();
    this.render();
  }

  populateCategories() {
    const names = Object.keys(CATEGORIES);
    this.dom.category.innerHTML = names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    this.dom.categoryFilter.innerHTML = '<option value="all">Tüm Kategoriler</option>'
      + names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
  }

  bindEvents() {
    this.dom.typeButtons.forEach((btn) => btn.addEventListener('click', () => {
      this.state.type = btn.dataset.type;
      this.dom.typeButtons.forEach((b) => b.classList.toggle('active', b === btn));
      this.dom.category.value = this.state.type === 'income' ? 'Maaş' : 'Market & Gıda';
    }));

    this.dom.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleSubmit();
    });

    this.dom.pills.forEach((pill) => pill.addEventListener('click', () => {
      this.state.filter = pill.dataset.filter;
      this.dom.pills.forEach((p) => p.classList.toggle('active', p === pill));
      this.renderList();
    }));

    this.dom.categoryFilter.addEventListener('change', () => {
      this.state.category = this.dom.categoryFilter.value;
      this.renderList();
    });

    this.dom.searchInputs.forEach((input) => input.addEventListener('input', () => {
      this.state.query = input.value;
      this.dom.searchInputs.forEach((other) => { if (other !== input) other.value = input.value; });
      this.renderList();
    }));

    this.dom.list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-delete]');
      if (button) this.handleDelete(button.dataset.delete);
    });

    this.dom.exportBtn.addEventListener('click', () => this.exportCSV());
  }

  /* ---------- Actions ---------- */
  handleSubmit() {
    const amount = Math.round(parseFloat(this.dom.amount.value) * 100) / 100;
    const description = this.dom.description.value.trim();
    const date = this.dom.date.value;

    if (!Number.isFinite(amount) || amount <= 0) return this.toast('Lütfen geçerli bir tutar girin.', 'error');
    if (!description) return this.toast('Lütfen bir açıklama yazın.', 'error');
    if (!date) return this.toast('Lütfen bir tarih seçin.', 'error');

    this.store.add({ type: this.state.type, amount, description, category: this.dom.category.value, date });
    this.dom.amount.value = '';
    this.dom.description.value = '';
    this.dom.amount.focus();
    this.render();
    this.toast(this.state.type === 'income' ? 'Gelir başarıyla eklendi.' : 'Gider başarıyla eklendi.', 'success');

    const { income, expense } = this.computeSummary();
    if (this.state.type === 'expense' && income > 0 && expense / income > 0.8) {
      this.toast(`Dikkat: Bu ay gelirinizin %${Math.round((expense / income) * 100)}'ini harcadınız.`, 'warn');
    }
  }

  handleDelete(id) {
    if (this.store.remove(id)) {
      this.render();
      this.toast('İşlem silindi.', 'error');
    }
  }

  exportCSV() {
    const rows = this.getVisibleTransactions();
    if (!rows.length) return this.toast('Dışa aktarılacak işlem bulunamadı.', 'warn');

    const header = ['Tarih', 'Tür', 'Kategori', 'Açıklama', 'Tutar (TRY)'];
    const body = rows.map((t) => [
      t.date,
      t.type === 'income' ? 'Gelir' : 'Gider',
      t.category,
      t.description,
      `${t.type === 'income' ? '' : '-'}${t.amount.toFixed(2).replace('.', ',')}`
    ]);
    const csv = [header, ...body].map((r) => r.map(csvCell).join(';')).join('\r\n');

    // BOM + semicolon delimiter so Turkish Excel opens the file correctly
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vaultflow-islemler-${toISODate(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast(`${rows.length} işlem CSV olarak indirildi.`, 'success');
  }

  /* ---------- Calculations ---------- */
  computeSummary() {
    const currentMonth = toISODate(new Date()).slice(0, 7);
    let balance = 0;
    let income = 0;
    let expense = 0;
    for (const t of this.store.items) {
      balance += t.type === 'income' ? t.amount : -t.amount;
      if (t.date.startsWith(currentMonth)) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    let rate = 0;
    if (income > 0) rate = ((income - expense) / income) * 100;
    else if (expense > 0) rate = -100;
    return { balance, income, expense, rate };
  }

  getVisibleTransactions() {
    const { filter, category, query } = this.state;
    const needle = query.trim().toLocaleLowerCase('tr-TR');
    return this.store.items
      .filter((t) => (filter === 'all' || t.type === filter)
        && (category === 'all' || t.category === category)
        && (!needle || `${t.description} ${t.category}`.toLocaleLowerCase('tr-TR').includes(needle)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  }

  /* ---------- Rendering ---------- */
  render() {
    this.renderKPIs();
    this.renderList();
  }

  renderKPIs() {
    const { balance, income, expense, rate } = this.computeSummary();
    this.dom.balance.textContent = (balance < 0 ? '−' : '') + moneyFormatter.format(Math.abs(balance));
    this.dom.income.textContent = moneyFormatter.format(income);
    this.dom.expense.textContent = moneyFormatter.format(expense);
    this.dom.rate.textContent = `%${percentFormatter.format(rate)}`;

    let level = 'good';
    let label = 'Sağlıklı bütçe: hedefin üzerindesiniz';
    if (rate < 0) { level = 'bad'; label = 'Bütçe açığı: giderler geliri aşıyor'; }
    else if (rate < 20) { level = 'warn'; label = 'Dikkat: tasarruf oranı düşük'; }

    const width = rate < 0 ? 6 : Math.max(6, Math.min(rate, 100));
    this.dom.bar.style.width = `${width}%`;
    this.dom.bar.className = `meter-fill ${level === 'good' ? '' : level}`.trim();
    this.dom.health.className = `health-label ${level === 'good' ? '' : level}`.trim();
    this.dom.health.textContent = label;
    this.dom.meter.setAttribute('aria-valuenow', String(Math.round(Math.max(0, Math.min(rate, 100)))));
  }

  renderList() {
    const rows = this.getVisibleTransactions();
    this.dom.count.textContent = `${rows.length} işlem listeleniyor`;
    if (!rows.length) {
      this.dom.list.innerHTML = '<li class="empty"><iconify-icon icon="lucide:inbox"></iconify-icon>Bu filtreye uygun işlem bulunamadı.</li>';
      return;
    }
    this.dom.list.innerHTML = rows.map((t) => this.rowTemplate(t)).join('');
  }

  rowTemplate(t) {
    const meta = CATEGORIES[t.category] || CATEGORIES[DEFAULT_CATEGORY];
    const sign = t.type === 'income' ? '+' : '−';
    return `<li class="tx">
      <span class="tx-icon badge" style="--c:${meta.color}"><iconify-icon icon="${meta.icon}"></iconify-icon></span>
      <div class="tx-main">
        <strong>${escapeHTML(t.description)}</strong>
        <div class="tx-meta"><span class="badge" style="--c:${meta.color}">${escapeHTML(t.category)}</span><time datetime="${escapeHTML(t.date)}">${formatDate(t.date)}</time></div>
      </div>
      <span class="tx-amount ${t.type === 'income' ? 'income' : 'expense'}">${sign}${moneyFormatter.format(t.amount)}</span>
      <button class="icon-btn" type="button" data-delete="${escapeHTML(t.id)}" aria-label="İşlemi sil"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>
    </li>`;
  }

  toast(message, type = 'success') {
    const styles = {
      success: { color: '#10B981', icon: 'lucide:check-circle-2' },
      error: { color: '#F43F5E', icon: 'lucide:alert-circle' },
      warn: { color: '#F59E0B', icon: 'lucide:alert-triangle' }
    };
    const { color, icon } = styles[type] || styles.success;
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.setProperty('--c', color);
    el.innerHTML = `<iconify-icon icon="${icon}"></iconify-icon><span>${escapeHTML(message)}</span>`;
    this.dom.toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 3200);
  }
}

document.addEventListener('DOMContentLoaded', () => new VaultFlowApp().init());
