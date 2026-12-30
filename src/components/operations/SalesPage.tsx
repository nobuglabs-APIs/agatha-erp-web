import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { mediaUrl, NetworkError, request } from '../../api/client';
import {
  listenOfflineChanges,
  queuePendingSale,
} from '../../api/offlineStore';
import type { Customer, Product, Sale } from './shared';
import { getErrorMessage, listPage, money, parseAmountCents } from './shared';
import { CommerceExtras } from '../../verticals/commerce/CommerceExtras';
import { commerceTheme, type CommerceExtraTab } from '../../verticals/commerce/commerceTheme';
import { DocumentSheet } from './DocumentSheet';
import { Pagination, usePagination } from './Pagination';

const paymentMethods = [
  { value: 'cash', label: 'Dinheiro' },
  { value: 'multicaixa_express', label: 'Multicaixa Express' },
  { value: 'card', label: 'Cartão' },
  { value: 'bank_transfer', label: 'Transferência' },
  { value: 'other', label: 'Outro' },
];

type PaymentMode = 'full' | 'partial' | 'credit';

interface CashSession {
  id: string;
  status: 'open' | 'closed';
  opening_cash_cents: number;
  expected_cash_cents: number | null;
  opened_at: string;
}

interface Promotion {
  id: string;
  code: string;
  discount_bp: number;
  min_total_cents: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  product_ids: string[];
}

