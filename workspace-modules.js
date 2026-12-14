'use strict';

/* Additive local workspaces for portfolio, liabilities, reminders and reports. */
(() => {
  const KEYS = {
    portfolio: 'vaultflow_portfolio_v1',
    debts: 'vaultflow_debts_v1',
    bills: 'vaultflow_bills_v1',
    markets: 'vaultflow_market_watch_v1',
    transactions: 'vaultflow_data_v1',
    goals: 'vaultflow_goals'
  };
  const currency = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const id = () => window.crypto?.randomUUID?.() || `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const readArray = (key) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      console.warn(`VaultFlow: ${key} could not be read.`, error);
      return [];
    }
  };
  const readObjects = (key) => readArray(key).filter((value) => value && typeof value === 'object' && !Array.isArray(value));

  const notify = (message, type = 'success') => {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.style.setProperty('--c', type === 'error' ? '#F43F5E' : '#10B981');
    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);
    stack.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('out');
      window.setTimeout(() => toast.remove(), 320);
    }, 3200);
  };

  const save = (key, value, message) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      document.dispatchEvent(new CustomEvent('vaultflow:modules-changed'));
      notify(message);
      return true;
    } catch (error) {
      console.warn(`VaultFlow: ${key} could not be saved.`, error);
      notify('Kayıt tarayıcı depolama alanına yazılamadı.', 'error');
      return false;
    }
  };

  const renderPortfolio = () => {
    const records = readObjects(KEYS.portfolio);
    const cost = records.reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
    const value = records.reduce((sum, item) => sum + (Number(item.marketValue ?? item.cost) || 0), 0);
    const setText = (selector, text) => {
      const element = document.getElementById(selector);
      if (element) element.textContent = text;
    };
    setText('portfolio-cost-total', currency.format(cost));
    setText('portfolio-market-total', currency.format(value));
    setText('portfolio-change-total', `${value - cost < 0 ? '−' : '+'}${currency.format(Math.abs(value - cost))}`);
    const list = document.getElementById('portfolio-list');
    if (!list) return;
    list.innerHTML = records.length ? records.map((item) => `
      <div class="saas-data-row">
        <div><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.type)} · Maliyet ${currency.format(Number(item.cost) || 0)}</small></div>
        <span class="saas-row-value">${currency.format(Number(item.marketValue ?? item.cost) || 0)}</span>
        <div class="saas-row-actions"><button type="button" data-portfolio-remove="${escapeHTML(item.id)}">Kaldır</button></div>
      </div>`).join('') : '<div class="saas-empty">Portföy kaydı yok. Varlıkları elle ekleyerek izlemeye başlayın.</div>';
  };

  const renderDebts = () => {
    const records = readObjects(KEYS.debts);
    const total = records.reduce((sum, item) => sum + (Number(item.balance) || 0), 0);
    const monthlyInterest = records.reduce((sum, item) => sum + (Number(item.balance) || 0) * (Number(item.rate) || 0) / 1200, 0);
    const totalEl = document.getElementById('debt-total');
    const interestEl = document.getElementById('debt-monthly-interest');
    const list = document.getElementById('debt-list');
    if (totalEl) totalEl.textContent = currency.format(total);
    if (interestEl) interestEl.textContent = currency.format(monthlyInterest);
    if (!list) return;
    list.innerHTML = records.length ? records.map((item) => `
      <div class="saas-data-row" data-debt-row="${escapeHTML(item.id)}">
        <div><strong>${escapeHTML(item.name)}</strong><small>Yıllık oran ${Number(item.rate) || 0}% · Yaklaşık faiz ${currency.format((Number(item.balance) || 0) * (Number(item.rate) || 0) / 1200)} / ay</small></div>
        <span class="saas-row-value">${currency.format(Number(item.balance) || 0)}</span>
        <div class="saas-row-actions"><input class="input debt-payment-input" type="number" min="0.01" step="0.01" placeholder="Ödeme ₺" aria-label="${escapeHTML(item.name)} ödeme tutarı"><button type="button" data-debt-pay="${escapeHTML(item.id)}">Öde</button><button type="button" data-debt-remove="${escapeHTML(item.id)}">Kaldır</button></div>
      </div>`).join('') : '<div class="saas-empty">Takip edilen kredi veya borç kaydı yok.</div>';
  };

  const renderGoals = () => {
    const list = document.getElementById('goals-page-list');
    if (!list) return;
    const goals = readObjects(KEYS.goals);
    list.innerHTML = goals.length ? goals.slice(0, 3).map((goal) => {
      const target = Number(goal.target) || 0;
      const initial = Number(goal.initial) || 0;
      const progress = target > 0 ? Math.max(0, Math.min(100, initial / target * 100)) : 0;
      return `<div class="saas-data-row">
        <div><strong>${escapeHTML(goal.name || 'Tasarruf hedefi')}</strong><small>Başlangıç ${currency.format(initial)} · Hedef ${currency.format(target)} · Aylık katkı ${currency.format(Number(goal.monthly) || 0)}</small><div class="dashboard-goal-track"><span style="width:${progress}%"></span></div></div>
        <span class="saas-row-value">%${progress.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}</span>
        <div class="saas-row-actions"><button type="button" data-workspace-switch="simulator">Düzenle</button></div>
      </div>`;
    }).join('') : '<div class="saas-empty">Henüz tasarruf hedefi yok. Projeksiyon ekranından ilk hedefinizi oluşturun.</div>';
  };

  const renderMarketWatch = () => {
    const saved = new Set(readArray(KEYS.markets).filter((value) => typeof value === 'string'));
    const rates = window.vaultFlowRates || {};
    const fx = Number(rates.USDTRY) || 45;
    const eur = Number(rates.EURTRY) || 49;
    const gold = (Number(rates.XAUUSD) || 2700) * fx / 31.1035;
    const btc = (Number(rates.BTCUSD) || 97000) * fx;
    const values = {
      'USD/TRY': fx,
      'EUR/TRY': eur,
      'Gram Altın': gold,
      'BIST 100': Number(rates.BIST100) || 10042,
      'BTC/TRY': btc,
      'BTC/USDT': Number(rates.BTCUSD) || 97000
    };
    const format = (symbol, value) => symbol === 'BIST 100'
      ? new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(value)
      : symbol === 'BTC/USDT'
        ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)
        : currency.format(value);
    document.querySelectorAll('[data-market-watch]').forEach((input) => {
      input.checked = saved.has(input.dataset.marketWatch);
    });
    const list = document.getElementById('market-watch-list');
    if (!list) return;
    list.innerHTML = saved.size ? [...saved].map((symbol) => `
      <div class="saas-data-row"><div><strong>${escapeHTML(symbol)}</strong><small>Canlı kur veya son gösterge değeri</small></div><span class="saas-row-value">${values[symbol] ? escapeHTML(format(symbol, values[symbol])) : '—'}</span><span class="dashboard-kpi-chip">${values[symbol] ? 'Takipte' : 'Bekleniyor'}</span></div>
    `).join('') : '<div class="saas-empty">İzleme listeniz boş. Yukarıdan takip etmek istediğiniz piyasaları seçin.</div>';
  };

  const renderBills = () => {
    const records = readObjects(KEYS.bills);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const open = records.filter((bill) => !bill.paid);
    const dueSoon = open.filter((bill) => {
      const due = new Date(`${bill.date}T00:00:00`);
      return !Number.isNaN(due.getTime()) && due >= today;
    });
    const count = document.getElementById('bill-open-count');
    const total = document.getElementById('bill-upcoming-total');
    const list = document.getElementById('bill-list');
    if (count) count.textContent = String(open.length);
    if (total) total.textContent = currency.format(dueSoon.reduce((sum, bill) => sum + (Number(bill.amount) || 0), 0));
    if (!list) return;
    list.innerHTML = records.length ? records.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((bill) => {
      const due = new Date(`${bill.date}T00:00:00`);
      const days = Math.ceil((due - today) / 86400000);
      const timing = bill.paid ? 'Ödendi' : Number.isNaN(days) ? 'Tarih doğrulanamadı' : days < 0 ? `${Math.abs(days)} gün gecikmiş` : days === 0 ? 'Bugün' : `${days} gün kaldı`;
      return `<div class="saas-data-row">
        <div><strong>${escapeHTML(bill.name)}</strong><small>${escapeHTML(bill.kind)} · ${escapeHTML(bill.date)} · ${timing}</small></div>
        <span class="saas-row-value">${Number(bill.amount) > 0 ? currency.format(Number(bill.amount)) : 'Tutar belirtilmedi'}</span>
        <div class="saas-row-actions">${bill.paid ? '<span class="dashboard-kpi-chip">Tamamlandı</span>' : `<button type="button" data-bill-paid="${escapeHTML(bill.id)}">Ödendi</button>`}<button type="button" data-bill-remove="${escapeHTML(bill.id)}">Kaldır</button></div>
      </div>`;
    }).join('') : '<div class="saas-empty">Henüz fatura veya vergi hatırlatması eklenmedi.</div>';
  };

  const renderReports = () => {
    const transactions = readObjects(KEYS.transactions);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const totals = transactions.reduce((result, transaction) => {
      const amount = Number(transaction.amount) || 0;
      result.balance += transaction.type === 'income' ? amount : -amount;
      if (String(transaction.date || '').startsWith(month)) {
        if (transaction.type === 'income') result.income += amount;
        if (transaction.type === 'expense') result.expense += amount;
      }
      return result;
    }, { balance: 0, income: 0, expense: 0 });
    const count = document.getElementById('reports-tx-count');
    const balance = document.getElementById('reports-net-worth');
    const monthSummary = document.getElementById('reports-month-summary');
    if (count) count.textContent = String(transactions.length);
    if (balance) balance.textContent = currency.format(totals.balance);
    if (monthSummary) monthSummary.textContent = `${currency.format(totals.income)} / ${currency.format(totals.expense)}`;
  };

  const renderAll = () => {
    renderPortfolio();
    renderDebts();
    renderGoals();
    renderMarketWatch();
    renderBills();
    renderReports();
  };

  const bindForms = () => {
    document.getElementById('portfolio-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('portfolio-name').value.trim();
      const cost = Number(document.getElementById('portfolio-cost').value);
      const marketValue = Number(document.getElementById('portfolio-value').value);
      if (!name || !Number.isFinite(cost) || cost <= 0 || !Number.isFinite(marketValue) || marketValue < 0) {
        notify('Varlık adı ve geçerli maliyet/değer girin.', 'error');
        return;
      }
      const records = readObjects(KEYS.portfolio);
      records.push({ id: id(), name, type: document.getElementById('portfolio-type').value, cost, marketValue, createdAt: Date.now() });
      if (save(KEYS.portfolio, records, 'Portföy varlığı kaydedildi.')) event.currentTarget.reset();
    });

    document.getElementById('debt-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('debt-name').value.trim();
      const balance = Number(document.getElementById('debt-balance').value);
      const rate = Number(document.getElementById('debt-rate').value);
      if (!name || !Number.isFinite(balance) || balance <= 0 || !Number.isFinite(rate) || rate < 0 || rate > 200) {
        notify('Borç adı, bakiye ve yıllık faiz oranını kontrol edin.', 'error');
        return;
      }
      const records = readObjects(KEYS.debts);
      records.push({ id: id(), name, balance, rate, createdAt: Date.now() });
      if (save(KEYS.debts, records, 'Borç kaydı eklendi.')) event.currentTarget.reset();
    });

    document.getElementById('bill-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('bill-name').value.trim();
      const date = document.getElementById('bill-date').value;
      const amountRaw = document.getElementById('bill-amount').value;
      const amount = amountRaw === '' ? 0 : Number(amountRaw);
      const dueDate = new Date(`${date}T00:00:00`);
      if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dueDate.getTime()) || !Number.isFinite(amount) || amount < 0) {
        notify('Açıklama, geçerli tarih ve sıfır veya üzeri tutar girin.', 'error');
        return;
      }
      const records = readObjects(KEYS.bills);
      records.push({ id: id(), name, date, kind: document.getElementById('bill-kind').value, amount, paid: false, createdAt: Date.now() });
      if (save(KEYS.bills, records, 'Hatırlatma takvime eklendi.')) event.currentTarget.reset();
    });

    document.querySelectorAll('[data-market-watch]').forEach((input) => input.addEventListener('change', () => {
      const selected = [...document.querySelectorAll('[data-market-watch]:checked')].map((item) => item.dataset.marketWatch);
      save(KEYS.markets, selected, 'Piyasa izleme listeniz güncellendi.');
    }));

    document.querySelectorAll('[data-report-action]').forEach((button) => button.addEventListener('click', () => {
      if (button.dataset.reportAction === 'csv') document.getElementById('export-csv-btn')?.click();
      else if (button.dataset.reportAction === 'pdf') window.print();
    }));

    document.addEventListener('click', (event) => {
      const target = event.target?.closest?.('[data-portfolio-remove], [data-debt-remove], [data-debt-pay], [data-bill-paid], [data-bill-remove], [data-workspace-switch]');
      if (!target) return;
      if (target.dataset.workspaceSwitch) {
        [...document.querySelectorAll('[data-view-target]')]
          .find((button) => button.dataset.viewTarget === target.dataset.workspaceSwitch)?.click();
      } else if (target.dataset.portfolioRemove) {
        const next = readObjects(KEYS.portfolio).filter((item) => item.id !== target.dataset.portfolioRemove);
        save(KEYS.portfolio, next, 'Portföy kaydı kaldırıldı.');
      } else if (target.dataset.debtRemove) {
        const next = readObjects(KEYS.debts).filter((item) => item.id !== target.dataset.debtRemove);
        save(KEYS.debts, next, 'Borç kaydı kaldırıldı.');
      } else if (target.dataset.debtPay) {
        const row = target.closest('[data-debt-row]');
        const payment = Number(row?.querySelector('.debt-payment-input')?.value);
        const records = readObjects(KEYS.debts);
        const debt = records.find((item) => item.id === target.dataset.debtPay);
        if (!debt || !Number.isFinite(payment) || payment <= 0) {
          notify('Geçerli bir ödeme tutarı girin.', 'error');
          return;
        }
        const balance = Number(debt.balance);
        if (!Number.isFinite(balance) || balance <= 0) {
          notify('Borç bakiyesi geçersiz; kaydı gözden geçirin.', 'error');
          return;
        }
        debt.balance = Math.max(0, balance - payment);
        const next = records.filter((item) => Number(item.balance) > 0);
        save(KEYS.debts, next, debt.balance > 0 ? 'Borç bakiyesi güncellendi.' : 'Borç tamamen ödendi.');
      } else if (target.dataset.billPaid) {
        const next = readObjects(KEYS.bills).map((bill) => bill.id === target.dataset.billPaid ? { ...bill, paid: true } : bill);
        save(KEYS.bills, next, 'Hatırlatma ödendi olarak işaretlendi.');
      } else if (target.dataset.billRemove) {
        const next = readObjects(KEYS.bills).filter((bill) => bill.id !== target.dataset.billRemove);
        save(KEYS.bills, next, 'Hatırlatma kaldırıldı.');
      }
    });
  };

  const start = () => {
    bindForms();
    renderAll();
    document.addEventListener('vaultflow:data-changed', renderReports);
    document.addEventListener('vaultflow:modules-changed', renderAll);
    document.addEventListener('vaultflow:rates-updated', renderMarketWatch);
    window.addEventListener('storage', (event) => {
      if (Object.values(KEYS).includes(event.key)) renderAll();
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
