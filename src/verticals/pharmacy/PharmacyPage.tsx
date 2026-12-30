import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { request } from '../../api/client';
import type { Page } from '../../api/types';
import type { Product } from '../../components/operations/shared';
import { dateTime, getErrorMessage, listPage, money } from '../../components/operations/shared';
import { Pagination, usePagination } from '../../components/operations/Pagination';
import { VerticalWorkspacePanel } from '../VerticalWorkspacePanel';

interface PharmacyProduct {
  product_id: string;
  sku: string;
  name: string;
  unit_price_cents: number;
  stock_quantity: number;
  active_ingredient: string | null;
  dosage_form: string | null;
  strength: string | null;
  prescription_required: boolean;
  controlled_schedule: string;
  is_active: boolean;
}

interface PharmacyBatch {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  batch_number: string;
  expiry_date: string;
  quantity_remaining: number;
  cost_price_cents: number;
  supplier_name: string | null;
}

interface Prescription {
  id: string;
  number: number;
  patient_name: string;
  doctor_name: string;
  issued_on: string;
  valid_until: string | null;
  status: string;
}

interface PharmacyStock {
  product_id: string;
  sku: string;
  name: string;
  stock_quantity: number;
  batch_stock_quantity: number;
  stock_difference: number;
  prescription_required: boolean;
  controlled_schedule: string;
  batch_count: number;
  nearest_expiry: string | null;
}

interface Dispense {
  id: string;
  number: number;
  sale_id: string;
  patient_name: string;
  status: string;
  total_cents: number;
  created_at: string;
}

interface ControlledDispense {
  dispense_id: string;
  dispense_number: number;
  dispensed_at: string;
  patient_name: string;
  doctor_name: string | null;
  product_name: string;
  quantity: number;
  batch_numbers: string | null;
}

interface DispenseCartItem {
  productId: string;
  quantity: number;
}