export function SalesPage({ companyId }: { companyId: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('full');
  const [partialAmountInput, setPartialAmountInput] = useState('');
  const [promotionCode, setPromotionCode] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sheetDocumentId, setSheetDocumentId] = useState<string | null>(null);
  const [extraTab, setExtraTab] = useState<'pos' | CommerceExtraTab>('pos');
  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [cashLoading, setCashLoading] = useState(true);
  const [openingAmount, setOpeningAmount] = useState('0.00');
  const [cashBusy, setCashBusy] = useState(false);
  const [cashError, setCashError] = useState('');
  const [cashNotice, setCashNotice] = useState('');
  const [cashModalOpen, setCashModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [productResult, customerResult, promotionResult] = await Promise.all([
        listPage<Product>('/products', companyId, 100),
        listPage<Customer>('/customers', companyId, 100),
        listPage<Promotion>('/commerce/promotions?active_only=true', companyId, 100).catch(() => ({ items: [] })),
      ]);
      setProducts(productResult.items);
      setCustomers(customerResult.items);
      setPromotions(promotionResult.items);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar o ponto de venda.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => listenOfflineChanges((changedCompanyId) => {
    if (changedCompanyId === companyId) void loadData();
  }), [companyId, loadData]);

  const loadCash = useCallback(async () => {
    setCashLoading(true);
    setCashError('');
    try {
      const active = await request<CashSession | null>('/cash-register/active', { companyId });
      setCashSession(active);
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'Não foi possível carregar o estado do caixa.'));
    } finally {
      setCashLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadCash(); }, [loadCash]);

  async function openCashSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cents = parseAmountCents(openingAmount);
    if (cents === null || cents < 0) return;
    setCashBusy(true);
    setCashError('');
    setCashNotice('');
    try {
      await request<CashSession>('/cash-register/sessions', { method: 'POST', companyId, body: { opening_cash_cents: cents } });
      setCashNotice('Caixa aberto com sucesso.');
      setError('');
      setCashModalOpen(false);
      await loadCash();
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'Não foi possível abrir o caixa.'));
    } finally {
      setCashBusy(false);
    }
  }

  const filteredProducts = useMemo(() => {
    const query = productQuery.trim().toLocaleLowerCase();
    return products.filter((product) => !query
      || product.name.toLocaleLowerCase().includes(query)
      || product.sku.toLocaleLowerCase().includes(query)
      || product.barcode?.toLocaleLowerCase().includes(query));
  }, [productQuery, products]);
  const cartEntries = products.filter((product) => cart[product.id] > 0);
  const subtotalCents = cartEntries.reduce((sum, product) => sum + product.unit_price_cents * cart[product.id], 0);
  const taxCents = cartEntries.reduce((sum, product) => {
    const lineSubtotal = BigInt(product.unit_price_cents) * BigInt(cart[product.id]);
    const tax = (lineSubtotal * BigInt(product.tax_rate_bp) + 5_000n) / 10_000n;
    return sum + Number(tax);
  }, 0);
  const totalCents = subtotalCents + taxCents;
  const lineTotalCents = (product: Product) => {
    const lineSubtotal = BigInt(product.unit_price_cents) * BigInt(cart[product.id]);
    const lineTax = (lineSubtotal * BigInt(product.tax_rate_bp) + 5_000n) / 10_000n;
    return Number(lineSubtotal + lineTax);
  };
  const activePromotion = useMemo(() => {
    const code = promotionCode.trim().toUpperCase();
    if (!code) return null;
    return promotions.find((promotion) => promotion.code.toUpperCase() === code) ?? null;
  }, [promotionCode, promotions]);
  const eligibleGrossCents = activePromotion && activePromotion.product_ids.length > 0
    ? cartEntries.reduce((sum, product) => activePromotion.product_ids.includes(product.id) ? sum + lineTotalCents(product) : sum, 0)
    : totalCents;
  const discountCents = activePromotion && totalCents >= activePromotion.min_total_cents
    ? Math.min(eligibleGrossCents, Math.round((eligibleGrossCents * activePromotion.discount_bp) / 10_000))
    : 0;
  const netTotalCents = Math.max(0, totalCents - discountCents);
  const paidCents = paymentMode === 'full'
    ? netTotalCents
    : paymentMode === 'partial'
      ? parseAmountCents(partialAmountInput)
      : 0;
  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId);
  const filteredCustomers = useMemo(() => {
    const query = customerQuery.trim().toLocaleLowerCase();
    if (!query) return customers.slice(0, 6);
    return customers.filter((customer) => [
      customer.name,
      customer.trade_name,
      customer.nif,
      customer.email,
      customer.phone,
      customer.address,
      customer.province,
      customer.country,
      customer.customer_type,
    ].some((value) => value?.toLocaleLowerCase().includes(query))).slice(0, 8);
  }, [customerQuery, customers]);
  const productPaging = usePagination(filteredProducts, 5);
  const cartPaging = usePagination(cartEntries, 5);
  const customerPaging = usePagination(filteredCustomers, 5);
  const canCheckout = cartEntries.length > 0
    && netTotalCents > 0
    && paidCents !== null
    && paidCents >= 0
    && paidCents <= netTotalCents
    && (paidCents === netTotalCents || Boolean(selectedCustomerId))
    && cartEntries.every((product) => !product.track_stock || product.stock_quantity >= cart[product.id]);

  function addToCart(product: Product) {
    setCart((current) => ({ ...current, [product.id]: (current[product.id] || 0) + 1 }));
  }

  function changeQuantity(productId: string, delta: number) {
    setCart((current) => {
      const quantity = (current[productId] || 0) + delta;
      if (quantity <= 0) {
        const next = { ...current };
        delete next[productId];
        return next;
      }
      return { ...current, [productId]: quantity };
    });
  }

  async function checkout() {
    if (!canCheckout || cashLoading) return;
    if (!cashSession) {
      setError('Abra o caixa antes de confirmar a venda.');
      setCashModalOpen(true);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        customer_id: selectedCustomerId || null,
        items: cartEntries.map((product) => ({ product_id: product.id, quantity: cart[product.id] })),
        payments: paidCents ? [{ method: paymentMethod, amount_cents: paidCents }] : [],
        promotion_code: promotionCode.trim().toUpperCase() || null,
      };
      let sale: Sale;
      try {
        sale = await request<Sale>('/sales', {
          method: 'POST',
          companyId,
          headers: { 'Idempotency-Key': idempotencyKey },
          body: payload,
        });
      } catch (reason) {
        if (!(reason instanceof NetworkError)) throw reason;
        const preview: Sale = {
          id: `offline:${idempotencyKey}`,
          offline_idempotency_key: idempotencyKey,
          number: 0,
          customer_id: selectedCustomerId || null,
          status: 'pending_sync',
          subtotal_cents: subtotalCents,
          tax_cents: taxCents,
          discount_cents: discountCents,
          total_cents: netTotalCents,
          paid_cents: paidCents,
          refunded_cents: 0,
          created_at: new Date().toISOString(),
          invoice_document_id: null,
          invoice_document_number: null,
          invoice_document_type: null,
          offline_sync_status: 'pending',
        };
        await queuePendingSale({
          idempotencyKey,
          companyId,
          payload,
          preview,
          createdAt: preview.created_at,
          status: 'pending',
          error: null,
        });
        setNotice('Venda guardada neste dispositivo. Valores, stock e documento fiscal serão confirmados pela API ao sincronizar.');
        setCart({});
        setSelectedCustomerId('');
        setCustomerQuery('');
        setCustomerSearchOpen(false);
        setPaymentMode('full');
        setPartialAmountInput('');
        setPromotionCode('');
        await loadData();
        return;
      }
      const documentLabel = sale.invoice_document_type === 'invoice_receipt' ? 'fatura-recibo' : 'fatura';
      setNotice(sale.invoice_document_number
        ? `Venda #${sale.number} registada e ${documentLabel} ${sale.invoice_document_number} emitida.`
        : `Venda #${sale.number} registada. Documento fiscal não retornado.`);
      setCart({});
      setSelectedCustomerId('');
      setCustomerQuery('');
      setCustomerSearchOpen(false);
      setPaymentMode('full');
      setPartialAmountInput('');
      setPromotionCode('');
      if (sale.invoice_document_id) setSheetDocumentId(sale.invoice_document_id);
      await loadData();
    } catch (reason) {
      const message = getErrorMessage(reason, 'Não foi possível concluir a venda.');
      if (message.includes('open the cash register before making a sale')) {
        setCashSession(null);
        setError('Abra o caixa antes de confirmar a venda.');
        setCashModalOpen(true);
      } else {
        setError(message.includes('for pharmacy products must use the pharmacy workflow')
          ? 'Este medicamento é controlado por lote. Registe a venda em Farmácia > Balcão para validar a validade e consumir os lotes corretamente.'
          : message.includes('promotion is not active or does not exist')
            ? 'O código de promoção não existe ou não está ativo.'
            : message.includes('sale total is below the promotion minimum')
              ? 'O total da venda é inferior ao mínimo da promoção.'
              : message.includes('payments exceed the sale total')
                ? 'O valor recebido é superior ao total da venda com desconto.'
                : message);
      }
    } finally {
      setBusy(false);
    }
  }

  if (extraTab !== 'pos') {
    return <CommerceExtras companyId={companyId} activeTab={extraTab} onSelectTab={setExtraTab} />;
  }

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div><span className="eyebrow">PONTO DE VENDA</span><h1>Vendas</h1><p>Registe vendas com preços do catálogo e atualização automática do stock.</p></div>
        <div className="ops-page-actions">
          <button type="button" className="button button--secondary" disabled={cashLoading} onClick={() => setCashModalOpen(true)}>{cashSession ? 'Caixa aberto' : 'Abertura do caixa'}</button>
          <nav className="ops-vertical-tabs" style={commerceTheme} aria-label="Áreas de Vendas">
            <button type="button" className="ops-vertical-tab ops-vertical-tab--active" onClick={() => setExtraTab('pos')}>Venda</button>
            <button type="button" className="ops-vertical-tab" onClick={() => setExtraTab('promotions')}>Promoções</button>
            <button type="button" className="ops-vertical-tab" onClick={() => setExtraTab('returns')}>Devoluções</button>
          </nav>
        </div>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {cashError && <div className="ops-alert ops-alert--error" role="alert">{cashError}</div>}
      {cashNotice && <div className="ops-alert ops-alert--success" role="status">{cashNotice}</div>}
      <section className="ops-pos-layout">
        <div className="ops-card ops-pos-catalog">
          <div className="ops-table-toolbar">
            <div><h2>Selecionar artigos</h2><p>{products.length} produtos ativos</p></div>
            <label className="ops-search ops-search--inline"><span aria-hidden="true">⌕</span><input value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Nome, SKU ou código" /></label>
          </div>
          {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar artigos…</div> : (
            <div className="ops-pos-product-grid">
              {productPaging.pageItems.map((product) => {
                const unavailable = product.track_stock && product.stock_quantity <= 0;
                return <button type="button" className="ops-pos-product" disabled={unavailable} key={product.id} onClick={() => addToCart(product)}>
                  <span className="ops-pos-product__image">
                    {product.image_url
                      ? <img src={mediaUrl(product.image_url)} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />
                      : null}
                    <span>{product.name.slice(0, 1).toUpperCase()}</span>
                    <b>+</b>
                  </span>
                  <strong>{product.name}</strong><small>{product.sku}{product.track_stock ? ` · ${product.stock_quantity} un.` : ''}</small>
                  <span className="ops-pos-product__price">{money(product.unit_price_cents)}</span>
                  {unavailable && <i className="ops-pos-product__unavailable">Sem stock</i>}
                </button>;
              })}
              {!filteredProducts.length && <div className="ops-pos-empty">Não existem produtos com essa pesquisa. Adicione produtos no catálogo para começar.</div>}
            </div>
          )}
          <Pagination page={productPaging.page} totalPages={productPaging.totalPages} onChange={productPaging.setPage} label="Artigos" />
        </div>

        <aside className="ops-card ops-pos-cart">
          <div className="ops-card-heading"><div><h2>Venda atual</h2><p>{cartEntries.reduce((sum, product) => sum + cart[product.id], 0)} artigos</p></div><button type="button" className="ops-text-button" onClick={() => setCart({})} disabled={!cartEntries.length}>Limpar</button></div>
          <div className="ops-pos-customer">
            <label className="ops-field">
              <span>Cliente</span>
              <span className="ops-pos-customer__input">
                <span aria-hidden="true">⌕</span>
                <input
                  type="search"
                  role="combobox"
                  aria-expanded={customerSearchOpen}
                  aria-controls="ops-pos-customer-results"
                  autoComplete="off"
                  value={customerSearchOpen ? customerQuery : selectedCustomer ? (selectedCustomer.trade_name || selectedCustomer.name) : customerQuery}
                  placeholder="Nome, NIF, telefone ou email"
                  onFocus={() => setCustomerSearchOpen(true)}
                  onChange={(event) => {
                    setCustomerQuery(event.target.value);
                    setCustomerSearchOpen(true);
                  }}
                  onBlur={() => window.setTimeout(() => setCustomerSearchOpen(false), 120)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setCustomerSearchOpen(false);
                  }}
                />
                {selectedCustomerId && (
                  <button
                    type="button"
                    aria-label="Remover cliente da venda"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setSelectedCustomerId('');
                      setCustomerQuery('');
                      setCustomerSearchOpen(false);
                    }}
                  >
                    ×
                  </button>
                )}
              </span>
            </label>
            {customerSearchOpen && (
              <div className="ops-pos-customer__results" id="ops-pos-customer-results" role="listbox">
                <button
                  type="button"
                  role="option"
                  aria-selected={!selectedCustomerId}
                  className={!selectedCustomerId ? 'ops-pos-customer__result ops-pos-customer__result--active' : 'ops-pos-customer__result'}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setSelectedCustomerId('');
                    setCustomerQuery('');
                    setCustomerSearchOpen(false);
                  }}
                >
                  <span className="ops-pos-customer__avatar">CF</span>
                  <span><strong>Consumidor final</strong><small>Sem cliente associado</small></span>
                </button>
                {customerPaging.pageItems.map((customer) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedCustomerId === customer.id}
                    className={selectedCustomerId === customer.id ? 'ops-pos-customer__result ops-pos-customer__result--active' : 'ops-pos-customer__result'}
                    key={customer.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setSelectedCustomerId(customer.id);
                      setCustomerQuery(customer.trade_name || customer.name);
                      setCustomerSearchOpen(false);
                    }}
                  >
                    <span className="ops-pos-customer__avatar">{(customer.trade_name || customer.name).slice(0, 1).toUpperCase()}</span>
                    <span>
                      <strong>{customer.trade_name || customer.name}</strong>
                      <small>{[customer.nif, customer.phone, customer.email].filter(Boolean).join(' · ') || 'Cliente sem dados de contacto'}</small>
                    </span>
                    {selectedCustomerId === customer.id && <b>✓</b>}
                  </button>
                ))}
                {!filteredCustomers.length && (
                  <div className="ops-pos-customer__empty">Nenhum cliente corresponde à pesquisa.</div>
                )}
                <Pagination page={customerPaging.page} totalPages={customerPaging.totalPages} onChange={customerPaging.setPage} label="Clientes" />
              </div>
            )}
          </div>
          <div className="ops-cart-lines">
            {cartPaging.pageItems.map((product) => (
              <div className="ops-cart-line" key={product.id}>
                <span className="ops-cart-line__image">
                  {product.image_url
                    ? <img src={mediaUrl(product.image_url)} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />
                    : null}
                  <b>{product.name.slice(0, 1).toUpperCase()}</b>
                </span>
                <span className="ops-cart-line__info"><strong>{product.name}</strong><small>{money(product.unit_price_cents)} cada</small></span>
                <span className="ops-quantity"><button type="button" onClick={() => changeQuantity(product.id, -1)} aria-label={`Remover uma unidade de ${product.name}`}>-</button><strong>{cart[product.id]}</strong><button type="button" disabled={product.track_stock && cart[product.id] >= product.stock_quantity} onClick={() => changeQuantity(product.id, 1)} aria-label={`Adicionar uma unidade de ${product.name}`}>+</button></span>
              </div>
            ))}
            {!cartEntries.length && <div className="ops-cart-empty"><span>+</span><strong>Adicione artigos à venda</strong><small>Escolha um produto no catálogo.</small></div>}
          </div>
          <Pagination page={cartPaging.page} totalPages={cartPaging.totalPages} onChange={cartPaging.setPage} label="Venda" />
          <label className="ops-field"><span>Código de promoção (opcional)</span><input value={promotionCode} onChange={(event) => setPromotionCode(event.target.value)} maxLength={40} placeholder="Ex.: PROMO10" /></label>
          {promotionCode.trim() && !activePromotion && promotions.length > 0 && <small className="ops-form-help">Código de promoção não encontrado ou inativo.</small>}
          {activePromotion && totalCents < activePromotion.min_total_cents && <small className="ops-form-help">O total mínimo desta promoção é {money(activePromotion.min_total_cents)}.</small>}
          {discountCents > 0 && <small className="ops-form-help">Promoção {activePromotion?.code}: desconto de {money(discountCents)} aplicado.</small>}
          <div className="ops-cart-totals"><div><span>Subtotal</span><strong>{money(subtotalCents)}</strong></div><div><span>Impostos</span><strong>{money(taxCents)}</strong></div>{discountCents > 0 && <div><span>Desconto</span><strong>−{money(discountCents)}</strong></div>}<div className="ops-cart-total"><span>Total</span><strong>{money(netTotalCents)}</strong></div></div>
          <label className="ops-field"><span>Pagamento</span><select value={paymentMode} onChange={(event) => {
            const mode = event.target.value as PaymentMode;
            setPaymentMode(mode);
            if (mode === 'partial' && !partialAmountInput) setPartialAmountInput((netTotalCents / 100).toFixed(2));
          }}><option value="full">Pagamento total</option><option value="partial">Pagamento parcial</option><option value="credit">A crédito</option></select></label>
          {paymentMode === 'partial' && <label className="ops-field"><span>Valor recebido agora (Kz)</span><input type="number" inputMode="decimal" min="0.01" max={(netTotalCents / 100).toFixed(2)} step="0.01" value={partialAmountInput} onChange={(event) => setPartialAmountInput(event.target.value)} placeholder="0,00" /></label>}
          {paymentMode !== 'credit' ? (
            <label className="ops-field"><span>Meio de pagamento</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>{paymentMethods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></label>
          ) : <p className="ops-credit-note">{selectedCustomer ? `Venda a crédito para ${selectedCustomer.name}.` : 'Selecione um cliente para registar uma venda a crédito.'}</p>}
          {paymentMode === 'partial' && paidCents !== null && paidCents >= 0 && paidCents < netTotalCents && !selectedCustomerId && <small className="ops-form-help">Selecione um cliente para registar o saldo em aberto.</small>}
          {paymentMode === 'partial' && (paidCents === null || paidCents > netTotalCents) && <small className="ops-form-help">Indique um valor válido, até ao total da venda.</small>}
          {!cashSession && <button className="button button--secondary button--full" type="button" disabled={cashLoading} onClick={() => setCashModalOpen(true)}>Abertura do caixa</button>}
          <button className="button button--primary button--full ops-checkout" type="button" disabled={!canCheckout || cashLoading || !cashSession || busy} onClick={() => void checkout()}>{busy ? 'A registar venda…' : 'Confirmar venda'} <span aria-hidden="true">→</span></button>
          {!cashSession && !cashLoading && <small className="ops-form-help">Abra o caixa antes de confirmar a venda.</small>}
          {cartEntries.length > 0 && netTotalCents === 0 && <small className="ops-form-help">O total precisa ser maior que zero para emitir o documento fiscal.</small>}
          {!canCheckout && cartEntries.some((product) => product.track_stock && product.stock_quantity < cart[product.id]) && <small className="ops-form-help">Quantidade superior ao stock disponível. Ajuste o stock ou reduza os artigos.</small>}
          <small className="ops-pos-footnote">Os preços e impostos são recalculados pela API a partir do catálogo.</small>
        </aside>
      </section>

      {sheetDocumentId && (
        <DocumentSheet companyId={companyId} documentId={sheetDocumentId} onClose={() => setSheetDocumentId(null)} />
      )}
      {cashModalOpen && (
        <div className="ops-modal-overlay" role="dialog" aria-modal="true" aria-label="Abertura do caixa">
          <div className="ops-modal">
            <div className="ops-modal__head">
              <div><h2>Abertura do caixa</h2><p>{cashSession ? 'Já existe uma sessão de caixa aberta.' : 'Indique o fundo inicial para abrir o caixa.'}</p></div>
              <button type="button" className="ops-close" aria-label="Fechar" onClick={() => setCashModalOpen(false)}>×</button>
            </div>
            {cashSession ? (
              <div className="ops-modal__body">
                <p className="ops-credit-note">Caixa aberto em {new Date(cashSession.opened_at).toLocaleString('pt-AO')} com fundo {money(cashSession.opening_cash_cents)}.</p>
                <div className="ops-form-actions"><button type="button" className="button button--primary" onClick={() => setCashModalOpen(false)}>Fechar</button></div>
              </div>
            ) : (
              <form className="ops-form-grid ops-modal__body" onSubmit={(event) => void openCashSession(event)}>
                <label className="ops-field"><span>Fundo inicial (Kz)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required /></label>
                <div className="ops-form-actions ops-field--wide"><button type="button" className="button button--secondary" onClick={() => setCashModalOpen(false)}>Cancelar</button><button className="button button--primary" type="submit" disabled={cashBusy || parseAmountCents(openingAmount) === null}>{cashBusy ? 'A abrir…' : 'Abrir caixa'}</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
