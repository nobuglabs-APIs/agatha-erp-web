import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { request, requestBlob } from '../../api/client';
import type { Page } from '../../api/types';
import type { Customer, Product } from './shared';
import { getErrorMessage, listPage, money } from './shared';
import { DocumentSheet } from './DocumentSheet';

interface SalesDocument {
  id: string;
  doc_type: string;
  document_number: string | null;
  status: string;
  customer_name: string | null;
  customer_nif: string | null;
  issue_date: string | null;
  due_date: string | null;
  valid_until: string | null;
  total_cents: number;
  paid_cents: number;
  balance_cents: number;
  created_at: string;
}

type NewDocumentType = 'quote' | 'order' | 'invoice' | 'invoice_receipt' | 'delivery_note' | 'credit_note' | 'debit_note';

interface EditableDocument extends SalesDocument {
  customer_id: string | null;
  notes: string | null;
  discount_cents: number;
  items: Array<{ product_id: string | null; quantity: number; discount_cents: number }>;
}

const documentTypeNames: Record<string, string> = {
  quote: 'Orçamento',
  order: 'Encomenda',
  invoice: 'Fatura',
  invoice_receipt: 'Fatura-recibo',
  receipt: 'Recibo',
  credit_note: 'Nota de crédito',
  debit_note: 'Nota de débito',
  delivery_note: 'Guia de remessa',
};

