'use strict';

/* ==========================================================================
   VaultFlow - Stage 1 (Core Vault)
   ========================================================================== */

const STORAGE_KEY = 'vaultflow_data_v1';
const RECURRING_KEY = 'vaultflow_recurring_v1';
const ACCOUNTS_KEY = 'vaultflow_accounts_v1';
const NOTIFICATIONS_READ_KEY = 'vaultflow_notifications_read_v1';
const DEFAULT_CATEGORY = 'Diğer';

/** Category registry: display name -> icon + accent color */
const CATEGORIES = {
  'Maaş': { icon: 'lucide:briefcase', color: '#10B981' },
  'Freelance/Ek Gelir': { icon: 'lucide:laptop', color: '#0F766E' },
  'Kira & Aidat': { icon: 'lucide:home', color: '#F97316' },
  'Kira & Sabit': { icon: 'lucide:house', color: '#EA580C' },
  'Market & Gıda': { icon: 'lucide:shopping-cart', color: '#10B981' },
  'Eğlence & Sosyal': { icon: 'lucide:party-popper', color: '#F97316' },
  'Faturalar': { icon: 'lucide:zap', color: '#0F3D36' },
  'Ulaşım': { icon: 'lucide:bus', color: '#34D399' },
  'Teknoloji & Abonelik': { icon: 'lucide:cpu', color: '#059669' },
  'Yatırım': { icon: 'lucide:trending-up', color: '#0F766E' },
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
const readStoredJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    console.warn(`VaultFlow: ${key} could not be read.`, error);
    return fallback;
  }
};
const writeStoredJSON = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`VaultFlow: ${key} could not be saved.`, error);
    return false;
  }
};
const DEFAULT_ACCOUNTS = [
  { id: 'account-main', name: 'Ana Vadesiz', icon: 'lucide:wallet', color: '#0F3D36' },
  { id: 'account-savings', name: 'Birikim Kasası', icon: 'lucide:piggy-bank', color: '#10B981' },
  { id: 'account-investment', name: 'Yatırım Portföyü', icon: 'lucide:chart-no-axes-combined', color: '#0F766E' },
  { id: 'account-card', name: 'Kredi Kartı', icon: 'lucide:credit-card', color: '#F97316' }
];

class AccountStore {
  constructor() {
    const saved = readStoredJSON(ACCOUNTS_KEY, null);
    this.items = Array.isArray(saved)
      ? saved.filter((account) => account && typeof account === 'object').map((account) => ({
        id: String(account.id || generateId()),
        name: String(account.name || 'Hesap').trim().slice(0, 32),
        icon: String(account.icon || 'lucide:wallet'),
        color: String(account.color || '#0F3D36')
      }))
      : DEFAULT_ACCOUNTS.map((account) => ({ ...account }));
    if (saved === null) writeStoredJSON(ACCOUNTS_KEY, this.items);
  }

  add(name) {
    const account = {
      id: generateId(),
      name: name.trim().slice(0, 32),
      icon: 'lucide:wallet-cards',
      color: '#10B981'
    };
    const next = [...this.items, account];
    if (!writeStoredJSON(ACCOUNTS_KEY, next)) return false;
    this.items = next;
    return true;
  }
}

class RecurringStore {
  constructor() {
    const saved = readStoredJSON(RECURRING_KEY, []);
    this.items = Array.isArray(saved) ? saved.filter((item) => item && typeof item === 'object').map((item) => ({
      id: String(item.id || generateId()),
      type: item.type === 'income' ? 'income' : 'expense',
      description: String(item.description || '').trim().slice(0, 80),
      category: String(item.category || DEFAULT_CATEGORY),
      amount: Number(item.amount) || 0,
      day: Math.min(31, Math.max(1, Math.trunc(Number(item.day) || 1))),
      auto: Boolean(item.auto),
      active: item.active !== false,
      createdAt: Number(item.createdAt) || Date.now()
    })).filter((item) => item.description && item.amount > 0) : [];
  }