const paymentMethods = [
  ['cash', 'Dinheiro'],
  ['multicaixa_express', 'Multicaixa Express'],
  ['card', 'Cartão'],
  ['bank_transfer', 'Transferência'],
  ['other', 'Outro'],
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

interface CashSession { id: string; status: 'open' | 'closed'; opening_cash_cents: number; expected_cash_cents: number | null; opened_at: string; closed_at: string | null; notes: string | null; counted_cash_cents: number | null; difference_cents: number | null; }

export function PharmacyPage({ companyId, activeTab }: { companyId: string; activeTab: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [configured, setConfigured] = useState<PharmacyProduct[]>([]);
  const [batches, setBatches] = useState<PharmacyBatch[]>([]);
  const [expiring, setExpiring] = useState<PharmacyBatch[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [stock, setStock] = useState<PharmacyStock[]>([]);
  const [dispenses, setDispenses] = useState<Dispense[]>([]);
  const [controlled, setControlled] = useState<ControlledDispense[]>([]);
  const [productToConfigure, setProductToConfigure] = useState('');
  const [dispenseCart, setDispenseCart] = useState<DispenseCartItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [openingAmount, setOpeningAmount] = useState('0.00');
  const [cashBusy, setCashBusy] = useState(false);
  const [cashError, setCashError] = useState('');
  const [cashNotice, setCashNotice] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [productPage, configuredRows, batchRows, expiringRows, prescriptionPage, stockRows, dispensePage, controlledPage] = await Promise.all([
        listPage<Product>('/products', companyId, 100),
        request<PharmacyProduct[]>('/pharmacy/products', { companyId }),
        request<PharmacyBatch[]>('/pharmacy/batches', { companyId }),
        request<PharmacyBatch[]>('/pharmacy/expiring?days=90', { companyId }),
        request<Page<Prescription>>('/pharmacy/prescriptions?page=1&per_page=100', { companyId }),
        request<PharmacyStock[]>('/pharmacy/stock', { companyId }),
        request<Page<Dispense>>('/pharmacy/dispenses?page=1&per_page=100', { companyId }),
        request<Page<ControlledDispense>>('/pharmacy/controlled?page=1&per_page=100', { companyId }),
      ]);
      setProducts(productPage.items.filter((item) => item.product_type === 'goods' && item.track_stock && item.is_active));
      setConfigured(configuredRows);
      setBatches(batchRows);
      setExpiring(expiringRows);
      setPrescriptions(prescriptionPage.items);
      setStock(stockRows);
      setDispenses(dispensePage.items);
      setControlled(controlledPage.items);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar a operação da farmácia.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const loadCash = useCallback(async () => {
    setCashError('');
    try {
      const active = await request<CashSession | null>('/cash-register/active', { companyId });
      setCashSession(active);
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'N?o foi poss?vel carregar o estado do caixa.'));
    }
  }, [companyId]);
  useEffect(() => { void loadCash(); }, [loadCash]);

  async function openCashSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cents = Math.round(Number(openingAmount.replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents < 0) return;
    setCashBusy(true);
    setCashError('');
    setCashNotice('');
    try {
      await request<CashSession>('/cash-register/sessions', { method: 'POST', companyId, body: { opening_cash_cents: cents } });
      setCashNotice('Caixa aberto com sucesso.');
      setCashModalOpen(false);
      await loadCash();
    } catch (reason) {
      setCashError(getErrorMessage(reason, 'N?o foi poss?vel abrir o caixa.'));
    } finally {
      setCashBusy(false);
    }
  }

  async function configureProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const productId = String(data.get('product_id') || '');
    setBusy(true);
    setError('');
    try {
      await request(`/pharmacy/products/${productId}`, {
        method: 'PUT',
        companyId,
        body: {
          active_ingredient: String(data.get('active_ingredient') || '').trim() || null,
          dosage_form: String(data.get('dosage_form') || '').trim() || null,
          strength: String(data.get('strength') || '').trim() || null,
          prescription_required: data.get('prescription_required') === 'on',
          controlled_schedule: String(data.get('controlled_schedule') || 'none'),
          default_shelf_life_days: Number(data.get('shelf_life') || 0) || null,
          notes: null,
          opening_batch_number: String(data.get('opening_batch_number') || '').trim() || null,
          opening_expiry_date: String(data.get('opening_expiry_date') || '') || null,
          opening_cost_price_cents: Math.round(Number(data.get('opening_cost') || 0) * 100),
        },
      });
      form.reset();
      setProductToConfigure('');
      setNotice('Produto configurado para a farmácia.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível configurar o produto.'));
    } finally {
      setBusy(false);
    }
  }

  async function receiveBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await request('/pharmacy/batches', {
        method: 'POST',
        companyId,
        body: {
          product_id: String(data.get('product_id') || ''),
          batch_number: String(data.get('batch_number') || '').trim(),
          expiry_date: String(data.get('expiry_date') || ''),
          quantity: Number(data.get('quantity')),
          cost_price_cents: Math.round(Number(data.get('cost') || 0) * 100),
          supplier_name: String(data.get('supplier') || '').trim() || null,
          notes: null,
        },
      });
      form.reset();
      setNotice('Lote recebido e stock atualizado.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível receber o lote.'));
    } finally {
      setBusy(false);
    }
  }

  async function createPrescription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const productId = String(data.get('product_id') || '');
    setBusy(true);
    setError('');
    try {
      await request('/pharmacy/prescriptions', {
        method: 'POST',
        companyId,
        body: {
          customer_id: null,
          patient_name: String(data.get('patient_name') || '').trim(),
          patient_document: String(data.get('patient_document') || '').trim() || null,
          doctor_name: String(data.get('doctor_name') || '').trim(),
          doctor_license: String(data.get('doctor_license') || '').trim() || null,
          issued_on: String(data.get('issued_on') || ''),
          valid_until: String(data.get('valid_until') || '') || null,
          notes: null,
          items: [{ product_id: productId, quantity: Number(data.get('quantity')), dosage: String(data.get('dosage') || '').trim() || null }],
        },
      });
      form.reset();
      setNotice('Prescrição registada.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível registar a prescrição.'));
    } finally {
      setBusy(false);
    }
  }

  async function dispense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!cashSession) {
      setError('Abra o caixa antes de concluir a dispensa.');
      setCashModalOpen(true);
      return;
    }
    if (!dispenseCart.length) {
      setError('Adicione pelo menos um medicamento à dispensa.');
      return;
    }
    const idempotencyKey = crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      const result = await request<{ number: number }>('/pharmacy/dispenses', {
        method: 'POST',
        companyId,
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          prescription_id: String(data.get('prescription_id') || '') || null,
          customer_id: null,
          patient_name: String(data.get('patient_name') || '').trim() || null,
          payment_method: String(data.get('payment_method') || 'cash'),
          items: dispenseCart.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
        },
      });
      form.reset();
      setDispenseCart([]);
      setNotice(`Dispensa #${result.number} concluída; os lotes foram consumidos por validade (FEFO).`);
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível concluir a dispensa.'));
    } finally {
      setBusy(false);
    }
  }

  function addDispenseItem(form: HTMLFormElement) {
    const data = new FormData(form);
    const productId = String(data.get('product_id') || '');
    const quantity = Number(data.get('quantity'));
    if (!productId || !Number.isSafeInteger(quantity) || quantity < 1) {
      setError('Escolha um medicamento e indique uma quantidade válida.');
      return;
    }
    setError('');
    setDispenseCart((current) => {
      const existing = current.find((item) => item.productId === productId);
      return existing
        ? current.map((item) => item.productId === productId ? { ...item, quantity: item.quantity + quantity } : item)
        : [...current, { productId, quantity }];
    });
    (form.elements.namedItem('product_id') as HTMLSelectElement).value = '';
    (form.elements.namedItem('quantity') as HTMLInputElement).value = '1';
  }

  async function cancelDispense(dispense: Dispense) {
    if (!window.confirm(`Anular a dispensa #${dispense.number}? Os lotes consumidos serão repostos e a venda associada será anulada.`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(`/sales/${dispense.sale_id}/cancel`, {
        method: 'POST',
        companyId,
      });
      setNotice(`Dispensa #${dispense.number} anulada; os lotes e o stock global foram repostos.`);
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível anular a dispensa.'));
    } finally {
      setBusy(false);
    }
  }

  async function reconcileStock(item: PharmacyStock) {
    const note = window.prompt(
      `A soma dos lotes é ${item.batch_stock_quantity} e o stock global é ${item.stock_quantity}. Indique o motivo da reconciliação:`,
    )?.trim();
    if (!note) return;
    if (!window.confirm(`Confirmar? O stock global de ${item.name} será ajustado para ${item.batch_stock_quantity}. As quantidades dos lotes não serão alteradas.`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request('/pharmacy/stock/reconcile', {
        method: 'POST',
        companyId,
        body: { product_id: item.product_id, note },
      });
      setNotice(`Stock global de ${item.name} reconciliado com a soma dos lotes.`);
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível reconciliar o stock.'));
    } finally {
      setBusy(false);
    }
  }

  const unconfigured = products.filter((product) => !configured.some((item) => item.product_id === product.id));
  const selectedProduct = unconfigured.find((product) => product.id === productToConfigure);
  const stockMismatchCount = stock.filter((item) => item.stock_difference !== 0).length;
  const stockPaging = usePagination(stock, 5);
  const dispenseCartPaging = usePagination(dispenseCart, 5);
  const batchPaging = usePagination(batches, 5);
  const prescriptionPaging = usePagination(prescriptions, 5);
  const dispensePaging = usePagination(dispenses, 5);
  const controlledPaging = usePagination(controlled, 5);

  return (
    <div className="ops-page">
            <div className="ops-page-heading">
        <div><span className="eyebrow">FARM?CIA</span><h1>Farm?cia</h1><p>Stock por lote, validade, receitas e dispensa com auditoria FEFO.</p></div>
        <div className="ops-page-actions">
          <button type="button" className="button button--secondary" onClick={() => setCashModalOpen(true)}>{cashSession ? 'Caixa aberto' : 'Abertura do caixa'}</button>
          <button type="button" className="ops-icon-button" aria-label="Atualizar farm?cia" onClick={() => void loadData()}>?</button>
        </div>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {cashError && <div className="ops-alert ops-alert--error" role="alert">{cashError}</div>}
      {cashNotice && <div className="ops-alert ops-alert--success" role="status">{cashNotice}</div>}
{loading ? <div className="ops-loading"><span className="loading-dot" />A carregar farmácia…</div> : (
        <>
          <section className="ops-metrics ops-metric-grid--three">
            <article className="ops-metric"><span className="ops-metric__label">Produtos configurados</span><strong>{configured.length}</strong></article>
            <article className="ops-metric"><span className="ops-metric__label">Lotes ativos</span><strong>{batches.length}</strong></article>
            <article className="ops-metric"><span className="ops-metric__label">A expirar em 90 dias</span><strong>{expiring.length}</strong></article>
          </section>

          <VerticalWorkspacePanel id="stock" activeId={activeTab}>
          <section className="ops-card">
            <div className="ops-card-heading"><div><h2>Medicamentos e disponibilidade</h2><p>O saldo dos lotes deve corresponder ao stock global do produto.</p></div></div>
            {!!stockMismatchCount && <div className="ops-alert ops-alert--error" role="alert">{stockMismatchCount} medicamento(s) têm diferença. A reconciliação ajusta o saldo global para corresponder aos lotes; as quantidades dos lotes ficam intactas.</div>}
            <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Medicamento</th><th>Stock global</th><th>Nos lotes</th><th>Diferença</th><th>Lotes</th><th>Validade próxima</th><th>Regime</th><th>Ação</th></tr></thead><tbody>
              {stockPaging.pageItems.map((item) => <tr key={item.product_id}><td>{item.name}<small>{item.sku}</small></td><td>{item.stock_quantity}</td><td>{item.batch_stock_quantity}</td><td>{item.stock_difference}</td><td>{item.batch_count}</td><td>{item.nearest_expiry || '—'}</td><td>{item.controlled_schedule === 'none' ? item.prescription_required ? 'Com prescrição' : 'Venda livre' : item.controlled_schedule}</td><td>{item.stock_difference !== 0 && <button type="button" className="button button--quiet" disabled={busy} onClick={() => void reconcileStock(item)}>Reconciliar</button>}</td></tr>)}
              {!stock.length && <tr><td className="ops-table-empty" colSpan={8}>Configure medicamentos e receba lotes para iniciar o stock da farmácia.</td></tr>}
            </tbody></table></div>
            <Pagination page={stockPaging.page} totalPages={stockPaging.totalPages} onChange={stockPaging.setPage} label="Medicamentos" />
          </section>
          </VerticalWorkspacePanel>

          <section className="ops-industry-grid" hidden={!['stock', 'batches'].includes(activeTab)}>
            <VerticalWorkspacePanel id="stock" activeId={activeTab}>
            <form className="ops-card ops-form-grid" onSubmit={(event) => void configureProduct(event)}>
              <div className="ops-card-heading ops-field--wide"><div><h2>Configurar medicamento</h2><p>Escolha um produto de stock e adicione os dados farmacêuticos.</p></div></div>
              <label className="ops-field ops-field--wide"><span>Produto do catálogo</span><select name="product_id" required value={productToConfigure} onChange={(event) => setProductToConfigure(event.target.value)}><option value="" disabled>Escolher produto</option>{unconfigured.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku} · stock {product.stock_quantity}</option>)}</select></label>
              {Boolean(selectedProduct?.stock_quantity) && <>
                <div className="ops-alert ops-field--wide" role="status">Este produto já tem {selectedProduct?.stock_quantity} unidade(s) no stock global. Identifica o lote de abertura para ligar esse saldo à validade e ao controlo FEFO da farmácia.</div>
                <label className="ops-field"><span>Lote de abertura</span><input name="opening_batch_number" required maxLength={80} /></label>
                <label className="ops-field"><span>Validade do lote de abertura</span><input name="opening_expiry_date" type="date" min={today()} required /></label>
                <label className="ops-field"><span>Custo unitário (Kz)</span><input name="opening_cost" type="number" min="0" step="0.01" defaultValue="0" /></label>
              </>}
              <label className="ops-field"><span>Princípio ativo</span><input name="active_ingredient" maxLength={200} /></label>
              <label className="ops-field"><span>Forma farmacêutica</span><input name="dosage_form" maxLength={80} placeholder="Comprimido, xarope…" /></label>
              <label className="ops-field"><span>Dosagem</span><input name="strength" maxLength={80} placeholder="500 mg" /></label>
              <label className="ops-field"><span>Validade padrão (dias)</span><input name="shelf_life" type="number" min="1" max="3650" /></label>
              <label className="ops-field"><span>Controlo</span><select name="controlled_schedule"><option value="none">Não controlado</option><option value="schedule_i">Escalão I</option><option value="schedule_ii">Escalão II</option><option value="schedule_iii">Escalão III</option><option value="schedule_iv">Escalão IV</option></select></label>
              <label className="ops-industry-primary"><input name="prescription_required" type="checkbox" /><span>Exige prescrição</span></label>
              <div className="ops-form-actions"><button className="button button--primary" type="submit" disabled={busy || !unconfigured.length}>Configurar produto</button></div>
            </form>
            </VerticalWorkspacePanel>
            <VerticalWorkspacePanel id="batches" activeId={activeTab}>
            <form className="ops-card ops-form-grid" onSubmit={(event) => void receiveBatch(event)}>
              <div className="ops-card-heading ops-field--wide"><div><h2>Receber lote</h2><p>A receção atualiza stock e regista a validade.</p></div></div>
              <label className="ops-field ops-field--wide"><span>Produto configurado</span><select name="product_id" required defaultValue=""><option value="" disabled>Escolher produto</option>{configured.map((product) => <option key={product.product_id} value={product.product_id}>{product.name} · {product.sku}</option>)}</select></label>
              <label className="ops-field"><span>Número do lote</span><input name="batch_number" required maxLength={80} /></label>
              <label className="ops-field"><span>Validade</span><input name="expiry_date" type="date" min={today()} required /></label>
              <label className="ops-field"><span>Quantidade</span><input name="quantity" type="number" min="1" required /></label>
              <label className="ops-field"><span>Custo unitário (Kz)</span><input name="cost" type="number" min="0" step="0.01" defaultValue="0" /></label>
              <label className="ops-field"><span>Fornecedor</span><input name="supplier" maxLength={160} /></label>
              <div className="ops-form-actions"><button className="button button--primary" type="submit" disabled={busy || !configured.length}>Receber lote</button></div>
            </form>
            </VerticalWorkspacePanel>
          </section>

          <section className="ops-industry-grid" hidden={!['prescriptions', 'dispensing'].includes(activeTab)}>
            <VerticalWorkspacePanel id="prescriptions" activeId={activeTab}>
            <form className="ops-card ops-form-grid" onSubmit={(event) => void createPrescription(event)}>
              <div className="ops-card-heading ops-field--wide"><div><h2>Nova prescrição</h2><p>Registe o paciente, médico e pelo menos um medicamento.</p></div></div>
              <label className="ops-field"><span>Paciente</span><input name="patient_name" required maxLength={160} /></label>
              <label className="ops-field"><span>Documento do paciente</span><input name="patient_document" maxLength={80} /></label>
              <label className="ops-field"><span>Médico</span><input name="doctor_name" required maxLength={160} /></label>
              <label className="ops-field"><span>Cédula do médico</span><input name="doctor_license" maxLength={80} /></label>
              <label className="ops-field"><span>Emitida em</span><input name="issued_on" type="date" defaultValue={today()} required /></label>
              <label className="ops-field"><span>Válida até</span><input name="valid_until" type="date" /></label>
              <label className="ops-field"><span>Medicamento</span><select name="product_id" required defaultValue=""><option value="" disabled>Escolher</option>{configured.filter((product) => product.prescription_required || product.controlled_schedule !== 'none').map((product) => <option key={product.product_id} value={product.product_id}>{product.name}</option>)}</select></label>
              <label className="ops-field"><span>Quantidade</span><input name="quantity" type="number" min="1" defaultValue="1" required /></label>
              <label className="ops-field ops-field--wide"><span>Posologia</span><input name="dosage" maxLength={500} placeholder="Ex.: 1 comprimido de 8 em 8 horas" /></label>
              <div className="ops-form-actions"><button className="button button--primary" type="submit" disabled={busy}>Registar prescrição</button></div>
            </form>
            </VerticalWorkspacePanel>
            <VerticalWorkspacePanel id="dispensing" activeId={activeTab}>
            <form className="ops-card ops-form-grid" onSubmit={(event) => void dispense(event)}>
              <div className="ops-card-heading ops-field--wide"><div><h2>Atendimento de balcão</h2><p>Monte a dispensa; o sistema seleciona lotes válidos por FEFO.</p></div></div>
              <label className="ops-field ops-field--wide"><span>Medicamento</span><select name="product_id" defaultValue=""><option value="" disabled>Pesquisar medicamento</option>{configured.map((product) => <option key={product.product_id} value={product.product_id}>{product.name} · {product.strength || product.sku} · stock {product.stock_quantity}</option>)}</select></label>
              <label className="ops-field"><span>Quantidade</span><input name="quantity" type="number" min="1" defaultValue="1" required /></label>
              <div className="ops-form-actions"><button type="button" className="button button--quiet" disabled={busy || !configured.length} onClick={(event) => addDispenseItem(event.currentTarget.form!)}>Adicionar medicamento</button></div>
              <section className="ops-card ops-field--wide" aria-label="Medicamentos na dispensa">
                <div className="ops-card-heading"><div><h3>Dispensa atual</h3><p>{dispenseCart.length} medicamento(s)</p></div></div>
                {dispenseCart.length ? <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Medicamento</th><th>Quantidade</th><th>Subtotal</th><th></th></tr></thead><tbody>
                  {dispenseCartPaging.pageItems.map((item) => {
                    const product = configured.find((row) => row.product_id === item.productId);
                    return <tr key={item.productId}><td>{product?.name || 'Medicamento'}</td><td>{item.quantity}</td><td>{money((product?.unit_price_cents || 0) * item.quantity)}</td><td><button type="button" className="button button--quiet" onClick={() => setDispenseCart((current) => current.filter((row) => row.productId !== item.productId))}>Remover</button></td></tr>;
                  })}
                </tbody></table></div> : <p className="ops-table-empty">Adicione medicamentos para preparar a venda.</p>}
                <Pagination page={dispenseCartPaging.page} totalPages={dispenseCartPaging.totalPages} onChange={dispenseCartPaging.setPage} label="Dispensa" />
              </section>
              <label className="ops-field"><span>Prescrição (opcional)</span><select name="prescription_id" defaultValue=""><option value="">Sem prescrição</option>{prescriptions.filter((item) => item.status === 'open' || item.status === 'partially_dispensed').map((item) => <option key={item.id} value={item.id}>#{item.number} · {item.patient_name}</option>)}</select></label>
              <label className="ops-field"><span>Paciente</span><input name="patient_name" maxLength={160} /></label>
              <label className="ops-field"><span>Pagamento</span><select name="payment_method">{paymentMethods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              {!cashSession && <button type="button" className="button button--secondary" onClick={() => setCashModalOpen(true)}>Abertura do caixa</button>}
              <div className="ops-form-actions"><button className="button button--primary" type="submit" disabled={busy || !cashSession || !dispenseCart.length}>Concluir dispensa</button></div>
              {!cashSession && <small className="ops-form-help">Abra o caixa antes de concluir a dispensa.</small>}
            </form>
            </VerticalWorkspacePanel>
          </section>

          <section className="ops-industry-grid" hidden={!['batches', 'prescriptions'].includes(activeTab)}>
            <VerticalWorkspacePanel id="batches" activeId={activeTab}>
            <section className="ops-card"><div className="ops-card-heading"><div><h2>Lotes e validade</h2><p>{batches.length} lotes com saldo</p></div></div>
              <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Produto/lote</th><th>Validade</th><th>Saldo</th><th>Fornecedor</th></tr></thead><tbody>
                {batchPaging.pageItems.map((batch) => <tr key={batch.id}><td>{batch.product_name}<small>{batch.batch_number}</small></td><td>{batch.expiry_date}</td><td>{batch.quantity_remaining}</td><td>{batch.supplier_name || '—'}</td></tr>)}
                {!batches.length && <tr><td className="ops-table-empty" colSpan={4}>Ainda não há lotes registados.</td></tr>}
              </tbody></table></div>
              <Pagination page={batchPaging.page} totalPages={batchPaging.totalPages} onChange={batchPaging.setPage} label="Lotes" />
            </section>
            </VerticalWorkspacePanel>
            <VerticalWorkspacePanel id="prescriptions" activeId={activeTab}>
            <section className="ops-card"><div className="ops-card-heading"><div><h2>Prescrições</h2><p>{prescriptions.length} prescrições</p></div></div>
              <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Número/paciente</th><th>Médico</th><th>Emitida</th><th>Estado</th></tr></thead><tbody>
                {prescriptionPaging.pageItems.map((item) => <tr key={item.id}><td>#{item.number}<small>{item.patient_name}</small></td><td>{item.doctor_name}</td><td>{item.issued_on}</td><td>{item.status}</td></tr>)}
                {!prescriptions.length && <tr><td className="ops-table-empty" colSpan={4}>Ainda não há prescrições.</td></tr>}
              </tbody></table></div>
              <Pagination page={prescriptionPaging.page} totalPages={prescriptionPaging.totalPages} onChange={prescriptionPaging.setPage} label="Prescrições" />
            </section>
            </VerticalWorkspacePanel>
          </section>
          <section className="ops-industry-grid" hidden={activeTab !== 'dispensing'}>
            <VerticalWorkspacePanel id="dispensing" activeId={activeTab}>
            <section className="ops-card"><div className="ops-card-heading"><div><h2>Dispensas recentes</h2><p>{dispenses.length} registos</p></div></div>
              <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Dispensa</th><th>Paciente</th><th>Valor</th><th>Estado</th><th>Data</th><th>Ação</th></tr></thead><tbody>
              {dispensePaging.pageItems.map((item) => <tr key={item.id}><td>#{item.number}</td><td>{item.patient_name}</td><td>{money(item.total_cents)}</td><td>{item.status}</td><td>{dateTime(item.created_at)}</td><td>{item.status === 'completed' && <button type="button" className="button button--quiet" disabled={busy} onClick={() => void cancelDispense(item)}>Anular</button>}</td></tr>)}
              {!dispenses.length && <tr><td className="ops-table-empty" colSpan={6}>Ainda não há dispensas.</td></tr>}
              </tbody></table></div>
              <Pagination page={dispensePaging.page} totalPages={dispensePaging.totalPages} onChange={dispensePaging.setPage} label="Dispensas" />
            </section>
            <section className="ops-card"><div className="ops-card-heading"><div><h2>Registo de medicamentos controlados</h2><p>Rastreabilidade por paciente, medicamento e lote.</p></div></div>
              <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Dispensa</th><th>Paciente/médico</th><th>Medicamento</th><th>Quantidade</th><th>Lotes/data</th></tr></thead><tbody>
                {controlledPaging.pageItems.map((item) => <tr key={`${item.dispense_id}-${item.product_name}`}><td>#{item.dispense_number}</td><td>{item.patient_name}<small>{item.doctor_name || '—'}</small></td><td>{item.product_name}</td><td>{item.quantity}</td><td>{item.batch_numbers || '—'}<small>{dateTime(item.dispensed_at)}</small></td></tr>)}
                {!controlled.length && <tr><td className="ops-table-empty" colSpan={5}>Ainda não há dispensas de medicamentos controlados.</td></tr>}
              </tbody></table></div>
              <Pagination page={controlledPaging.page} totalPages={controlledPaging.totalPages} onChange={controlledPaging.setPage} label="Controlados" />
            </section>
            </VerticalWorkspacePanel>
          </section>
          {!!expiring.length && <div className="ops-alert" role="status">{expiring.length} lote(s) expiram nos próximos 90 dias. Reveja a lista de lotes e priorize a dispensa.</div>}
        </>
      )}
      {cashModalOpen && (
        <div className="ops-modal-overlay" role="dialog" aria-modal="true" aria-label="Abertura do caixa">
          <div className="ops-modal">
            <div className="ops-modal__head">
              <div><h2>Abertura do caixa</h2><p>{cashSession ? 'J? existe uma sess?o de caixa aberta.' : 'Indique o fundo inicial para abrir o caixa.'}</p></div>
              <button type="button" className="ops-close" aria-label="Fechar" onClick={() => setCashModalOpen(false)}>?</button>
            </div>
            {cashSession ? (
              <div className="ops-modal__body">
                <p className="ops-credit-note">Caixa aberto em {new Date(cashSession.opened_at).toLocaleString('pt-AO')} com fundo {money(cashSession.opening_cash_cents)}.</p>
                <div className="ops-form-actions"><button type="button" className="button button--primary" onClick={() => setCashModalOpen(false)}>Fechar</button></div>
              </div>
            ) : (
              <form className="ops-form-grid ops-modal__body" onSubmit={(event) => void openCashSession(event)}>
                <label className="ops-field"><span>Fundo inicial (Kz)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required /></label>
                <div className="ops-form-actions ops-field--wide"><button type="button" className="button button--secondary" onClick={() => setCashModalOpen(false)}>Cancelar</button><button className="button button--primary" type="submit" disabled={cashBusy}>{cashBusy ? 'A abrir?' : 'Abrir caixa'}</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export type { PharmacyProduct };
