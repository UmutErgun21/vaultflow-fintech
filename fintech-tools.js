'use strict';

(() => {
  const KEYS = {
    cards: 'vaultflow_cards_v1',
    frozen: 'vaultflow_card_frozen_v1',
    cardLimit: 'vaultflow_card_limit_v1',
    transactions: 'vaultflow_data_v1',
    portfolio: 'vaultflow_portfolio_v1',
    markets: 'vaultflow_market_watch_v1',
    trades: 'vaultflow_market_trades_v1'
  };
  const categories = ['Maaş', 'Freelance/Ek Gelir', 'Kira & Aidat', 'Market & Gıda', 'Eğlence & Sosyal', 'Faturalar', 'Ulaşım', 'Teknoloji & Abonelik', 'Yatırım', 'Diğer'];
  const quotes = [
    { key: 'USD/TRY', label: 'USD / TRY', base: 34.72, digits: 2 },
    { key: 'EUR/TRY', label: 'EUR / TRY', base: 37.84, digits: 2 },
    { key: 'Gram Altın', label: 'Gram Altın', base: 3028.5, digits: 2 },
    { key: 'BTC/TRY', label: 'BTC / TRY', base: 2385000, digits: 0 },
    { key: 'BIST 100', label: 'BIST 100', base: 10042, digits: 0 }
  ];
  const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
  const dateISO = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const read = (key, fallback) => {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch (error) {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      toast('Değişiklik yerel depolamaya kaydedilemedi.', 'error');
      return false;
    }
  };
  const toast = (message, type = 'success') => {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const element = document.createElement('div');
    element.className = 'toast';
    element.style.setProperty('--c', type === 'error' ? '#F43F5E' : '#10B981');
    element.textContent = message;
    stack.appendChild(element);
    window.setTimeout(() => element.remove(), 3400);
  };
  const modal = (id, open) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.classList.toggle('open', open);
    element.setAttribute('aria-hidden', String(!open));
    if (open) element.querySelector('input,button,select')?.focus();
  };
  const getTransactions = () => {
    const records = read(KEYS.transactions, []);
    return Array.isArray(records) ? records : [];
  };
  const getRates = () => Object.fromEntries(quotes.map((quote, index) => {
    const phase = Date.now() / 3600000 + index * 1.7;
    const multiplier = 1 + Math.sin(phase) * 0.0018;
    return [quote.key, quote.base * multiplier];
  }));
  let quickType = 'expense';

  const switchView = (view) => {
    const button = document.querySelector(`[data-view-target="${view}"]`);
    if (button) button.click();
    else if (view === 'overview') document.querySelector('[data-view-target="cockpit"]')?.click();
  };

  const initQuickTransaction = () => {
    const form = document.getElementById('quick-transaction-form');
    const categorySelect = document.getElementById('quick-tx-category');
    const accountSelect = document.getElementById('quick-tx-account');
    const transferTo = document.getElementById('quick-tx-transfer-to');
    if (!form || !categorySelect || !accountSelect || !transferTo) return;
    categorySelect.innerHTML = categories.map((item) => `<option value="${escapeHTML(item)}">${escapeHTML(item)}</option>`).join('');
    const accounts = window.vaultFlowApp?.accounts?.items || [{ id: 'account-main', name: 'Ana Vadesiz' }, { id: 'account-savings', name: 'Birikim Kasası' }];
    const options = accounts.map((item) => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)}</option>`).join('');
    accountSelect.innerHTML = options;
    transferTo.innerHTML = options;
    if (accounts.length > 1) transferTo.selectedIndex = 1;

    document.querySelectorAll('[data-quick-type]').forEach((button) => button.addEventListener('click', () => {
      quickType = button.dataset.quickType;
      document.querySelectorAll('[data-quick-type]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      const transfer = quickType === 'transfer';
      document.querySelector('[data-quick-category-field]').hidden = transfer;
      document.querySelector('[data-quick-transfer-fields]').hidden = !transfer;
      document.getElementById('quick-transaction-title').textContent = transfer ? 'Para Transferi' : quickType === 'income' ? 'Gelir Ekle' : 'Gider Ekle';
      document.getElementById('quick-transaction-form').querySelector('[type="submit"]').textContent = transfer ? 'Transferi Kaydet' : 'İşlemi Kaydet';
      if (quickType === 'income') categorySelect.value = 'Maaş';
      else if (!transfer) categorySelect.value = 'Market & Gıda';
    }));

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const app = window.vaultFlowApp;
      const amount = Math.round(Number(document.getElementById('quick-tx-amount').value) * 100) / 100;
      const description = document.getElementById('quick-tx-description').value.trim();
      const date = document.getElementById('quick-tx-date').value;
      if (!app || !Number.isFinite(amount) || amount <= 0 || !description || !date) {
        toast('Tutar, açıklama ve tarih alanlarını kontrol edin.', 'error');
        return;
      }
      const type = quickType;
      const record = {
        type,
        amount,
        description,
        category: type === 'transfer' ? 'Transfer' : categorySelect.value,
        date,
        accountId: accountSelect.value,
        ...(type === 'transfer' ? { transferTo: transferTo.value } : {})
      };
      app.store.add(record);
      app.render();
      form.reset();
      document.getElementById('quick-tx-date').value = dateISO();
      modal('quick-transaction-backdrop', false);
      toast(type === 'income' ? 'Gelir kaydedildi.' : type === 'transfer' ? 'Transfer kaydedildi; net varlık etkilenmedi.' : 'Gider kaydedildi.');
    });
    document.getElementById('quick-tx-date').value = dateISO();
  };

  const initCards = () => {
    const limitRange = document.getElementById('card-limit-range');
    const savedLimit = Number(read(KEYS.cardLimit, 35000)) || 35000;
    if (limitRange) limitRange.value = String(Math.max(Number(limitRange.min), Math.min(Number(limitRange.max), savedLimit)));
    const updateLimitLabel = () => {
      const output = document.getElementById('card-limit-value');
      if (output && limitRange) output.textContent = money.format(Number(limitRange.value));
    };
    limitRange?.addEventListener('input', updateLimitLabel);
    updateLimitLabel();

    const renderCards = () => {
      const host = document.getElementById('extra-cards-grid');
      if (!host) return;
      const cards = read(KEYS.cards, []);
      host.innerHTML = Array.isArray(cards) ? cards.map((card) => `
        <article class="new-virtual-card ${escapeHTML(card.color)}" data-extra-card="${escapeHTML(card.id)}" style="position:relative">
          ${card.frozen ? '<span class="card-freeze-badge">Kart Donduruldu</span>' : ''}
          <div class="virtual-card-top"><strong>VaultFlow · ${escapeHTML(card.name)}</strong><span>V</span></div>
          <div class="virtual-card-number">•••• · •••• · •••• · ${escapeHTML(card.last4)}</div>
          <div class="virtual-card-bottom"><span class="virtual-card-holder">UMUT ERGÜN</span><span class="virtual-card-expiry">12/29</span></div>
          <button type="button" class="card-action card-delete" data-extra-card-freeze="${escapeHTML(card.id)}" aria-pressed="${String(Boolean(card.frozen))}">${card.frozen ? 'Kartı Aç' : 'Dondur'}</button>
        </article>`).join('') : '';
    };
    const updateFreezeUI = () => {
      const frozen = Boolean(read(KEYS.frozen, false));
      document.querySelectorAll('.virtual-card:not(.new-virtual-card)').forEach((card) => {
        card.classList.toggle('is-frozen', frozen);
        let badge = card.querySelector('[data-frozen-badge]');
        if (frozen && !badge) {
          badge = document.createElement('span');
          badge.className = 'card-freeze-badge';
          badge.dataset.frozenBadge = 'true';
          badge.textContent = 'Kart Donduruldu';
          card.appendChild(badge);
        } else if (!frozen) badge?.remove();
      });
      document.querySelectorAll('[data-card-action="freeze"]').forEach((button) => {
        button.setAttribute('aria-pressed', String(frozen));
        button.lastChild.textContent = frozen ? 'Donduruldu' : 'Dondur';
      });
      document.querySelectorAll('#virtual-card-state').forEach((state) => {
        state.textContent = frozen ? 'Kart Donduruldu · İşlemlere kapalı' : 'Kartın kullanıma hazır';
        state.classList.toggle('is-frozen', frozen);
      });
      document.querySelectorAll('[data-monthly-card-limit]').forEach((item) => {
        item.textContent = money.format(Number(read(KEYS.cardLimit, 35000)) || 35000);
      });
      renderCards();
    };
    updateFreezeUI();

    document.getElementById('card-limit-save')?.addEventListener('click', () => {
      if (write(KEYS.cardLimit, Number(limitRange?.value) || 35000)) {
        updateFreezeUI();
        modal('card-limit-backdrop', false);
        toast('Aylık kart limiti güncellendi.');
      }
    });
    document.getElementById('new-card-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('new-card-name').value.trim();
      if (!name) return;
      const cards = read(KEYS.cards, []);
      const next = Array.isArray(cards) ? cards : [];
      next.push({
        id: window.crypto?.randomUUID?.() || `card_${Date.now()}`,
        name: name.slice(0, 32),
        color: document.getElementById('new-card-color').value,
        last4: String(Math.floor(1000 + Math.random() * 9000)),
        frozen: false,
        createdAt: Date.now()
      });
      if (!write(KEYS.cards, next)) return;
      event.currentTarget.reset();
      renderCards();
      modal('new-card-backdrop', false);
      toast('Sanal kart oluşturuldu.');
    });

    document.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-card-action], [data-card-limit-open], [data-new-card], [data-copy-card], [data-extra-card-freeze]');
      if (!action) return;
      if (action.dataset.cardAction === 'details') {
        const panel = action.closest('.cockpit-card-panel');
        const details = panel?.querySelector('[data-card-details]');
        const show = !details?.classList.contains('is-visible');
        details?.classList.toggle('is-visible', show);
        action.setAttribute('aria-pressed', String(show));
        action.lastChild.textContent = show ? 'Detayları Gizle' : 'Detayları Göster';
        panel?.querySelectorAll('[data-card-cvv]').forEach((item) => { item.textContent = show ? '284' : '•••'; });
        return;
      }
      if (action.dataset.cardAction === 'freeze') {
        write(KEYS.frozen, !Boolean(read(KEYS.frozen, false)));
        updateFreezeUI();
        return;
      }
      if (action.hasAttribute('data-card-limit-open')) {
        limitRange.value = String(Number(read(KEYS.cardLimit, 35000)) || 35000);
        updateLimitLabel();
        modal('card-limit-backdrop', true);
      } else if (action.hasAttribute('data-new-card')) modal('new-card-backdrop', true);
      else if (action.dataset.copyCard) {
        const value = action.dataset.copyCard === 'cvv' ? '284' : '4532 8910 2341 4182';
        try {
          await navigator.clipboard.writeText(value);
          toast(`${action.dataset.copyCard === 'cvv' ? 'CVV' : 'Kart numarası'} kopyalandı.`);
        } catch (error) {
          toast('Kopyalama izni yok; kart detayını seçerek kopyalayın.', 'error');
        }
      } else if (action.dataset.extraCardFreeze) {
        const cards = read(KEYS.cards, []);
        const next = (Array.isArray(cards) ? cards : []).map((card) => card.id === action.dataset.extraCardFreeze ? { ...card, frozen: !card.frozen } : card);
        if (write(KEYS.cards, next)) renderCards();
      }
    });
  };

  const initStatement = () => {
    const open = () => {
      const now = new Date();
      const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const rows = getTransactions().filter((item) => String(item.date).startsWith(key)).sort((a, b) => b.date.localeCompare(a.date));
      const income = rows.filter((item) => item.type === 'income').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const expense = rows.filter((item) => item.type === 'expense').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const transfers = rows.filter((item) => item.type === 'transfer').length;
      document.getElementById('statement-period').textContent = now.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
      document.getElementById('statement-content').innerHTML = `
        <div class="statement-totals"><div class="statement-total"><span>Gelir</span><strong>${money.format(income)}</strong></div><div class="statement-total"><span>Gider</span><strong>${money.format(expense)}</strong></div><div class="statement-total"><span>Net Akış</span><strong>${money.format(income - expense)}</strong></div></div>
        <p class="market-disclaimer">${rows.length} işlem · ${transfers} transfer · Yalnızca seçili ayın yerel kayıtları</p>
        <div class="statement-table-wrap"><table class="statement-table"><thead><tr><th>Tarih</th><th>Açıklama</th><th>Kategori</th><th>Tutar</th></tr></thead><tbody>${rows.length ? rows.map((item) => `<tr><td>${escapeHTML(item.date)}</td><td>${escapeHTML(item.description)}</td><td>${escapeHTML(item.category)}</td><td>${item.type === 'income' ? '+' : item.type === 'expense' ? '−' : '↔'}${money.format(Number(item.amount) || 0)}</td></tr>`).join('') : '<tr><td colspan="4">Bu ay için işlem yok.</td></tr>'}</tbody></table></div>`;
      modal('statement-backdrop', true);
    };
    window.vaultFlowOpenStatement = open;
    document.getElementById('hero-export')?.addEventListener('click', open);
    document.querySelectorAll('[data-dashboard-action="report"]').forEach((button) => button.addEventListener('click', open));
    document.querySelectorAll('[data-report-action="pdf"]').forEach((button) => button.addEventListener('click', open));
    document.getElementById('statement-print')?.addEventListener('click', () => {
      document.body.classList.add('printing-statement');
      window.print();
    });
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-statement'));
    document.getElementById('statement-csv')?.addEventListener('click', () => document.getElementById('export-csv-btn')?.click());
  };

  const initMarkets = () => {
    const renderQuotes = () => {
      const host = document.getElementById('market-quote-grid');
      if (!host) return;
      const rates = getRates();
      host.innerHTML = quotes.map((quote, index) => {
        const movement = Math.sin(Date.now() / 7200000 + index) * 0.7;
        return `<article class="market-quote"><span>${escapeHTML(quote.label)}</span><strong>${quote.key === 'BIST 100' ? number.format(rates[quote.key]) : money.format(rates[quote.key])}</strong><small>${movement >= 0 ? '+' : ''}%${Math.abs(movement).toFixed(2)} · Simüle</small></article>`;
      }).join('');
      const ratesForInput = getRates();
      const amount = Number(document.getElementById('market-convert-amount')?.value) || 0;
      const pair = document.getElementById('market-convert-pair')?.value || 'USD/TRY';
      const result = pair === 'USD/TRY' ? amount * ratesForInput['USD/TRY']
        : pair === 'EUR/TRY' ? amount * ratesForInput['EUR/TRY']
          : pair === 'TRY/USD' ? amount / ratesForInput['USD/TRY']
            : pair === 'TRY/EUR' ? amount / ratesForInput['EUR/TRY']
              : amount / ratesForInput['Gram Altın'];
      const output = document.getElementById('market-convert-result');
      if (output) output.textContent = `${number.format(amount)} ${pair.startsWith('TRY') ? '₺' : pair === 'Gram Altın' ? '₺' : pair.split('/')[0]} = ${pair === 'TRY/USD' || pair === 'TRY/EUR' || pair === 'Gram Altın' ? number.format(result) : money.format(result)} ${pair === 'TRY/USD' ? 'USD' : pair === 'TRY/EUR' ? 'EUR' : pair === 'Gram Altın' ? 'gram altın' : 'TRY'}`;
    };
    document.getElementById('market-convert-amount')?.addEventListener('input', renderQuotes);
    document.getElementById('market-convert-pair')?.addEventListener('change', renderQuotes);
    renderQuotes();
    window.setInterval(renderQuotes, 60000);

    document.getElementById('market-trade-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const asset = document.getElementById('market-trade-asset').value;
      const side = document.getElementById('market-trade-side').value;
      const units = Number(document.getElementById('market-trade-amount').value);
      const rate = getRates()[asset];
      const amount = Math.round(units * rate * 100) / 100;
      if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(amount) || amount <= 0) {
        toast('Geçerli bir miktar girin.', 'error');
        return;
      }
      const type = side === 'buy' ? 'expense' : 'income';
      const app = window.vaultFlowApp;
      if (!app) return;
      const trade = { id: window.crypto?.randomUUID?.() || `trade_${Date.now()}`, asset, side, units, rate, amount, date: dateISO() };
      app.store.add({ type, amount, description: `${asset} ${side === 'buy' ? 'alım' : 'satım'} simülasyonu · ${number.format(units)}`, category: 'Yatırım', date: trade.date, asset, units, simulated: true });
      write(KEYS.trades, [...read(KEYS.trades, []), trade]);
      app.render();
      event.currentTarget.reset();
      toast(`${asset} ${side === 'buy' ? 'alım' : 'satım'} simülasyonu kaydedildi.`);
    });
  };

  const initPalette = () => {
    const input = document.getElementById('cmd-input');
    const list = document.getElementById('cmd-list');
    if (!input || !list) return;
    const pages = [
      ['cockpit', 'Genel Bakış', 'lucide:layout-grid'], ['analytics', 'Analitik', 'lucide:chart-no-axes-combined'],
      ['goals', 'Hedefler', 'lucide:target'], ['cards', 'Kartlarım', 'lucide:credit-card'],
      ['bills', 'Fatura Takvimi', 'lucide:calendar-days'], ['markets', 'Döviz / Kripto', 'lucide:chart-candlestick'],
      ['reports', 'Raporlar', 'lucide:file-chart-column-increasing'], ['profile', 'Ayarlar', 'lucide:settings-2'],
      ['transactions', 'İşlemler', 'lucide:arrow-left-right'], ['budgets', 'Bütçe Limitleri', 'lucide:chart-pie']
    ];
    const actions = [
      ['income', '+ Gelir Ekle', 'lucide:circle-plus'], ['expense', '+ Gider Ekle', 'lucide:circle-minus'],
      ['export', 'PDF / CSV Dışa Aktar', 'lucide:download'], ['freeze', 'Kartı Dondur / Aç', 'lucide:snowflake']
    ];
    const render = () => {
      const query = input.value.trim().toLocaleLowerCase('tr-TR');
      const base = [
        ...pages.filter(([, label]) => label.toLocaleLowerCase('tr-TR').includes(query)).map(([view, label, icon]) => ({ label, icon, command: `view:${view}`, hint: 'Sayfa' })),
        ...actions.filter(([, label]) => label.toLocaleLowerCase('tr-TR').includes(query)).map(([action, label, icon]) => ({ label, icon, command: `action:${action}`, hint: 'Hızlı eylem' }))
      ];
      const tx = getTransactions().filter((item) => `${item.description} ${item.category}`.toLocaleLowerCase('tr-TR').includes(query));
      const categoryMatches = categories.filter((category) => category.toLocaleLowerCase('tr-TR').includes(query));
      if (query) {
        categoryMatches.slice(0, 4).forEach((category) => base.push({ label: category, icon: 'lucide:tag', command: `category:${category}`, hint: 'Kategori' }));
        tx.slice(0, 5).forEach((item) => base.push({ label: item.description, icon: item.type === 'income' ? 'lucide:arrow-down-left' : 'lucide:arrow-up-right', command: `transaction:${item.id}`, hint: money.format(Number(item.amount) || 0) }));
      }
      list.innerHTML = base.length ? base.map((item, index) => `<button type="button" class="cmd-item" data-palette-command="${escapeHTML(item.command)}" aria-selected="${index === 0}"><span class="cmd-item-left"><iconify-icon icon="${escapeHTML(item.icon)}"></iconify-icon>${escapeHTML(item.label)}</span><kbd class="kbd">${escapeHTML(item.hint)}</kbd></button>`).join('') : '<div class="empty">Eşleşme bulunamadı.</div>';
    };
    const open = document.getElementById('cmd-open-btn');
    open?.addEventListener('click', () => requestAnimationFrame(render));
    input.addEventListener('input', render);
    input.addEventListener('keydown', (event) => {
      const options = [...list.querySelectorAll('[data-palette-command]')];
      const current = options.findIndex((option) => option.getAttribute('aria-selected') === 'true');
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const offset = event.key === 'ArrowDown' ? 1 : -1;
        const next = (current + offset + options.length) % options.length;
        options.forEach((option, index) => option.setAttribute('aria-selected', String(index === next)));
        options[next]?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && options.length) {
        event.preventDefault();
        options[Math.max(0, current)]?.click();
      }
    });
    list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-palette-command]');
      if (!button) return;
      const [kind, value] = button.dataset.paletteCommand.split(':');
      document.getElementById('cmd-backdrop').classList.remove('open');
      document.getElementById('cmd-backdrop').setAttribute('aria-hidden', 'true');
      if (kind === 'view') switchView(value);
      else if (kind === 'action' && ['income', 'expense'].includes(value)) openQuick(value);
      else if (kind === 'action' && value === 'export') openStatementFromPalette();
      else if (kind === 'action' && value === 'freeze') document.querySelector('[data-card-action="freeze"]')?.click();
      else if (kind === 'category') {
        switchView('transactions');
        const select = document.getElementById('category-filter');
        if (select) { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (kind === 'transaction') {
        const target = getTransactions().find((item) => item.id === value);
        switchView('transactions');
        const search = document.getElementById('history-search');
        if (search && target) { search.value = target.description; search.dispatchEvent(new Event('input', { bubbles: true })); }
      }
    });
    render();
  };

  function openQuick(type = 'expense') {
    modal('quick-transaction-backdrop', true);
    const button = document.querySelector(`[data-quick-type="${type}"]`);
    button?.click();
  }
  function openStatementFromPalette() {
    window.vaultFlowOpenStatement?.();
  }

  const initEvents = () => {
    const openQuickCapture = (event) => {
      const target = event.target.closest('#topbar-new-tx, #hero-quick-add, [data-dashboard-action="income"], [data-dashboard-action="expense"], [data-dashboard-action="transfer"]');
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const type = target.dataset.dashboardAction || 'expense';
      openQuick(type === 'transfer' ? 'transfer' : type);
    };
    document.addEventListener('click', openQuickCapture, true);
    document.addEventListener('click', (event) => {
      if (event.target.closest('#hero-export, [data-dashboard-action="report"], [data-report-action="pdf"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openStatementFromPalette();
      }
    }, true);
    document.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', () => {
      const backdrop = button.closest('.finance-backdrop');
      if (backdrop) modal(backdrop.id, false);
    }));
    document.querySelectorAll('.finance-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) modal(backdrop.id, false);
    }));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') document.querySelectorAll('.finance-backdrop.open').forEach((element) => modal(element.id, false));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') requestAnimationFrame(() => document.getElementById('cmd-input')?.select());
    });
    document.getElementById('market-convert-amount')?.addEventListener('focus', () => switchView('markets'));
    document.getElementById('market-trade-form')?.addEventListener('focusin', () => switchView('markets'), { once: true });
  };

  const start = () => {
    initQuickTransaction();
    initCards();
    initStatement();
    initMarkets();
    initPalette();
    initEvents();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();