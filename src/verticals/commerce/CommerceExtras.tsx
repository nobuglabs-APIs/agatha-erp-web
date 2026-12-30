import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { request } from '../../api/client';
import { commerceTheme, type CommerceExtraTab } from './commerceTheme';
export { commerceTheme, type CommerceExtraTab } from './commerceTheme';
import type { Page } from '../../api/types';
import type { Product, Sale } from '../../components/operations/shared';
import { dateTime, getErrorMessage, listPage, money } from '../../components/operations/shared';
import { Pagination, usePagination } from '../../components/operations/Pagination';

interface Promotion {
  id: string;
  name: string;
  code: string;
  description: string | null;
  discount_bp: number;
  min_total_cents: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  product_ids: string[];
}

interface SaleDetail extends Sale {
  items: Array<{
    id: string;
    product_id: string;
    sku: string;
    product_name: string;
    quantity: number;
    unit_price_cents: number;
  }>;
}

interface ReturnRow {
  id: string;
  number: string;
  sale_id: string;
  reason: string;
  refund_method: string | null;
  refund_cents: number;
  created_at: string;
}

interface ReturnDetail extends ReturnRow {
  items: Array<{ sale_item_id: string; quantity: number }>;
}

const paymentMethods = [
  ['cash', 'Dinheiro'],
  ['multicaixa_express', 'Multicaixa Express'],
  ['card', 'Cartão'],
  ['bank_transfer', 'Transferência'],
  ['other', 'Outro'],
];

const productCategories = [
  'Telefones',
  'Computadores',
  'Memórias RAM',
  'Armazenamento',
  'Monitores',
  'Acessórios',
  'Redes',
  'Componentes',
  'Impressoras',
  'Tablets e wearables',
] as const;

function productCategoryOf(product: Product) {
  const match = /^CAT-(\d{4})$/.exec(product.sku);
  if (match) {
    const index = Math.floor((Number(match[1]) - 1) / 100);
    if (index >= 0 && index < productCategories.length) return productCategories[index];
  }
  return 'Outros';
}

