import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { mediaUrl, request, upload } from '../../api/client';
import type { Product, ProductCategory } from './shared';
import { getErrorMessage, listPage, money, productPayload } from './shared';
import { Pagination, usePagination } from './Pagination';

export function ProductsPage({ companyId, canWrite = true }: { companyId: string; canWrite?: boolean }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [pendingDeactivate, setPendingDeactivate] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadProducts = useCallback(async (search = query, inactive = showInactive) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      params.set('active', inactive ? 'false' : 'true');
      const [result, categoryResult] = await Promise.all([
        listPage<Product>(`/products?${params.toString()}`, companyId),
        listPage<ProductCategory>('/product-categories', companyId).catch(() => ({ items: [] })),
      ]);
      setProducts(result.items);
      setCategories(categoryResult.items);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar os produtos.'));
    } finally {
      setLoading(false);
    }
  }, [companyId, query, showInactive]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const productPaging = usePagination(products, 5);
  const categoryNames = Object.fromEntries(categories.map((category) => [category.id, category.name]));
  const defaultCategoryId = categories.find((category) => category.name.toLocaleLowerCase() === 'geral')?.id || '';

  function openCreate() {
    setEditing(null);
    setShowForm(true);
    setError('');
    setNotice('');
  }

  function openEdit(product: Product) {
    setEditing(product);
    setShowForm(true);
    setError('');
    setNotice('');
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const product = await request<Product>(editing ? `/products/${editing.id}` : '/products', {
        method: editing ? 'PUT' : 'POST',
        body: productPayload(form),
        companyId,
      });
      const image = form.get('image');
      if (image instanceof File && image.size > 0) {
        await upload(`/products/${product.id}/image`, image, companyId);
      }
      setNotice(editing ? 'Produto atualizado.' : 'Produto adicionado ao catálogo.');
      setShowForm(false);
      setEditing(null);
      await loadProducts(editing ? query : '');
      if (!editing) setQuery('');
    } catch (reason) {
      setError(getErrorMessage(reason, editing ? 'Não foi possível atualizar o produto.' : 'Não foi possível criar o produto.'));
    } finally {
      setBusy(false);
    }
  }

  async function deactivateProduct() {
    if (!pendingDeactivate) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<void>(`/products/${pendingDeactivate.id}`, { method: 'DELETE', companyId });
      setNotice('Produto desativado.');
      setPendingDeactivate(null);
      await loadProducts();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível desativar o produto.'));
    } finally {
      setBusy(false);
    }
  }

  async function activateProduct(product: Product) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<Product>(`/products/${product.id}/activate`, { method: 'POST', companyId });
      setNotice('Produto reativado.');
      await loadProducts();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível reativar o produto.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div><span className="eyebrow">CATÁLOGO DA EMPRESA</span><h1>Produtos</h1><p>{canWrite ? 'Organize artigos e serviços, preços e níveis de stock.' : 'Consulte o catálogo e os preços da empresa (apenas leitura).'}</p></div>
        {canWrite && <button className="button button--primary" type="button" onClick={openCreate}><span>＋</span> Adicionar produto</button>}
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {showForm && canWrite && (
        <section className="ops-card ops-form-card">
          <div className="ops-card-heading"><div><h2>{editing ? 'Editar produto' : 'Novo produto ou serviço'}</h2><p>{editing ? 'Altere os dados do artigo. O stock só se altera por movimentos/ajustes.' : 'O preço e o stock inicial são guardados no catálogo da empresa.'}</p></div><button type="button" className="ops-close" aria-label="Fechar" onClick={() => { setShowForm(false); setEditing(null); }}>✕</button></div>
          <form className="ops-form-grid" key={editing?.id || 'new'} onSubmit={(event) => void saveProduct(event)}>
            <label className="ops-field"><span>Nome do produto</span><input name="name" required maxLength={200} defaultValue={editing?.name || ''} placeholder="Ex.: Água mineral 1,5 L" /></label>
            <label className="ops-field"><span>Referência / SKU</span><input name="sku" required maxLength={64} defaultValue={editing?.sku || ''} placeholder="Ex.: AGUA-001" /></label>
            <label className="ops-field"><span>Tipo</span><select name="product_type" defaultValue={editing?.product_type || 'goods'}><option value="goods">Produto com stock</option><option value="service">Serviço</option></select></label>
            <label className="ops-field"><span>Categoria</span><select name="category_id" defaultValue={editing?.category_id || defaultCategoryId}><option value="">Sem categoria</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
            <label className="ops-field"><span>Preço de venda (Kz)</span><input name="price" type="number" min="0" step="0.01" required defaultValue={editing ? (editing.unit_price_cents / 100).toFixed(2) : ''} placeholder="0,00" /></label>
            <label className="ops-field"><span>Custo (Kz)</span><input name="cost" type="number" min="0" step="0.01" defaultValue={editing ? (editing.cost_price_cents / 100).toFixed(2) : '0'} /></label>
            <label className="ops-field"><span>Imposto (%)</span><input name="tax" type="number" min="0" max="100" step="0.01" defaultValue={editing ? (editing.tax_rate_bp / 100).toFixed(2) : '0'} /></label>
            <label className="ops-field"><span>{editing ? 'Stock atual' : 'Stock inicial'}</span><input name="stock" type="number" min="0" step="1" defaultValue={editing ? editing.stock_quantity : 0} disabled={!!editing} /></label>
            <label className="ops-field"><span>Alerta de stock mínimo</span><input name="minimum" type="number" min="0" step="1" defaultValue={editing?.min_stock ?? 0} /></label>
            <label className="ops-field"><span>Código de barras</span><input name="barcode" maxLength={64} defaultValue={editing?.barcode || ''} placeholder="Opcional" /></label>
            <label className="ops-field ops-field--wide"><span>Descrição</span><textarea name="description" rows={2} maxLength={2000} defaultValue={editing?.description || ''} placeholder="Informação adicional (opcional)" /></label>
            <label className="ops-field ops-field--wide"><span>{editing ? 'Substituir imagem (opcional)' : 'Imagem do produto'}</span><input name="image" type="file" accept="image/jpeg,image/png,image/webp" /></label>
            <div className="ops-form-actions"><button type="button" className="button button--secondary" onClick={() => { setShowForm(false); setEditing(null); }}>Cancelar</button><button type="submit" className="button button--primary" disabled={busy}>{busy ? 'A guardar…' : editing ? 'Guardar alterações' : 'Guardar produto'}</button></div>
          </form>
        </section>
      )}
      <section className="ops-card">
        <div className="ops-table-toolbar">
          <div><h2>{showInactive ? 'Produtos inativos' : 'Catálogo ativo'}</h2><p>{products.length} artigos nesta lista</p></div>
          <div className="ops-toolbar-actions">
            <button type="button" className="button button--secondary" onClick={() => setShowInactive((value) => !value)}>
              {showInactive ? 'Ver ativos' : 'Ver inativos'}
            </button>
            <form className="ops-search" onSubmit={(event) => { event.preventDefault(); void loadProducts(query, showInactive); }}>
              <span aria-hidden="true">🔍</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar nome, SKU ou código" /><button type="submit">Pesquisar</button>
            </form>
          </div>
        </div>
        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar catálogo…</div> : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th>Produto</th><th>Referência</th><th>Categoria</th><th>Tipo</th><th>Preço</th><th>Stock</th><th>Estado</th>{canWrite && <th>Ações</th>}</tr></thead>
              <tbody>
                {productPaging.pageItems.map((product) => (
                  <tr key={product.id}>
                    <td><span className="ops-product-cell">{product.image_url ? <img src={mediaUrl(product.image_url)} alt="" /> : <i>{product.name.slice(0, 1).toUpperCase()}</i>}<span><strong>{product.name}</strong><small>{product.description || product.barcode || 'Sem descrição'}</small></span></span></td>
                    <td>{product.sku}</td>
                    <td>{product.category_id ? categoryNames[product.category_id] || '—' : '—'}</td>
                    <td>{product.product_type === 'service' ? 'Serviço' : 'Produto'}</td>
                    <td><strong>{money(product.unit_price_cents)}</strong></td>
                    <td>{product.track_stock ? <span className={product.stock_quantity <= product.min_stock ? 'ops-stock-value ops-stock-value--low' : 'ops-stock-value'}>{product.stock_quantity} un.</span> : '—'}</td>
                    <td><span className={product.is_active ? 'ops-table-status' : 'ops-table-status ops-table-status--inactive'}><i />{product.is_active ? 'Ativo' : 'Inativo'}</span></td>
                    {canWrite && (
                      <td>
                        <div className="ops-row-actions">
                          <button type="button" className="button button--secondary" onClick={() => openEdit(product)}>Editar</button>
                          {product.is_active ? (
                            <button type="button" className="button button--secondary ops-button--danger" disabled={busy} onClick={() => setPendingDeactivate(product)}>Desativar</button>
                          ) : (
                            <button type="button" className="button button--secondary" disabled={busy} onClick={() => void activateProduct(product)}>Reativar</button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {!products.length && <tr><td className="ops-table-empty" colSpan={canWrite ? 8 : 7}>{query ? 'Não foram encontrados artigos com essa pesquisa.' : 'Ainda não existem artigos. Adicione o primeiro produto ao catálogo.'}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={productPaging.page} totalPages={productPaging.totalPages} onChange={productPaging.setPage} label="Produtos" />
      </section>
      {pendingDeactivate && (
        <div className="ops-modal-overlay" role="dialog" aria-modal="true" aria-label="Confirmar desativação">
          <div className="ops-modal">
            <div className="ops-modal__head">
              <div><h2>Desativar produto</h2><p>Esta ação remove o artigo do catálogo ativo.</p></div>
              <button type="button" className="ops-close" aria-label="Fechar" onClick={() => !busy && setPendingDeactivate(null)}>✕</button>
            </div>
            <div className="ops-modal__body">
              <p className="ops-credit-note">Desativar <strong>{pendingDeactivate.name}</strong>? O histórico de vendas é preservado.</p>
              <div className="ops-form-actions">
                <button type="button" className="button button--secondary" disabled={busy} onClick={() => setPendingDeactivate(null)}>Cancelar</button>
                <button type="button" className="button button--primary ops-button--danger-solid" disabled={busy} onClick={() => void deactivateProduct()}>{busy ? 'A desativar…' : 'Desativar'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
