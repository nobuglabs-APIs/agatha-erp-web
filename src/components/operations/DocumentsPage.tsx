import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { request, requestBlob } from '../../api/client';
import type { Page } from '../../api/types';
import type { Customer, Product } from './shared';
import { getErrorMessage, listPage, money, parseAmountCents } from './shared';
import { DocumentSheet } from './DocumentSheet';
import { Pagination, usePagination } from './Pagination';

interface SalesDocument {
  id: string;
  doc_type: 'invoice' | 'invoice_receipt';
  document_number: string | null;
  status: string;
  customer_name: string | null;
  customer_nif: string | null;
  issue_date: string | null;
  due_date: string | null;
  total_cents: number;
  paid_cents: number;
  balance_cents: number;
  created_at: string;
}

interface CashSession {
  id: string;
  status: 'open' | 'closed';
  opening_cash_cents: number;
  expected_cash_cents: number | null;
  opened_at: string;
}

const paymentStatusNames: Record<string, string> = {
  draft: 'Rascunho',
  issued: 'Emitida · por pagar',
  partially_paid: 'Parcialmente paga',
  paid: 'Paga',
  cancelled: 'Anulada',
};

function documentDate(value: string | null): string {
  if (!value) return '—';
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-AO');
}

export function DocumentsPage({ companyId }: { companyId: string }) {
  const [documents, setDocuments] = useState<SalesDocument[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [formDataLoading, setFormDataLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sheetDocumentId, setSheetDocumentId] = useState<string | null>(null);
  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [openingAmount, setOpeningAmount] = useState('0.00');
  const [cashBusy, setCashBusy] = useState(false);
  const [cashError, setCashError] = useState('');
  const [cashNotice, setCashNotice] = useState('');
  const [cashModalOpen, setCashModalOpen] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [invoices, invoiceReceipts] = await Promise.all([
        request<Page<SalesDocument>>('/sales/documents?doc_type=invoice&page=1&per_page=100', { companyId }),
        request<Page<SalesDocument>>('/sales/documents?doc_type=invoice_receipt&page=1&per_page=100', { companyId }),
      ]);
      setDocuments([...invoices.items, ...invoiceReceipts.items]
        .sort((left, right) => right.created_at.localeCompare(left.created_at)));
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar as faturas.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  const loadCash = useCallback(async () => {
    setCashError('');
    try {
      const active = await request<CashSession | null>('/cash-register/active', { companyId });
      setCashSession(active);
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'Não foi possível carregar o estado do caixa.'));
    }
  }, [companyId]);

  useEffect(() => { void loadCash(); }, [loadCash]);

  function requireCashOpen(): boolean {
    if (cashSession) return true;
    setError('Abra o caixa antes de emitir faturas.');
    setCashModalOpen(true);
    return false;
  }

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
      setCashModalOpen(false);
      await loadCash();
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'Não foi possível abrir o caixa.'));
    } finally {
      setCashBusy(false);
    }
  }

  async function loadFormData() {
    setFormDataLoading(true);
    setError('');
    try {
      const [customerPage, productPage] = await Promise.all([
        listPage<Customer>('/customers', companyId, 100),
        listPage<Product>('/products', companyId, 100),
      ]);
      setCustomers(customerPage.items.filter((customer) => customer.is_active));
      setProducts(productPage.items.filter((product) => product.is_active));
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível preparar a emissão da fatura.'));
      setShowForm(false);
    } finally {
      setFormDataLoading(false);
    }
  }

  function openForm() {
    setSelectedCustomerId('');
    setQuantities({});
    setDueDate('');
    setNotes('');
    setProductSearch('');
    setNotice('');
    setShowForm(true);
    void loadFormData();
  }

  const selectedProducts = useMemo(
    () => products.filter((product) => (quantities[product.id] || 0) > 0),
    [products, quantities],
  );
  const visibleProducts = useMemo(() => {
    const query = productSearch.trim().toLocaleLowerCase();
    return products.filter((product) => !query || product.name.toLocaleLowerCase().includes(query)
      || (product.sku || '').toLocaleLowerCase().includes(query));
  }, [productSearch, products]);
  const productPaging = usePagination(visibleProducts, 5);
  const documentPaging = usePagination(documents, 5);
  const invoiceTotal = selectedProducts.reduce(
    (total, product) => {
      const subtotal = BigInt(product.unit_price_cents) * BigInt(quantities[product.id]);
      const tax = (subtotal * BigInt(product.tax_rate_bp) + 5_000n) / 10_000n;
      return total + Number(subtotal + tax);
    },
    0,
  );
  const canCreate = Boolean(selectedCustomerId)
    && selectedProducts.length > 0
    && selectedProducts.every((product) => quantities[product.id] <= 1_000_000)
    && selectedProducts.every((product) => !product.track_stock || product.stock_quantity >= quantities[product.id]);

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate || !requireCashOpen()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const draft = await request<SalesDocument>('/sales/documents', {
        method: 'POST',
        companyId,
        body: {
          doc_type: 'invoice',
          customer_id: selectedCustomerId,
          due_date: dueDate || null,
          valid_until: null,
          notes: notes.trim() || null,
          discount_cents: 0,
          items: selectedProducts.map((product) => ({
            product_id: product.id,
            description: null,
            quantity: quantities[product.id],
            unit_price_cents: null,
            discount_cents: 0,
            tax_rate_bp: null,
            unit_symbol: null,
          })),
        },
      });
      setShowForm(false);
      setSelectedCustomerId('');
      setQuantities({});
      setDueDate('');
      setNotes('');
      setProductSearch('');
      let issueError = '';
      try {
        const issued = await request<SalesDocument>(`/sales/documents/${draft.id}/issue`, {
          method: 'POST',
          companyId,
        });
        setSheetDocumentId(issued.id);
        setNotice(`Fatura ${issued.document_number || ''} emitida com sucesso.`);
      } catch (reason) {
        issueError = `O rascunho foi guardado, mas não foi possível emitir a fatura: ${getErrorMessage(reason, 'verifique o stock e tente novamente na lista.')}`;
      }
      await loadDocuments();
      if (issueError) setError(issueError);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível criar o rascunho da fatura.'));
    } finally {
      setBusy(false);
    }
  }

  async function issueInvoice(document: SalesDocument) {
    if (!requireCashOpen()) return;
    const confirmed = window.confirm(
      'Ao emitir, a fatura recebe um número fiscal e os produtos controlados por stock são descontados. Confirmar emissão?',
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<SalesDocument>(`/sales/documents/${document.id}/issue`, { method: 'POST', companyId });
      setNotice('Fatura emitida com sucesso. Reveja o documento e imprima.');
      setSheetDocumentId(document.id);
      await loadDocuments();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível emitir a fatura.'));
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf(document: SalesDocument) {
    setBusy(true);
    setError('');
    try {
      const pdf = await requestBlob(`/sales/documents/${document.id}/pdf`, companyId);
      const url = URL.createObjectURL(pdf);
      const link = window.document.createElement('a');
      const name = (document.document_number || `fatura-${document.id}`)
        .replace(/[\\/:*?"<>|]/g, '-');
      link.href = url;
      link.download = `${name}.pdf`;
      window.document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível descarregar o PDF.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div><span className="eyebrow">DOCUMENTOS COMERCIAIS</span><h1>Faturas</h1><p>Emita faturas e descarregue os respetivos documentos.</p></div>
        <div className="ops-page-actions">
          <button type="button" className="button button--secondary" onClick={() => setCashModalOpen(true)}>{cashSession ? 'Caixa aberto' : 'Abertura do caixa'}</button>
          <button className="button button--primary" type="button" onClick={openForm} disabled={formDataLoading}>
            {formDataLoading ? 'A preparar…' : <><span>＋</span> Nova fatura</>}
          </button>
        </div>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {cashError && <div className="ops-alert ops-alert--error" role="alert">{cashError}</div>}
      {cashNotice && <div className="ops-alert ops-alert--success" role="status">{cashNotice}</div>}

      {showForm && (
        <section className="ops-card ops-form-card">
          <div className="ops-card-heading">
            <div><h2>Nova fatura</h2><p>Escolha o cliente e os artigos. O stock é atualizado ao emitir.</p></div>
            <button type="button" className="ops-close" aria-label="Fechar" onClick={() => setShowForm(false)}>×</button>
          </div>
          {formDataLoading ? <div className="ops-loading"><span className="loading-dot" />A carregar clientes e produtos…</div> : (
            <form className="ops-form-grid" onSubmit={(event) => void createInvoice(event)}>
              <label className="ops-field ops-field--wide"><span>Cliente</span>
                <select required value={selectedCustomerId} onChange={(event) => setSelectedCustomerId(event.target.value)}>
                  <option value="">Selecione o cliente</option>
                  {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.trade_name || customer.name}{customer.nif ? ` · ${customer.nif}` : ' · sem NIF'}</option>)}
                </select>
              </label>
              {!customers.length && <p className="ops-form-help ops-field--wide">Ainda não há clientes ativos. Registe um cliente para associar à fatura; o NIF é opcional.</p>}
              <label className="ops-field"><span>Vencimento (opcional)</span><input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
              <div className="ops-field ops-field--wide">
                <span>Artigos</span>
                <input
                  aria-label="Pesquisar artigos"
                  placeholder="Pesquisar por nome ou código"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                />
                <div className="document-product-list">
                  {productPaging.pageItems.map((product) => {
                    const quantity = quantities[product.id] || 0;
                    const unavailable = product.track_stock && product.stock_quantity === 0;
                    return (
                      <div className="document-product" key={product.id}>
                        <span><strong>{product.name}</strong><small>{money(product.unit_price_cents)}{product.track_stock ? ` · ${product.stock_quantity} em stock` : product.product_type === 'service' ? ' · Serviço' : ' · Sem controlo de stock'}</small></span>
                        <div className="document-product__stepper">
                          <button aria-label={`Diminuir ${product.name}`} disabled={quantity < 1 || busy} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity - 1 }))} type="button">−</button>
                          <output aria-label={`Quantidade de ${product.name}`}>{quantity}</output>
                          <button aria-label={`Aumentar ${product.name}`} disabled={unavailable || busy || (product.track_stock && quantity >= product.stock_quantity) || quantity >= 1_000_000} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity + 1 }))} type="button">＋</button>
                        </div>
                      </div>
                    );
                  })}
                  {!visibleProducts.length && <p className="empty-note">{products.length ? 'Não foram encontrados artigos.' : 'Não existem artigos ativos no catálogo.'}</p>}
                </div>
                <Pagination page={productPaging.page} totalPages={productPaging.totalPages} onChange={productPaging.setPage} label="Artigos" />
              </div>
              <label className="ops-field ops-field--wide"><span>Observações (opcional)</span><textarea rows={2} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
              {selectedProducts.some((product) => product.track_stock && quantities[product.id] > product.stock_quantity) && (
                <p className="ops-form-help ops-field--wide">A quantidade indicada ultrapassa o stock disponível.</p>
              )}
              <div className="document-invoice-total ops-field--wide"><span>Total com impostos</span><strong>{money(invoiceTotal)}</strong></div>
              <p className="document-stock-note ops-field--wide">Ao emitir, a fatura recebe número fiscal e os artigos controlados são descontados do stock.</p>
              <div className="ops-form-actions">
                <button type="button" className="button button--secondary" onClick={() => setShowForm(false)}>Cancelar</button>
                {!cashSession && <button type="button" className="button button--secondary" onClick={() => setCashModalOpen(true)}>Abertura do caixa</button>}
                <button type="submit" className="button button--primary" disabled={!canCreate || !cashSession || busy}>{busy ? 'A emitir…' : 'Emitir fatura'}</button>
              </div>
              {!cashSession && <p className="ops-form-help ops-field--wide">Abra o caixa antes de emitir a fatura.</p>}
            </form>
          )}
        </section>
      )}

      <section className="ops-card">
        <div className="ops-card-heading">
        <div><h2>Faturas</h2><p>{documents.length} documentos na lista</p></div>
          <button type="button" className="ops-icon-button" aria-label="Atualizar faturas" onClick={() => void loadDocuments()}>↻</button>
        </div>
        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar faturas…</div> : (
          <>
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th>Documento</th><th>Cliente</th><th>Data</th><th>Estado</th><th>Total</th><th /></tr></thead>
              <tbody>
                {documentPaging.pageItems.map((document) => (
                  <tr key={document.id}>
                    <td><strong>{document.document_number || 'Rascunho'}</strong><small>{document.doc_type === 'invoice_receipt' ? 'Fatura-recibo' : 'Fatura'}</small></td>
                    <td>{document.customer_name || '—'}{document.customer_nif && <small>NIF {document.customer_nif}</small>}</td>
                    <td>{documentDate(document.issue_date)}</td>
                    <td><span className={`ops-sale-status ops-sale-status--${document.status === 'paid' ? 'paid' : document.status === 'issued' || document.status === 'partially_paid' ? 'unpaid' : 'cancelled'}`}>{paymentStatusNames[document.status] || document.status}</span></td>
                    <td><strong>{money(document.total_cents)}</strong>{document.balance_cents > 0 && <small>Em falta {money(document.balance_cents)}</small>}</td>
                    <td><span className="document-row-actions">
                      {document.status === 'draft' && <button type="button" className="button button--primary document-action" disabled={busy || !cashSession} onClick={() => void issueInvoice(document)}>Emitir</button>}
                      <button type="button" className="button button--secondary document-action" onClick={() => setSheetDocumentId(document.id)}>Ver</button>
                      <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => void downloadPdf(document)}>PDF</button>
                    </span></td>
                  </tr>
                ))}
                {!documents.length && <tr><td className="ops-table-empty" colSpan={6}>Ainda não existem faturas. Emita a primeira para começar.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pagination page={documentPaging.page} totalPages={documentPaging.totalPages} onChange={documentPaging.setPage} label="Faturas" />
          </>
        )}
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