export function CommerceExtras({
  companyId,
  activeTab,
  onSelectTab,
}: {
  companyId: string;
  activeTab: CommerceExtraTab;
  onSelectTab: (tab: 'pos' | CommerceExtraTab) => void;
}) {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [productCategory, setProductCategory] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [editingPromotion, setEditingPromotion] = useState<Promotion | null>(null);
  const [editProductIds, setEditProductIds] = useState<string[]>([]);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [sales, setSales] = useState<Sale[]>([]);
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [saleForReturn, setSaleForReturn] = useState<SaleDetail | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnableQuantities, setReturnableQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [promotionPage, salePage, returnPage] = await Promise.all([
        request<Page<Promotion>>('/commerce/promotions?page=1&per_page=100', { companyId }),
        listPage<Sale>('/sales', companyId, 20),
        request<Page<ReturnRow>>('/commerce/returns?page=1&per_page=100', { companyId }),
      ]);
      setPromotions(promotionPage.items);
      setSales(salePage.items);
      setReturns(returnPage.items);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar o módulo de comércio.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    let cancelled = false;
    async function loadProducts() {
      setProductsLoading(true);
      try {
        const first = await request<Page<Product>>('/products?active=true&page=1&per_page=100', { companyId });
        const all = [...first.items];
        for (let page = 2; all.length < first.total && page <= 50; page += 1) {
          const next = await request<Page<Product>>(`/products?active=true&page=${page}&per_page=100`, { companyId });
          if (!next.items.length) break;
          all.push(...next.items);
        }
        if (cancelled) return;
        setProducts(all);
        setProductNames((current) => {
          const next = { ...current };
          for (const product of all) next[product.id] = product.name;
          return next;
        });
      } catch (reason) {
        if (!cancelled) setError(getErrorMessage(reason, 'Não foi possível carregar os produtos.'));
      } finally {
        if (!cancelled) setProductsLoading(false);
      }
    }
    void loadProducts();
    return () => { cancelled = true; };
  }, [companyId]);

  const returnItemPaging = usePagination(saleForReturn?.items ?? [], 5);
  const promotionPaging = usePagination(promotions, 5);
  const returnPaging = usePagination(returns, 5);
  const productNameById = new Map(Object.entries(productNames));
  const categoryOptions = [
    ...productCategories.filter((label) => products.some((product) => productCategoryOf(product) === label)),
    ...(products.some((product) => productCategoryOf(product) === 'Outros') ? ['Outros'] : []),
  ];
  const normalizedProductQuery = productQuery.trim().toLowerCase();
  const filteredProducts = products.filter((product) =>
    (!productCategory || productCategoryOf(product) === productCategory)
    && (!normalizedProductQuery || `${product.name} ${product.sku} ${product.barcode || ''}`.toLowerCase().includes(normalizedProductQuery)));
  const productPaging = usePagination(filteredProducts, 5);
  const productFilterActive = Boolean(productCategory || normalizedProductQuery);
  const activeProductIds = editingPromotion ? editProductIds : selectedProductIds;
  const setActiveProductIds = editingPromotion ? setEditProductIds : setSelectedProductIds;
  const activePromotionsCount = promotions.filter((promotion) => promotion.is_active).length;

  function promotionPayload(data: FormData, productIds: string[], isActive: boolean) {
    return {
      name: String(data.get('name') || '').trim(),
      code: String(data.get('code') || '').trim().toUpperCase(),
      description: String(data.get('description') || '').trim() || null,
      discount_bp: Math.round(Number(data.get('discount') || 0) * 100),
      min_total_cents: Math.round(Number(data.get('minimum') || 0) * 100),
      starts_at: null,
      ends_at: null,
      is_active: isActive,
      product_ids: productIds,
    };
  }

  async function savePromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const productIds = editingPromotion ? editProductIds : selectedProductIds;
    if (productIds.length < 2) {
      setError('Selecione dois ou mais produtos para a promoção.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(editingPromotion ? `/commerce/promotions/${editingPromotion.id}` : '/commerce/promotions', {
        method: editingPromotion ? 'PUT' : 'POST',
        companyId,
        body: promotionPayload(data, productIds, editingPromotion ? editingPromotion.is_active : true),
      });
      form.reset();
      setEditingPromotion(null);
      setEditProductIds([]);
      setSelectedProductIds([]);
      setProductQuery('');
      setNotice(editingPromotion ? 'Promoção atualizada.' : 'Promoção criada e disponível no POS.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, editingPromotion ? 'Não foi possível atualizar a promoção.' : 'Não foi possível criar a promoção.'));
    } finally {
      setBusy(false);
    }
  }

  function startEditPromotion(promotion: Promotion) {
    setError('');
    setNotice('');
    setEditingPromotion(promotion);
    setEditProductIds([...promotion.product_ids]);
  }

  function cancelEditPromotion() {
    setEditingPromotion(null);
    setEditProductIds([]);
  }

  async function togglePromotion(promotion: Promotion) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (promotion.is_active) {
        await request(`/commerce/promotions/${promotion.id}`, { method: 'DELETE', companyId });
      } else {
        await request(`/commerce/promotions/${promotion.id}`, {
          method: 'PUT',
          companyId,
          body: {
            name: promotion.name,
            code: promotion.code,
            description: promotion.description ?? null,
            discount_bp: promotion.discount_bp,
            min_total_cents: promotion.min_total_cents,
            starts_at: promotion.starts_at,
            ends_at: promotion.ends_at,
            is_active: true,
            product_ids: promotion.product_ids,
          },
        });
      }
      if (editingPromotion?.id === promotion.id) cancelEditPromotion();
      setNotice(promotion.is_active ? 'Promoção desativada.' : 'Promoção ativada.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível alterar o estado da promoção.'));
    } finally {
      setBusy(false);
    }
  }

  async function selectSaleForReturn(saleId: string) {
    setSaleForReturn(null);
    setReturnQuantities({});
    setReturnableQuantities({});
    if (!saleId) return;
    setError('');
    try {
      const [sale, returnPage] = await Promise.all([
        request<SaleDetail>(`/sales/${saleId}`, { companyId }),
        request<Page<ReturnRow>>(`/commerce/returns?sale_id=${encodeURIComponent(saleId)}&page=1&per_page=100`, { companyId }),
      ]);
      const returnDetails = await Promise.all(returnPage.items.map((item) =>
        request<ReturnDetail>(`/commerce/returns/${item.id}`, { companyId })));
      const returnedBySaleItem: Record<string, number> = {};
      for (const returned of returnDetails) {
        for (const item of returned.items) {
          returnedBySaleItem[item.sale_item_id] = (returnedBySaleItem[item.sale_item_id] || 0) + item.quantity;
        }
      }
      setReturnableQuantities(Object.fromEntries(sale.items.map((item) => [
        item.id,
        Math.max(0, item.quantity - (returnedBySaleItem[item.id] || 0)),
      ])));
      setSaleForReturn(sale);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar as linhas da venda.'));
    }
  }

  async function createReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saleForReturn) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const items = saleForReturn.items
      .filter((item) => (returnQuantities[item.id] || 0) > 0)
      .map((item) => ({ sale_item_id: item.id, quantity: returnQuantities[item.id] }));
    if (!items.length) return;
    setBusy(true);
    setError('');
    try {
      await request('/commerce/returns', {
        method: 'POST',
        companyId,
        body: {
          sale_id: saleForReturn.id,
          reason: String(data.get('reason') || '').trim(),
          refund_method: String(data.get('refund_method') || '') || null,
          items,
        },
      });
      setSaleForReturn(null);
      setReturnQuantities({});
      setReturnableQuantities({});
      setNotice('Devolução registada, reembolso contabilizado e stock atualizado.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível registar a devolução.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div>
          <span className="eyebrow">VENDAS · COMÉRCIO</span>
          <h1>{activeTab === 'returns' ? 'Devoluções' : 'Promoções'}</h1>
          <p>{activeTab === 'returns' ? 'Registar e consultar devoluções.' : 'Gerir campanhas e descontos.'}</p>
        </div>
        <nav className="ops-vertical-tabs" style={commerceTheme} aria-label="Áreas de Vendas">
          <button type="button" className="ops-vertical-tab" onClick={() => onSelectTab('pos')}>Venda</button>
          <button type="button" className={activeTab === 'promotions' ? 'ops-vertical-tab ops-vertical-tab--active' : 'ops-vertical-tab'} onClick={() => onSelectTab('promotions')}>Promoções</button>
          <button type="button" className={activeTab === 'returns' ? 'ops-vertical-tab ops-vertical-tab--active' : 'ops-vertical-tab'} onClick={() => onSelectTab('returns')}>Devoluções</button>
        </nav>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar comércio…</div> : (
        activeTab === 'promotions' ? (
          <div className="ops-promo-layout">
            <form key={editingPromotion?.id || 'new'} className="ops-card ops-promo-form" onSubmit={(event) => void savePromotion(event)}>
              <div className="ops-promo-form__head">
                <div>
                  <span className="ops-promo-eyebrow">{editingPromotion ? 'Editar campanha' : 'Nova campanha'}</span>
                  <h2>{editingPromotion ? 'Editar promoção' : 'Criar promoção'}</h2>
                  <p>Defina o desconto, o código de aplicação e os artigos abrangidos.</p>
                </div>
                {editingPromotion && <button className="button button--secondary" type="button" onClick={cancelEditPromotion}>Cancelar edição</button>}
              </div>

              <div className="ops-promo-section">
                <h3>Detalhes da campanha</h3>
                <div className="ops-promo-grid">
                  <label className="ops-field"><span>Nome</span><input name="name" required maxLength={120} placeholder="Ex.: Campanha de Natal" defaultValue={editingPromotion?.name || ''} /></label>
                  <label className="ops-field"><span>Código no POS</span><input name="code" required maxLength={40} placeholder="Ex.: NATAL20" defaultValue={editingPromotion?.code || ''} /></label>
                  <label className="ops-field"><span>Desconto (%)</span><input name="discount" type="number" min="0.01" max="100" step="0.01" required placeholder="0,00" defaultValue={editingPromotion ? editingPromotion.discount_bp / 100 : ''} /></label>
                  <label className="ops-field"><span>Total mínimo (Kz)</span><input name="minimum" type="number" min="0" step="0.01" defaultValue={editingPromotion ? editingPromotion.min_total_cents / 100 : 0} /></label>
                  <label className="ops-field ops-promo-field--wide"><span>Descrição</span><input name="description" maxLength={1000} placeholder="Nota interna sobre a campanha (opcional)" defaultValue={editingPromotion?.description || ''} /></label>
                </div>
              </div>

              <div className="ops-promo-section">
                <div className="ops-promo-section__head">
                  <div><h3>Produtos em promoção</h3><p>{productFilterActive ? `${filteredProducts.length} de ${products.length} artigos no filtro atual.` : 'Escolha dois ou mais artigos; o desconto aplica-se só a estes produtos.'}</p></div>
                  <span className="ops-promo-counter">{activeProductIds.length} selecionados <small>de {products.length}</small></span>
                </div>
                <div className="ops-promo-picker__bar">
                  <input aria-label="Pesquisar produtos" placeholder="Pesquisar por nome, SKU ou código de barras…" value={productQuery} onChange={(event) => { setProductQuery(event.target.value); productPaging.setPage(1); }} />
                  <select aria-label="Filtrar por categoria" value={productCategory} onChange={(event) => { setProductCategory(event.target.value); productPaging.setPage(1); }}>
                    <option value="">Todas as categorias</option>
                    {categoryOptions.map((label) => <option key={label} value={label}>{label}</option>)}
                  </select>
                  {productFilterActive && <button className="button button--secondary" type="button" disabled={productsLoading || !productPaging.pageItems.length} onClick={() => setActiveProductIds((current) => [...new Set([...current, ...productPaging.pageItems.map((product) => product.id)])])}>Selecionar página</button>}
                  <button className="button button--secondary" type="button" disabled={!activeProductIds.length} onClick={() => setActiveProductIds([])}>Limpar</button>
                </div>
                {productFilterActive ? (
                  <>
                    <div className="ops-promo-picker">
                      {productPaging.pageItems.map((product) => {
                        const selected = activeProductIds.includes(product.id);
                        return (
                          <label key={product.id} className={selected ? 'ops-promo-product ops-promo-product--selected' : 'ops-promo-product'}>
                            <input aria-label={`Selecionar ${product.name}`} type="checkbox" checked={selected} onChange={(event) => setActiveProductIds((current) => event.target.checked ? [...current, product.id] : current.filter((id) => id !== product.id))} />
                            <span className="ops-promo-product__info"><strong>{product.name}</strong><small>{product.sku} · {money(product.unit_price_cents)} · {productCategoryOf(product)}</small></span>
                            <span className="ops-promo-product__check" aria-hidden="true">{selected ? '✓' : ''}</span>
                          </label>
                        );
                      })}
                      {productsLoading && <div className="ops-promo-picker__empty">A carregar catálogo…</div>}
                      {!productsLoading && !productPaging.pageItems.length && <div className="ops-promo-picker__empty">{products.length ? 'Nenhum produto corresponde ao filtro.' : 'Ainda não há produtos ativos no catálogo.'}</div>}
                    </div>
                    <Pagination page={productPaging.page} totalPages={productPaging.totalPages} onChange={productPaging.setPage} label={`Produtos${productCategory ? ` · ${productCategory}` : ''}`} />
                  </>
                ) : (
                  <p className="ops-promo-picker__hint">Selecione uma categoria ou pesquise para apresentar os artigos.</p>
                )}
                {activeProductIds.length > 0 && (
                  <div className="ops-promo-chips">
                    {activeProductIds.slice(0, 6).map((id) => <button key={id} type="button" className="ops-promo-chip" title="Remover produto" onClick={() => setActiveProductIds((current) => current.filter((item) => item !== id))}>{productNameById.get(id) || id.slice(0, 8)} <span>×</span></button>)}
                    {activeProductIds.length > 6 && <span className="ops-promo-chip ops-promo-chip--more">+{activeProductIds.length - 6}</span>}
                  </div>
                )}
              </div>

              <div className="ops-promo-form__foot">
                <span>A seleção mantém-se ao navegar entre páginas do catálogo.</span>
                <button className="button button--primary" type="submit" disabled={busy || activeProductIds.length < 2}>{editingPromotion ? 'Guardar alterações' : 'Criar promoção'}</button>
              </div>
            </form>

            <section className="ops-card ops-promo-list">
              <div className="ops-card-heading">
                <div><h2>Campanhas</h2><p>{promotions.length} promoções registadas</p></div>
                <span className="ops-promo-counter ops-promo-counter--live">{activePromotionsCount} ativas</span>
              </div>
              <div className="ops-table-wrap"><table className="ops-table ops-promo-table"><thead><tr><th>Campanha</th><th>Código</th><th>Desconto</th><th>Mínimo</th><th>Produtos</th><th>Estado</th><th>Ações</th></tr></thead><tbody>
                {promotionPaging.pageItems.map((item) => <tr key={item.id}>
                  <td><strong>{item.name}</strong>{item.description && <small>{item.description}</small>}</td>
                  <td><code className="ops-promo-code">{item.code}</code></td>
                  <td><strong className="ops-promo-discount">{item.discount_bp / 100}%</strong></td>
                  <td>{money(item.min_total_cents)}</td>
                  <td title={item.product_ids.map((id) => productNameById.get(id) || id).join(', ')}>{item.product_ids.length ? `${item.product_ids.length} produto${item.product_ids.length > 1 ? 's' : ''}: ${item.product_ids.slice(0, 2).map((id) => productNameById.get(id) || id.slice(0, 8)).join(', ')}${item.product_ids.length > 2 ? '…' : ''}` : 'Todos os produtos'}</td>
                  <td><span className={item.is_active ? 'ops-promo-status ops-promo-status--active' : 'ops-promo-status ops-promo-status--inactive'}>{item.is_active ? 'Ativa' : 'Inativa'}</span></td>
                  <td className="ops-promo-actions"><button className="button button--secondary" type="button" disabled={busy} onClick={() => startEditPromotion(item)}>Editar</button><button className={item.is_active ? 'button button--secondary ops-button--danger' : 'button button--secondary'} type="button" disabled={busy} onClick={() => void togglePromotion(item)}>{item.is_active ? 'Desativar' : 'Ativar'}</button></td>
                </tr>)}
                {!promotions.length && <tr><td className="ops-table-empty" colSpan={7}>Ainda não há promoções.</td></tr>}
              </tbody></table></div>
              <Pagination page={promotionPaging.page} totalPages={promotionPaging.totalPages} onChange={promotionPaging.setPage} label="Promoções" />
            </section>
          </div>
        ) : (
          <>
            <form className="ops-card ops-form-grid" onSubmit={(event) => void createReturn(event)}>
              <div className="ops-card-heading ops-field--wide"><div><h2>Registar devolução</h2><p>Escolha uma venda paga e indique os artigos devolvidos.</p></div></div>
              <label className="ops-field ops-field--wide"><span>Venda</span><select value={saleForReturn?.id || ''} onChange={(event) => void selectSaleForReturn(event.target.value)}><option value="">Escolher venda</option>{sales.filter((sale) => sale.status === 'paid' && sale.refunded_cents < sale.paid_cents).map((sale) => <option key={sale.id} value={sale.id}>#{sale.number} · {dateTime(sale.created_at)} · {money(sale.total_cents)}</option>)}</select></label>
              {saleForReturn && <div className="ops-field ops-field--wide"><span>Artigos e quantidades</span><div className="ops-industry-actions">{returnItemPaging.pageItems.map((item) => <label className="ops-industry-action" key={item.id}>
                <strong>{item.product_name} · {item.sku}</strong><span>Devolvível: {returnableQuantities[item.id] || 0} de {item.quantity}</span><input aria-label={`Quantidade devolvida de ${item.product_name}`} type="number" min="0" max={returnableQuantities[item.id] || 0} value={returnQuantities[item.id] || ''} onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.id]: Math.min(returnableQuantities[item.id] || 0, Math.max(0, Number(event.target.value))) }))} />
              </label>)}</div><Pagination page={returnItemPaging.page} totalPages={returnItemPaging.totalPages} onChange={returnItemPaging.setPage} label="Artigos" /></div>}
              <label className="ops-field"><span>Motivo</span><input name="reason" required minLength={3} maxLength={500} /></label>
              <label className="ops-field"><span>Reembolso</span><select name="refund_method"><option value="">Sem reembolso</option>{paymentMethods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <div className="ops-form-actions"><button className="button button--primary" type="submit" disabled={busy || !saleForReturn || !Object.values(returnQuantities).some((quantity) => quantity > 0)}>Confirmar devolução</button></div>
            </form>
            <section className="ops-card"><div className="ops-card-heading"><div><h2>Devoluções recentes</h2><p>{returns.length} registos</p></div></div>
              <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Número</th><th>Venda</th><th>Motivo</th><th>Reembolso</th><th>Data</th></tr></thead><tbody>
                {returnPaging.pageItems.map((item) => <tr key={item.id}><td>{item.number}</td><td>{sales.find((sale) => sale.id === item.sale_id)?.number || '—'}</td><td>{item.reason}</td><td>{money(item.refund_cents)}</td><td>{dateTime(item.created_at)}</td></tr>)}
                {!returns.length && <tr><td className="ops-table-empty" colSpan={5}>Ainda não há devoluções.</td></tr>}
              </tbody></table></div>
              <Pagination page={returnPaging.page} totalPages={returnPaging.totalPages} onChange={returnPaging.setPage} label="Devoluções" />
            </section>
          </>
        )
      )}
    </div>
  );
}