const documentStatusNames: Record<string, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  accepted: 'Aceite',
  confirmed: 'Confirmada',
  partially_fulfilled: 'Parcialmente entregue',
  fulfilled: 'Concluída',
  converted: 'Convertido',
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
  const [validUntil, setValidUntil] = useState('');
  const [documentType, setDocumentType] = useState<NewDocumentType>('invoice');
  const [notes, setNotes] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(null);
  const [formDataLoading, setFormDataLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sheetDocumentId, setSheetDocumentId] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await request<Page<SalesDocument>>('/sales/documents?page=1&per_page=100', { companyId });
      setDocuments(result.items.sort((left, right) => right.created_at.localeCompare(left.created_at)));
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar os documentos.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  async function loadFormData(): Promise<boolean> {
    setFormDataLoading(true);
    setError('');
    try {
      const [customerPage, productPage] = await Promise.all([
        listPage<Customer>('/customers', companyId, 100),
        listPage<Product>('/products', companyId, 100),
      ]);
      setCustomers(customerPage.items.filter((customer) => customer.is_active));
      setProducts(productPage.items.filter((product) => product.is_active));
      return true;
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível preparar o documento.'));
      setShowForm(false);
      return false;
    } finally {
      setFormDataLoading(false);
    }
  }

  function openForm() {
    setEditingDocumentId(null);
    setSelectedCustomerId('');
    setQuantities({});
    setDueDate('');
    setValidUntil('');
    setDocumentType('invoice');
    setNotes('');
    setProductSearch('');
    setNotice('');
    setShowForm(true);
    void loadFormData();
  }

  async function editDraft(document: SalesDocument) {
    setEditingDocumentId(document.id);
    setSelectedCustomerId('');
    setQuantities({});
    setDueDate('');
    setValidUntil('');
    setNotes('');
    setDocumentType(document.doc_type as NewDocumentType);
    setProductSearch('');
    setNotice('');
    setShowForm(true);
    if (!await loadFormData()) {
      setEditingDocumentId(null);
      return;
    }
    try {
      const detail = await request<EditableDocument>(`/sales/documents/${document.id}`, { companyId });
      const hasUnsupportedLines = detail.items.some((item) => item.discount_cents > 0
        || item.product_id === null
        || !products.some((product) => product.id === item.product_id));
      if (detail.discount_cents > 0 || hasUnsupportedLines) {
        setError('Este rascunho contém linhas manuais, produtos inativos ou descontos que esta edição não pode preservar. O documento original foi mantido sem alterações.');
        setShowForm(false);
        setEditingDocumentId(null);
        return;
      }
      setSelectedCustomerId(detail.customer_id || '');
      setDueDate(detail.due_date || '');
      setValidUntil(detail.valid_until || '');
      setNotes(detail.notes || '');
      const draftQuantities: Record<string, number> = {};
      for (const item of detail.items) {
        if (item.product_id) draftQuantities[item.product_id] = item.quantity;
      }
      setQuantities(draftQuantities);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível abrir o rascunho para edição.'));
      setShowForm(false);
      setEditingDocumentId(null);
    }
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
    && (!['invoice', 'invoice_receipt'].includes(documentType)
      || selectedProducts.every((product) => !product.track_stock || product.stock_quantity >= quantities[product.id]));

  async function createDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (editingDocumentId) {
        await request<EditableDocument>(`/sales/documents/${editingDocumentId}`, {
          method: 'PUT',
          companyId,
          body: {
            customer_id: selectedCustomerId,
            due_date: documentType === 'invoice' || documentType === 'invoice_receipt' ? dueDate || null : null,
            valid_until: documentType === 'quote' ? validUntil || null : null,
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
        setEditingDocumentId(null);
        setNotice(`${documentTypeNames[documentType]} atualizado. Emita-o na lista quando estiver pronto.`);
        await loadDocuments();
        return;
      }
      const draft = await request<SalesDocument>('/sales/documents', {
        method: 'POST',
        companyId,
        body: {
          doc_type: documentType,
          customer_id: selectedCustomerId,
          due_date: documentType === 'invoice' || documentType === 'invoice_receipt' ? dueDate || null : null,
          valid_until: documentType === 'quote' ? validUntil || null : null,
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
      setValidUntil('');
      setNotes('');
      setProductSearch('');
      let issueError = '';
      if (documentType === 'invoice' || documentType === 'invoice_receipt') {
        try {
          const issued = await request<SalesDocument>(`/sales/documents/${draft.id}/issue`, {
            method: 'POST',
            companyId,
          });
          setSheetDocumentId(issued.id);
          setNotice(`${documentTypeNames[issued.doc_type]} ${issued.document_number || ''} emitida com sucesso.`);
        } catch (reason) {
          issueError = `O rascunho foi guardado, mas não foi possível emitir: ${getErrorMessage(reason, 'verifique o stock e tente novamente na lista.')}`;
        }
      } else {
        setNotice(`${documentTypeNames[documentType]} criado como rascunho. Emita-o na lista para avançar o fluxo.`);
      }
      await loadDocuments();
      if (issueError) setError(issueError);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível criar o rascunho do documento.'));
    } finally {
      setBusy(false);
    }
  }

  async function issueDocument(document: SalesDocument) {
    const confirmed = window.confirm(
      `Ao emitir ${documentTypeNames[document.doc_type] || 'o documento'}, a API avança o estado do fluxo e pode atualizar o stock. Confirmar?`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<SalesDocument>(`/sales/documents/${document.id}/issue`, { method: 'POST', companyId });
      setNotice(`${documentTypeNames[document.doc_type] || 'Documento'} emitido com sucesso.`);
      setSheetDocumentId(document.id);
      await loadDocuments();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível emitir o documento.'));
    } finally {
      setBusy(false);
    }
  }

  async function runDocumentAction(path: string, body: unknown, successMessage: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<SalesDocument>(path, { method: 'POST', companyId, body });
      setNotice(successMessage);
      await loadDocuments();
    } catch (reason) {
      setError(getErrorMessage(reason, 'A API não conseguiu concluir a operação.'));
    } finally {
      setBusy(false);
    }
  }

  function convertDocument(document: SalesDocument, targetType: 'order' | 'invoice') {
    const targetName = documentTypeNames[targetType].toLocaleLowerCase();
    if (!window.confirm(`Criar ${targetName} a partir de ${documentTypeNames[document.doc_type]?.toLocaleLowerCase() || 'este documento'}? O novo documento ficará como rascunho.`)) return;
    void runDocumentAction(
      `/sales/documents/${document.id}/convert`,
      { target_doc_type: targetType },
      `${documentTypeNames[targetType]} criado como rascunho.`,
    );
  }

  function createDeliveryNote(document: SalesDocument) {
    if (!window.confirm(`Criar guia de remessa a partir de ${documentTypeNames[document.doc_type]?.toLocaleLowerCase() || 'este documento'}?`)) return;
    void runDocumentAction(
      `/sales/documents/${document.id}/delivery-note`,
      undefined,
      'Guia de remessa criada como rascunho.',
    );
  }

  function createCreditNote(document: SalesDocument) {
    const reason = window.prompt('Indique o motivo da nota de crédito (mínimo 3 caracteres):')?.trim();
    if (!reason || reason.length < 3) return;
    const returnStock = window.confirm('Repor ao stock os artigos devolvidos? Escolha Cancelar para não repor stock.');
    if (!window.confirm(`A nota de crédito será integral (${money(document.total_cents)}). Confirmar criação?`)) return;
    void runDocumentAction(
      `/sales/documents/${document.id}/credit-note`,
      { reason, return_stock: returnStock },
      'Nota de crédito integral criada como rascunho.',
    );
  }

  function createDebitNote(document: SalesDocument) {
    const reason = window.prompt('Indique o motivo da nota de débito (mínimo 3 caracteres):')?.trim();
    if (!reason || reason.length < 3) return;
    if (!window.confirm(`Sem linhas de correção, a API copia a fatura integral (${money(document.total_cents)}). Confirmar a criação da nota integral?`)) return;
    void runDocumentAction(
      `/sales/documents/${document.id}/debit-note`,
      { reason, items: [] },
      'Nota de débito integral criada como rascunho.',
    );
  }

  function cancelDocument(document: SalesDocument) {
    const reason = window.prompt('Indique o motivo da anulação (3 a 500 caracteres):')?.trim();
    if (!reason || reason.length < 3 || reason.length > 500) return;
    if (!window.confirm(`Anular ${documentTypeNames[document.doc_type]?.toLocaleLowerCase() || 'documento'}? A API pode repor o stock e esta ação não pode ser desfeita.`)) return;
    void runDocumentAction(
      `/sales/documents/${document.id}/cancel`,
      { reason },
      'Documento anulado.',
    );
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
        <div><span className="eyebrow">DOCUMENTOS COMERCIAIS</span><h1>Documentos</h1><p>Gira orçamentos, encomendas, faturas, guias de remessa e notas fiscais.</p></div>
        <button className="button button--primary" type="button" onClick={openForm} disabled={formDataLoading}>
          {formDataLoading ? 'A preparar…' : <><span>＋</span> Novo documento</>}
        </button>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}

      {showForm && (
        <section className="ops-card ops-form-card">
          <div className="ops-card-heading">
            <div><h2>{editingDocumentId ? `Editar ${documentTypeNames[documentType]?.toLocaleLowerCase() || 'rascunho'}` : 'Novo documento'}</h2><p>Orçamentos e encomendas ficam em rascunho; as faturas são emitidas após a criação.</p></div>
            <button type="button" className="ops-close" aria-label="Fechar" onClick={() => setShowForm(false)}>×</button>
          </div>
          {formDataLoading ? <div className="ops-loading"><span className="loading-dot" />A carregar clientes e produtos…</div> : (
            <form className="ops-form-grid" onSubmit={(event) => void createDocument(event)}>
              <label className="ops-field"><span>Tipo de documento</span>
                <select value={documentType} disabled={Boolean(editingDocumentId)} onChange={(event) => setDocumentType(event.target.value as NewDocumentType)}>
                  <option value="invoice">Fatura</option>
                  <option value="invoice_receipt">Fatura-recibo</option>
                  <option value="quote">Orçamento</option>
                  <option value="order">Encomenda</option>
                  {['delivery_note', 'credit_note', 'debit_note'].includes(documentType)
                    && <option value={documentType}>{documentTypeNames[documentType]}</option>}
                </select>
              </label>
              <label className="ops-field ops-field--wide"><span>Cliente</span>
                <select required value={selectedCustomerId} onChange={(event) => setSelectedCustomerId(event.target.value)}>
                  <option value="">Selecione o cliente</option>
                  {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.trade_name || customer.name}{customer.nif ? ` · ${customer.nif}` : ' · sem NIF'}</option>)}
                </select>
              </label>
              {!customers.length && <p className="ops-form-help ops-field--wide">Ainda não há clientes ativos. Registe um cliente para associar ao documento; o NIF é opcional.</p>}
              {(documentType === 'invoice' || documentType === 'invoice_receipt') && (
                <label className="ops-field"><span>Vencimento (opcional)</span><input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
              )}
              {documentType === 'quote' && (
                <label className="ops-field"><span>Orçamento válido até (opcional)</span><input type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></label>
              )}
              <div className="ops-field ops-field--wide">
                <span>Artigos</span>
                <input
                  aria-label="Pesquisar artigos"
                  placeholder="Pesquisar por nome ou código"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                />
                <div className="document-product-list">
                  {visibleProducts.map((product) => {
                    const quantity = quantities[product.id] || 0;
                    const checksStock = documentType === 'invoice' || documentType === 'invoice_receipt';
                    const unavailable = checksStock && product.track_stock && product.stock_quantity === 0;
                    return (
                      <div className="document-product" key={product.id}>
                        <span><strong>{product.name}</strong><small>{money(product.unit_price_cents)}{product.track_stock ? ` · ${product.stock_quantity} em stock` : product.product_type === 'service' ? ' · Serviço' : ' · Sem controlo de stock'}</small></span>
                        <div className="document-product__stepper">
                          <button aria-label={`Diminuir ${product.name}`} disabled={quantity < 1 || busy} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity - 1 }))} type="button">−</button>
                          <output aria-label={`Quantidade de ${product.name}`}>{quantity}</output>
                          <button aria-label={`Aumentar ${product.name}`} disabled={unavailable || busy || (checksStock && product.track_stock && quantity >= product.stock_quantity) || quantity >= 1_000_000} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity + 1 }))} type="button">＋</button>
                        </div>
                      </div>
                    );
                  })}
                  {!visibleProducts.length && <p className="empty-note">{products.length ? 'Não foram encontrados artigos.' : 'Não existem artigos ativos no catálogo.'}</p>}
                </div>
              </div>
              <label className="ops-field ops-field--wide"><span>Observações (opcional)</span><textarea rows={2} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
              {(documentType === 'invoice' || documentType === 'invoice_receipt') && selectedProducts.some((product) => product.track_stock && quantities[product.id] > product.stock_quantity) && (
                <p className="ops-form-help ops-field--wide">A quantidade indicada ultrapassa o stock disponível.</p>
              )}
              <div className="document-invoice-total ops-field--wide"><span>Total com impostos</span><strong>{money(invoiceTotal)}</strong></div>
              <p className="document-stock-note ops-field--wide">
                {documentType === 'quote'
                  ? 'Emita o orçamento para o enviar; depois poderá convertê-lo numa encomenda ou fatura.'
                  : documentType === 'order'
                    ? 'Emita a encomenda para a confirmar; poderá depois criar uma guia de remessa ou fatura.'
                    : 'Ao emitir, a fatura recebe número fiscal e os artigos controlados são descontados do stock.'}
              </p>
              <div className="ops-form-actions">
                <button type="button" className="button button--secondary" onClick={() => setShowForm(false)}>Cancelar</button>
                <button type="submit" className="button button--primary" disabled={!canCreate || busy}>
                  {busy ? 'A guardar…' : editingDocumentId
                    ? 'Guardar alterações'
                    : documentType === 'quote' || documentType === 'order'
                      ? `Criar ${documentTypeNames[documentType].toLocaleLowerCase()}`
                      : 'Criar e emitir fatura'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="ops-card">
        <div className="ops-card-heading">
          <div><h2>Documentos da empresa</h2><p>{documents.length} documentos na lista</p></div>
          <button type="button" className="ops-icon-button" aria-label="Atualizar documentos" onClick={() => void loadDocuments()}>↻</button>
        </div>
        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar documentos…</div> : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th>Documento</th><th>Cliente</th><th>Data</th><th>Estado</th><th>Total</th><th /></tr></thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id}>
                    <td><strong>{document.document_number || 'Rascunho'}</strong><small>{documentTypeNames[document.doc_type] || document.doc_type}</small></td>
                    <td>{document.customer_name || '—'}{document.customer_nif && <small>NIF {document.customer_nif}</small>}</td>
                    <td>{documentDate(document.issue_date)}</td>
                    <td><span className={`ops-sale-status ops-sale-status--${document.status === 'paid' ? 'paid' : ['issued', 'partially_paid', 'sent', 'accepted', 'confirmed', 'partially_fulfilled'].includes(document.status) ? 'unpaid' : 'cancelled'}`}>{documentStatusNames[document.status] || document.status}</span></td>
                    <td><strong>{money(document.total_cents)}</strong>{document.balance_cents > 0 && <small>Em falta {money(document.balance_cents)}</small>}</td>
                    <td>
                      <span className="document-row-actions">
                        {document.status === 'draft' && <button type="button" className="button button--primary document-action" disabled={busy} onClick={() => void issueDocument(document)}>Emitir</button>}
                        {document.status === 'draft' && <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => void editDraft(document)}>Editar rascunho</button>}
                        {document.doc_type === 'quote' && ['sent', 'accepted'].includes(document.status) && <>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => convertDocument(document, 'order')}>Converter em encomenda</button>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => convertDocument(document, 'invoice')}>Converter em fatura</button>
                        </>}
                        {document.doc_type === 'order' && ['confirmed', 'partially_fulfilled'].includes(document.status) && <>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => createDeliveryNote(document)}>Criar guia de remessa</button>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => convertDocument(document, 'invoice')}>Converter em fatura</button>
                        </>}
                        {document.doc_type === 'delivery_note' && document.status === 'issued' && <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => convertDocument(document, 'invoice')}>Faturar guia</button>}
                        {['invoice', 'invoice_receipt'].includes(document.doc_type) && ['issued', 'partially_paid', 'paid'].includes(document.status) && <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => createDeliveryNote(document)}>Criar guia de remessa</button>}
                        {document.doc_type === 'invoice' && ['issued', 'partially_paid', 'paid'].includes(document.status) && <>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => createCreditNote(document)}>Nota de crédito integral</button>
                          <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => createDebitNote(document)}>Nota de débito integral</button>
                        </>}
                        {document.status !== 'cancelled' && !['converted', 'fulfilled'].includes(document.status) && document.doc_type !== 'receipt' && <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => cancelDocument(document)}>Anular</button>}
                        <button type="button" className="button button--secondary document-action" onClick={() => setSheetDocumentId(document.id)}>Ver</button>
                        {document.document_number && <button type="button" className="button button--secondary document-action" disabled={busy} onClick={() => void downloadPdf(document)}>PDF</button>}
                      </span>
                    </td>
                  </tr>
                ))}
                {!documents.length && <tr><td className="ops-table-empty" colSpan={6}>Ainda não existem documentos. Crie o primeiro para começar.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {sheetDocumentId && (
        <DocumentSheet companyId={companyId} documentId={sheetDocumentId} onClose={() => setSheetDocumentId(null)} />
      )}
    </div>
  );
}