  write(items) {
    if (!writeStoredJSON(RECURRING_KEY, items)) return false;
    this.items = items;
    return true;
  }
}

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
    this.accounts = new AccountStore();
    this.recurring = new RecurringStore();
    this.state = { type: 'expense', filter: 'all', category: 'all', query: '', activityFilter: 'all' };
    this.selectedDate = toISODate(new Date());
    this.calendarDateFilter = false;
    this.savingsPeriod = 'monthly';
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
      themeToggle: document.getElementById('theme-toggle'),
      themeToggleIcon: document.getElementById('theme-toggle-icon'),
      themeToggleLabel: document.getElementById('theme-toggle-label'),
      toasts: document.getElementById('toast-stack'),
      welcomeGreeting: document.getElementById('welcome-greeting'),
      welcomeSummary: document.getElementById('welcome-summary'),
      accountAvatars: document.getElementById('account-avatars'),
      heroQuickAdd: document.getElementById('hero-quick-add'),
      heroExport: document.getElementById('hero-export'),
      bentoRate: document.getElementById('bento-savings-rate'),
      bentoSummary: document.getElementById('bento-savings-summary'),
      dashboardActiveRate: document.getElementById('dashboard-active-rate'),
      dashboardIncome: document.getElementById('dashboard-income'),
      dashboardSavings: document.getElementById('dashboard-savings'),
      tickbar: document.getElementById('savings-tickbar'),
      completedGoals: document.getElementById('bento-goals-completed'),
      activeBudget: document.getElementById('bento-active-budget'),
      spendingBars: document.getElementById('vertical-spending-bars'),
      activityList: document.getElementById('activity-list'),
      activityTabs: document.querySelectorAll('[data-activity-filter]'),
      calendarMonth: document.getElementById('calendar-month-label'),
      calendarDays: document.getElementById('calendar-days'),
      calendarPrev: document.getElementById('calendar-prev'),
      calendarNext: document.getElementById('calendar-next'),
      savingsPeriodButtons: document.querySelectorAll('[data-savings-period]'),
      profileNetWorth: document.getElementById('profile-net-worth'),
      profileSavingsScore: document.getElementById('profile-savings-score'),
      profileAutomationCount: document.getElementById('profile-automation-count'),
      profileAccountCount: document.getElementById('profile-account-count'),
      profileGoalStatus: document.getElementById('profile-goal-status'),
      accountMembers: document.getElementById('account-members'),
      accountAddToggle: document.getElementById('account-add-toggle'),
      accountAddForm: document.getElementById('account-add-form'),
      accountNewName: document.getElementById('account-new-name'),
      recurringForm: document.getElementById('recurring-form'),
      recurringName: document.getElementById('recurring-name'),
      recurringAmount: document.getElementById('recurring-amount'),
      recurringType: document.getElementById('recurring-type'),
      recurringCategory: document.getElementById('recurring-category'),
      recurringDay: document.getElementById('recurring-day'),
      recurringAuto: document.getElementById('recurring-auto'),
      recurringList: document.getElementById('recurring-list'),
      recurringIncome: document.getElementById('recurring-income-total'),
      recurringExpense: document.getElementById('recurring-expense-total'),
      recurringNet: document.getElementById('recurring-net-total'),
      recurringCount: document.getElementById('recurring-active-count'),
      notificationList: document.getElementById('profile-notification-list'),
      markNotificationsRead: document.getElementById('mark-notifications-read'),
      notificationButtons: document.querySelectorAll('#rail-notif-btn, #topbar-notif-btn'),
      notificationCounts: document.querySelectorAll('#rail-notif-count, #rail-profile-notif-count, #topbar-notif-count')
    };
    this.currentNotifications = [];
  }

  init() {
    this.initTheme();
    this.populateCategories();
    this.populateRecurringCategories();
    if (this.dom.date) this.dom.date.value = toISODate(new Date());
    this.bindEvents();
    const refreshFromStorage = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (Array.isArray(parsed)) this.store.items = parsed;
        this.render();
      } catch (error) {
        console.warn('VaultFlow: live transaction data could not be refreshed.', error);
      }
    };
    document.addEventListener('vaultflow:data-changed', refreshFromStorage);
    document.addEventListener('vaultflow:modules-changed', () => {
      this.renderBento();
      this.renderProfile();
      this.renderHero();
      this.renderNotifications();
    });
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) refreshFromStorage();
      if ([RECURRING_KEY, ACCOUNTS_KEY, 'vaultflow_goals', 'vaultflow_budgets', NOTIFICATIONS_READ_KEY].includes(event.key)) {
        this.refreshModuleStorage(event.key);
      }
    });
    this.render();
  }

  initTheme() {
    let theme = 'light';
    try {
      const savedTheme = localStorage.getItem('vaultflow_theme');
      if (savedTheme === 'light' || savedTheme === 'dark') theme = savedTheme;
    } catch (error) {
      console.warn('VaultFlow: saved theme could not be read.', error);
    }

    this.applyTheme(theme);
    this.dom.themeToggle?.addEventListener('click', () => {
      const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      this.applyTheme(nextTheme, true);
    });
  }

  applyTheme(theme, persist = false) {
    const selectedTheme = theme === 'light' ? 'light' : 'dark';
    const isDark = selectedTheme === 'dark';
    document.documentElement.dataset.theme = selectedTheme;
    if (this.dom.themeToggleIcon) {
      this.dom.themeToggleIcon.innerHTML = isDark
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'
        : '<path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z"/>';
    }
    if (this.dom.themeToggleLabel) {
      this.dom.themeToggleLabel.textContent = isDark ? 'Aydınlık Mod' : 'Karanlık Mod';
    }
    this.dom.themeToggle?.setAttribute('aria-label', `${isDark ? 'Aydınlık' : 'Karanlık'} temaya geç`);

    if (persist) {
      try {
        localStorage.setItem('vaultflow_theme', selectedTheme);
      } catch (error) {
        console.warn('VaultFlow: theme preference could not be saved.', error);
      }
    }
    document.dispatchEvent(new CustomEvent('vaultflow:theme-changed', { detail: selectedTheme }));
  }

  populateCategories() {
    const names = Object.keys(CATEGORIES);
    if (this.dom.category) {
      this.dom.category.innerHTML = names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    }
    if (this.dom.categoryFilter) this.dom.categoryFilter.innerHTML = '<option value="all">Tüm Kategoriler</option>'
      + names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
  }

  populateRecurringCategories() {
    if (!this.dom.recurringCategory) return;
    this.dom.recurringCategory.innerHTML = Object.keys(CATEGORIES)
      .map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('');
    this.dom.recurringCategory.value = 'Kira & Aidat';
  }

  bindEvents() {
    this.dom.typeButtons.forEach((btn) => btn.addEventListener('click', () => {
      this.state.type = btn.dataset.type;
      this.dom.typeButtons.forEach((b) => b.classList.toggle('active', b === btn));
      if (this.dom.category) this.dom.category.value = this.state.type === 'income' ? 'Maaş' : 'Market & Gıda';
    }));

    this.dom.form?.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleSubmit();
    });

    this.dom.pills.forEach((pill) => pill.addEventListener('click', () => {
      this.state.filter = pill.dataset.filter;
      this.dom.pills.forEach((p) => p.classList.toggle('active', p === pill));
      this.renderList();
    }));

    this.dom.categoryFilter?.addEventListener('change', () => {
      this.state.category = this.dom.categoryFilter.value;
      this.renderList();
    });

    this.dom.searchInputs.forEach((input) => input.addEventListener('input', () => {
      this.state.query = input.value;
      this.dom.searchInputs.forEach((other) => { if (other !== input) other.value = input.value; });
      this.renderList();
    }));

    this.dom.list?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-delete]');
      if (button) this.handleDelete(button.dataset.delete);
    });

    this.dom.exportBtn?.addEventListener('click', () => this.exportCSV());
    this.dom.heroQuickAdd?.addEventListener('click', () => document.getElementById('topbar-new-tx')?.click());
    this.dom.heroExport?.addEventListener('click', () => this.dom.exportBtn?.click());
    this.dom.activityTabs.forEach((button) => button.addEventListener('click', () => {
      this.state.activityFilter = button.dataset.activityFilter || 'all';
      this.dom.activityTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
      this.renderActivity();
    }));
    this.dom.calendarDays?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-calendar-date]');
      if (!button) return;
      this.selectedDate = button.dataset.calendarDate;
      this.calendarDateFilter = true;
      this.renderCalendar();
      this.renderActivity();
    });
    this.dom.calendarPrev?.addEventListener('click', () => this.shiftCalendarWeek(-7));
    this.dom.calendarNext?.addEventListener('click', () => this.shiftCalendarWeek(7));
    this.dom.savingsPeriodButtons.forEach((button) => button.addEventListener('click', () => {
      this.savingsPeriod = button.dataset.savingsPeriod === 'weekly' ? 'weekly' : 'monthly';
      this.dom.savingsPeriodButtons.forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
      this.renderBento();
    }));
    this.dom.accountAddToggle?.addEventListener('click', () => {
      if (!this.dom.accountAddForm) return;
      this.dom.accountAddForm.hidden = !this.dom.accountAddForm.hidden;
      if (!this.dom.accountAddForm.hidden) this.dom.accountNewName?.focus();
    });
    this.dom.accountAddForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = this.dom.accountNewName?.value.trim();
      if (!name) return;
      if (!this.accounts.add(name)) {
        this.toast('Yeni hesap eklenemedi.', 'error');
        return;
      }
      this.dom.accountAddForm.reset();
      this.dom.accountAddForm.hidden = true;
      this.renderProfile();
      this.renderHero();
      this.toast('Hesap eklendi.', 'success');
    });
    this.dom.recurringForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleRecurringSubmit();
    });
    this.dom.recurringType?.addEventListener('change', () => {
      if (this.dom.recurringCategory) {
        this.dom.recurringCategory.value = this.dom.recurringType.value === 'income' ? 'Maaş' : 'Kira & Aidat';
      }
    });
    this.dom.recurringList?.addEventListener('change', (event) => {
      const input = event.target?.closest?.('[data-recurring-toggle]');
      if (input) this.setRecurringActive(input.dataset.recurringToggle, input.checked);
    });
    this.dom.recurringList?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-recurring-remove]');
      if (button) this.removeRecurring(button.dataset.recurringRemove);
    });
    this.dom.notificationButtons.forEach((button) => button.addEventListener('click', () => this.markNotificationsRead()));
    this.dom.markNotificationsRead?.addEventListener('click', () => this.markNotificationsRead());
  }

  /* ---------- Actions ---------- */
  handleSubmit() {
    if (!this.dom.amount || !this.dom.description || !this.dom.date || !this.dom.category) return;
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
    this.renderHero();
    this.renderBento();
    this.renderCalendar();
    this.renderActivity();
    this.renderRecurring();
    this.renderProfile();
    this.renderNotifications();
  }

  renderKPIs() {
    const { balance, income, expense, rate } = this.computeSummary();
    if (this.dom.balance) this.dom.balance.textContent = (balance < 0 ? '−' : '') + moneyFormatter.format(Math.abs(balance));
    if (this.dom.income) this.dom.income.textContent = moneyFormatter.format(income);
    if (this.dom.expense) this.dom.expense.textContent = moneyFormatter.format(expense);
    if (this.dom.rate) this.dom.rate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.dashboardIncome) this.dom.dashboardIncome.textContent = moneyFormatter.format(income);
    if (this.dom.dashboardSavings) {
      const savings = income - expense;
      this.dom.dashboardSavings.textContent = `${savings < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(savings))}`;
    }

    let level = 'good';
    let label = 'Sağlıklı bütçe: hedefin üzerindesiniz';
    if (rate < 0) { level = 'bad'; label = 'Bütçe açığı: giderler geliri aşıyor'; }
    else if (rate < 20) { level = 'warn'; label = 'Dikkat: tasarruf oranı düşük'; }

    const width = rate < 0 ? 6 : Math.max(6, Math.min(rate, 100));
    if (this.dom.bar) {
      this.dom.bar.style.width = `${width}%`;
      this.dom.bar.className = `meter-fill ${level === 'good' ? '' : level}`.trim();
    }
    if (this.dom.health) {
      this.dom.health.className = `health-label ${level === 'good' ? '' : level}`.trim();
      this.dom.health.textContent = label;
    }
    this.dom.meter?.setAttribute('aria-valuenow', String(Math.round(Math.max(0, Math.min(rate, 100)))));
  }

  renderList() {
    if (!this.dom.count || !this.dom.list) return;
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

  renderHero() {
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'Günaydın' : hour < 18 ? 'İyi günler' : 'İyi akşamlar';
    const { balance, income, expense } = this.computeSummary();
    const savings = income - expense;
    if (this.dom.welcomeGreeting) this.dom.welcomeGreeting.textContent = `${greeting}, finansal kokpitin hazır`;
    if (this.dom.welcomeSummary) {
      this.dom.welcomeSummary.textContent = `Bu ayki net tasarrufun ${moneyFormatter.format(savings)}; toplam nakit bakiyen ${moneyFormatter.format(balance)}.`;
    }
    if (this.dom.accountAvatars) {
      const accounts = this.accounts.items.slice(0, 3).map((account) => `
        <span class="account-avatar" style="--avatar:${escapeHTML(account.color)}" title="${escapeHTML(account.name)}">
          <iconify-icon icon="${escapeHTML(account.icon)}"></iconify-icon>
        </span>`);
      const goals = readStoredJSON('vaultflow_goals', []);
      if (Array.isArray(goals) && goals.length) {
        accounts.push('<span class="account-avatar" style="--avatar:#8B5CF6" title="Tasarruf hedefleri"><iconify-icon icon="lucide:target"></iconify-icon></span>');
      }
      this.dom.accountAvatars.innerHTML = accounts.join('');
    }
  }

  renderBento() {
    const now = new Date();
    let income = 0;
    let expense = 0;
    if (this.savingsPeriod === 'weekly') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const mondayOffset = (today.getDay() + 6) % 7;
      const start = new Date(today);
      start.setDate(today.getDate() - mondayOffset);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      const startKey = toISODate(start);
      const endKey = toISODate(end);
      this.store.items.forEach((t) => {
        if (t.date < startKey || t.date >= endKey) return;
        if (t.type === 'income') income += Number(t.amount) || 0;
        else if (t.type === 'expense') expense += Number(t.amount) || 0;
      });
    } else {
      const month = toISODate(now).slice(0, 7);
      this.store.items.forEach((t) => {
        if (!String(t.date).startsWith(month)) return;
        if (t.type === 'income') income += Number(t.amount) || 0;
        else if (t.type === 'expense') expense += Number(t.amount) || 0;
      });
    }
    const rate = income > 0 ? ((income - expense) / income) * 100 : expense > 0 ? -100 : 0;
    const { balance } = this.computeSummary();
    if (this.dom.bentoRate) this.dom.bentoRate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.dashboardActiveRate) this.dom.dashboardActiveRate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.bentoSummary) {
      const periodName = this.savingsPeriod === 'weekly' ? 'Bu haftaki' : 'Bu ayki';
      this.dom.bentoSummary.textContent = `${periodName} net tasarruf ${moneyFormatter.format(income - expense)} · Nakit dengesi ${moneyFormatter.format(balance)}`;
    }
    if (this.dom.tickbar) {
      const filled = Math.max(0, Math.min(28, Math.round((rate / 100) * 28)));
      this.dom.tickbar.innerHTML = Array.from({ length: 28 }, (_, index) =>
        `<i class="${index < filled ? 'is-filled' : ''}" style="--i:${index}" aria-hidden="true"></i>`).join('');
      this.dom.tickbar.setAttribute('aria-label', `Tasarruf oranı yüzde ${percentFormatter.format(rate)}`);
    }

    try {
      const goals = JSON.parse(localStorage.getItem('vaultflow_goals')) || [];
      const goalList = Array.isArray(goals) ? goals : [];
      const completed = goalList.filter((goal) => Number(goal.initial) >= Number(goal.target) && Number(goal.target) > 0).length;
      if (this.dom.completedGoals) this.dom.completedGoals.textContent = `${completed} / ${goalList.length}`;
    } catch (error) {
      console.warn('VaultFlow: savings goal summary could not be read.', error);
      if (this.dom.completedGoals) this.dom.completedGoals.textContent = '—';
    }
    try {
      const budgets = JSON.parse(localStorage.getItem('vaultflow_budgets')) || {};
      const total = Object.values(budgets).reduce((sum, limit) => {
        const value = Number(limit);
        return Number.isFinite(value) && value > 0 ? sum + value : sum;
      }, 0);
      if (this.dom.activeBudget) this.dom.activeBudget.textContent = moneyFormatter.format(total);
    } catch (error) {
      console.warn('VaultFlow: budget summary could not be read.', error);
      if (this.dom.activeBudget) this.dom.activeBudget.textContent = '—';
    }

    if (this.dom.spendingBars) {
      const monthlyExpenses = new Map();
      const month = toISODate(now).slice(0, 7);
      this.store.items.forEach((t) => {
        if (t.type === 'expense' && String(t.date).startsWith(month)) {
          monthlyExpenses.set(t.category, (monthlyExpenses.get(t.category) || 0) + (Number(t.amount) || 0));
        }
      });
      const top = [...monthlyExpenses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      const maximum = Math.max(...top.map(([, value]) => value), 0);
      const bars = top.length
        ? top.map(([name, value]) => ({ name, value }))
        : Array.from({ length: 3 }, (_, index) => ({ name: ['Kira', 'Market', 'Fatura'][index], value: 0 }));
      this.dom.spendingBars.innerHTML = bars.map(({ name, value }) => `
        <div class="vertical-bar-item" tabindex="0" aria-label="${escapeHTML(name)}: ${moneyFormatter.format(value)}">
          <div class="vertical-bar-track"><span class="vertical-bar-value">${moneyFormatter.format(value)}</span>
            <span class="vertical-bar-fill" style="height:${maximum ? Math.max(4, (value / maximum) * 100) : 4}%"></span>
          </div><span class="vertical-bar-label" title="${escapeHTML(name)}">${escapeHTML(name)}</span>
        </div>`).join('');
    }
  }

  shiftCalendarWeek(days) {
    const date = new Date(`${this.selectedDate}T00:00:00`);
    date.setDate(date.getDate() + days);
    this.selectedDate = toISODate(date);
    this.renderCalendar();
    this.renderActivity();
  }

  renderCalendar() {
    if (!this.dom.calendarDays) return;
    const selected = new Date(`${this.selectedDate}T00:00:00`);
    if (Number.isNaN(selected.getTime())) return;
    if (this.dom.calendarMonth) {
      this.dom.calendarMonth.textContent = selected.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    }
    const monday = new Date(selected);
    monday.setDate(selected.getDate() - ((selected.getDay() + 6) % 7));
    const days = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    const transactionDates = new Set(this.store.items.map((t) => t.date));
    this.dom.calendarDays.innerHTML = days.map((label, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const iso = toISODate(date);
      const isToday = iso === toISODate(new Date());
      return `<button type="button" class="calendar-day ${transactionDates.has(iso) ? 'has-transactions' : ''}" data-calendar-date="${iso}" aria-pressed="${iso === this.selectedDate}" aria-label="${date.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}${isToday ? ', bugün' : ''}">
        <span>${label}</span><strong>${date.getDate()}</strong>
      </button>`;
    }).join('');
  }

  renderActivity() {
    if (!this.dom.activityList) return;
    const rows = this.store.items
      .filter((t) => (!this.calendarDateFilter || t.date === this.selectedDate)
        && (this.state.activityFilter === 'all' || t.type === this.state.activityFilter))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .slice(0, 8);
    if (!rows.length) {
      this.dom.activityList.innerHTML = '<li class="activity-empty">Seçilen günde bu filtreye uygun hareket yok.</li>';
      return;
    }
    this.dom.activityList.innerHTML = rows.map((t) => {
      const meta = CATEGORIES[t.category] || CATEGORIES[DEFAULT_CATEGORY];
      const income = t.type === 'income';
      const activityIcon = income
        ? '<path d="M7 17 17 7M7 7h10v10"/>'
        : '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8"/>';
      return `<li class="activity-row">
        <span class="activity-icon" style="--c:${meta.color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${activityIcon}</svg></span>
        <div class="activity-main"><strong>${escapeHTML(t.description)}</strong><small>${escapeHTML(t.category)} · ${formatDate(t.date)}</small></div>
        <div class="activity-end"><span class="activity-amount ${income ? 'income' : 'expense'}">${income ? '+' : '−'}${moneyFormatter.format(t.amount)}</span><span class="activity-status">Live</span></div>
      </li>`;
    }).join('');
  }

  handleRecurringSubmit() {
    if (!this.dom.recurringName || !this.dom.recurringAmount || !this.dom.recurringCategory
      || !this.dom.recurringDay || !this.dom.recurringType) return;
    const description = this.dom.recurringName.value.trim();
    const amount = Math.round(Number(this.dom.recurringAmount.value) * 100) / 100;
    const category = this.dom.recurringCategory.value;
    const day = Number(this.dom.recurringDay.value);
    if (!description || !Number.isFinite(amount) || amount <= 0) {
      this.toast('Açıklama ve geçerli bir tutar girin.', 'error');
      return;
    }
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      this.toast('Ödeme günü 1 ile 31 arasında olmalıdır.', 'error');
      return;
    }

    const item = {
      id: generateId(),
      type: this.dom.recurringType.value === 'income' ? 'income' : 'expense',
      description,
      amount,
      category: CATEGORIES[category] ? category : DEFAULT_CATEGORY,
      day,
      auto: Boolean(this.dom.recurringAuto?.checked),
      active: true,
      createdAt: Date.now()
    };
    if (!this.recurring.write([...this.recurring.items, item])) {
      this.toast('Düzenli kalem kaydedilemedi.', 'error');
      return;
    }
    this.dom.recurringForm?.reset();
    if (this.dom.recurringDay) this.dom.recurringDay.value = '1';
    this.renderRecurring();
    this.renderProfile();
    this.renderNotifications();
    this.toast('Düzenli kalem eklendi.', 'success');
  }

  setRecurringActive(id, active) {
    const next = this.recurring.items.map((item) => item.id === id ? { ...item, active } : item);
    if (!next.some((item) => item.id === id)) return;
    if (!this.recurring.write(next)) {
      this.toast('Düzenli kalemin durumu kaydedilemedi.', 'error');
      this.renderRecurring();
      return;
    }
    this.renderRecurring();
    this.renderProfile();
    this.renderNotifications();
  }

  removeRecurring(id) {
    const next = this.recurring.items.filter((item) => item.id !== id);
    if (next.length === this.recurring.items.length) return;
    if (!this.recurring.write(next)) {
      this.toast('Düzenli kalem silinemedi.', 'error');
      return;
    }
    this.renderRecurring();
    this.renderProfile();
    this.renderNotifications();
    this.toast('Düzenli kalem silindi.', 'success');
  }

  getNextRecurringDate(day) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const makeDueDate = (year, month) => {
      const lastDay = new Date(year, month + 1, 0).getDate();
      return new Date(year, month, Math.min(day, lastDay));
    };
    let due = makeDueDate(today.getFullYear(), today.getMonth());
    if (due < today) due = makeDueDate(today.getFullYear(), today.getMonth() + 1);
    return due;
  }

  renderRecurring() {
    const active = this.recurring.items.filter((item) => item.active);
    const income = active.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0);
    const expense = active.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0);
    const automatic = active.filter((item) => item.auto);
    const autoNet = automatic.reduce((sum, item) => sum + (item.type === 'income' ? item.amount : -item.amount), 0);
    if (this.dom.recurringIncome) this.dom.recurringIncome.textContent = moneyFormatter.format(income);
    if (this.dom.recurringExpense) this.dom.recurringExpense.textContent = moneyFormatter.format(expense);
    if (this.dom.recurringNet) {
      this.dom.recurringNet.textContent = `${autoNet < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(autoNet))}`;
      this.dom.recurringNet.style.color = autoNet < 0 ? 'var(--expense)' : 'var(--income)';
    }
    if (this.dom.recurringCount) this.dom.recurringCount.textContent = `${active.length} AKTİF`;
    if (!this.dom.recurringList) return;
    if (!this.recurring.items.length) {
      this.dom.recurringList.innerHTML = '<li class="recurring-empty">Henüz düzenli kalem yok. Soldaki formdan ilk aylık gelir veya sabit giderinizi ekleyin.</li>';
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    this.dom.recurringList.innerHTML = this.recurring.items
      .slice()
      .sort((a, b) => a.day - b.day || a.description.localeCompare(b.description, 'tr-TR'))
      .map((item) => {
        const meta = CATEGORIES[item.category] || CATEGORIES[DEFAULT_CATEGORY];
        const due = this.getNextRecurringDate(item.day);
        const daysLeft = Math.round((due - today) / 86400000);
        const countdown = daysLeft === 0 ? 'Bugün'
          : daysLeft === 1 ? '1 gün kaldı' : `${daysLeft} gün kaldı`;
        const dueDate = toISODate(due);
        const sign = item.type === 'income' ? '+' : '−';
        return `<li class="recurring-item ${item.active ? '' : 'inactive'}">
          <div class="recurring-item-head">
            <div class="recurring-item-title">
              <span class="recurring-item-icon" style="--c:${meta.color}"><iconify-icon icon="${meta.icon}"></iconify-icon></span>
              <div><strong>${escapeHTML(item.description)}</strong><small>${escapeHTML(item.category)} · ${item.type === 'income' ? 'Düzenli gelir' : 'Sabit gider'}</small></div>
            </div>
            <span class="recurring-status ${item.auto ? '' : 'manual'}">${item.auto ? 'Otomatik' : 'Manuel'}</span>
          </div>
          <div class="recurring-amount ${item.type}">${sign}${moneyFormatter.format(item.amount)}</div>
          <div class="recurring-item-foot">
            <span class="recurring-due">Her ayın ${item.day}'i · ${formatDate(dueDate)} · ${countdown}</span>
            <label class="recurring-active-toggle"><input type="checkbox" data-recurring-toggle="${escapeHTML(item.id)}" ${item.active ? 'checked' : ''}>Aktif</label>
            <button type="button" class="icon-btn" data-recurring-remove="${escapeHTML(item.id)}" aria-label="Düzenli kalemi sil"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>
          </div>
        </li>`;
      }).join('');
  }

  renderProfile() {
    const { balance, rate } = this.computeSummary();
    if (this.dom.profileNetWorth) {
      this.dom.profileNetWorth.textContent = `${balance < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(balance))}`;
    }
    if (this.dom.profileSavingsScore) this.dom.profileSavingsScore.textContent = `%${percentFormatter.format(rate)}`;
    const automated = this.recurring.items.filter((item) => item.active && item.auto).length;
    if (this.dom.profileAutomationCount) this.dom.profileAutomationCount.textContent = `${automated} aktif`;
    if (this.dom.profileAccountCount) this.dom.profileAccountCount.textContent = `${this.accounts.items.length} aktif hesap`;
    const goals = readStoredJSON('vaultflow_goals', []);
    if (this.dom.profileGoalStatus) {
      this.dom.profileGoalStatus.textContent = Array.isArray(goals) && goals.length
        ? `Açık · ${goals.length} hedef` : 'Hazır · ilk hedefini oluştur';
    }
    if (!this.dom.accountMembers) return;
    this.dom.accountMembers.innerHTML = this.accounts.items.map((account) => `
      <div class="member-card">
        <span class="member-avatar" style="--member:${escapeHTML(account.color || '#3B82F6')}"><iconify-icon icon="${escapeHTML(account.icon || 'lucide:wallet')}"></iconify-icon></span>
        <div><strong>${escapeHTML(account.name)}</strong><small>Aktif hesap</small></div>
      </div>`).join('')
      + '<button type="button" class="member-card member-add" id="account-add-toggle"><iconify-icon icon="lucide:plus"></iconify-icon>Yeni Hesap Ekle</button>';
    this.dom.accountAddToggle = this.dom.accountMembers.querySelector('#account-add-toggle');
    this.dom.accountAddToggle?.addEventListener('click', () => {
      if (!this.dom.accountAddForm) return;
      this.dom.accountAddForm.hidden = !this.dom.accountAddForm.hidden;
      if (!this.dom.accountAddForm.hidden) this.dom.accountNewName?.focus();
    });
  }

  getNotifications() {
    const notices = [];
    const now = new Date();
    const month = toISODate(now).slice(0, 7);
    const limits = readStoredJSON('vaultflow_budgets', {});
    const spending = new Map();
    this.store.items.forEach((item) => {
      if (item.type === 'expense' && String(item.date).startsWith(month)) {
        spending.set(item.category, (spending.get(item.category) || 0) + (Number(item.amount) || 0));
      }
    });
    if (limits && typeof limits === 'object' && !Array.isArray(limits)) {
      Object.entries(limits).forEach(([category, rawLimit]) => {
        const limit = Number(rawLimit);
        const used = spending.get(category) || 0;
        if (!Number.isFinite(limit) || limit <= 0 || used / limit < 0.8) return;
        const over = used >= limit;
        notices.push({
          id: `budget:${category}:${over ? 'over' : 'warn'}`,
          icon: over ? 'lucide:circle-alert' : 'lucide:triangle-alert',
          text: over
            ? `${category} bütçe limiti aşıldı.`
            : `${category} bütçesinin %${Math.round((used / limit) * 100)}'ine ulaşıldı.`
        });
      });
    }
    this.recurring.items.filter((item) => item.active).forEach((item) => {
      const due = this.getNextRecurringDate(item.day);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysLeft = Math.round((due - today) / 86400000);
      if (daysLeft > 3) return;
      notices.push({
        id: `recurring:${item.id}:${toISODate(due)}`,
        icon: item.type === 'income' ? 'lucide:arrow-down-left' : 'lucide:calendar-clock',
        text: `${item.description}: ${daysLeft === 0 ? 'bugün' : `${daysLeft} gün içinde`} ${item.type === 'income' ? 'tahsilat' : 'ödeme'}.`
      });
    });
    return notices;
  }

  renderNotifications() {
    this.currentNotifications = this.getNotifications();
    const readIds = readStoredJSON(NOTIFICATIONS_READ_KEY, []);
    const read = new Set(Array.isArray(readIds) ? readIds : []);
    const unreadCount = this.currentNotifications.filter((item) => !read.has(item.id)).length;
    this.dom.notificationCounts.forEach((badge) => {
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.hidden = unreadCount === 0;
    });
    if (!this.dom.notificationList) return;
    if (!this.currentNotifications.length) {
      this.dom.notificationList.innerHTML = '<li class="profile-notification-empty">Şu anda bütçe veya ödeme uyarısı bulunmuyor.</li>';
      return;
    }
    this.dom.notificationList.innerHTML = this.currentNotifications.map((notice) => `
      <li class="profile-notification"><iconify-icon icon="${escapeHTML(notice.icon)}"></iconify-icon><span>${escapeHTML(notice.text)}</span>
      ${read.has(notice.id) ? '' : '<span class="profile-pro">YENİ</span>'}</li>`).join('');
  }

  markNotificationsRead() {
    const readIds = readStoredJSON(NOTIFICATIONS_READ_KEY, []);
    const next = new Set(Array.isArray(readIds) ? readIds : []);
    this.currentNotifications.forEach((notice) => next.add(notice.id));
    if (!writeStoredJSON(NOTIFICATIONS_READ_KEY, [...next])) {
      this.toast('Bildirimler okundu olarak işaretlenemedi.', 'error');
      return;
    }
    this.renderNotifications();
  }

  refreshModuleStorage(key) {
    if (key === RECURRING_KEY) this.recurring = new RecurringStore();
    if (key === ACCOUNTS_KEY) this.accounts = new AccountStore();
    this.renderRecurring();
    this.renderProfile();
    this.renderHero();
    this.renderNotifications();
    this.renderBento();
  }

  toast(message, type = 'success') {
    if (!this.dom.toasts) return;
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
