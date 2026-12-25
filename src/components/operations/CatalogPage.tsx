import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { request } from '../../api/client';
import type { Page } from '../../api/types';
import type { ProductCategory, ProductTax, ProductUnit } from './shared';
import { getErrorMessage } from './shared';

type CatalogTab = 'categories' | 'units' | 'taxes';

export function CatalogPage({ companyId }: { companyId: string }) {
  const [tab, setTab] = useState<CatalogTab>('categories');
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<ProductUnit[]>([]);
  const [taxes, setTaxes] = useState<ProductTax[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [categoryEdit, setCategoryEdit] = useState<{ id: string; name: string } | null>(null);
  const [unitEdit, setUnitEdit] = useState<{ id: string; name: string; symbol: string } | null>(null);
  const [taxEdit, setTaxEdit] = useState<{ id: string; code: string; name: string; rate: string; is_default: boolean } | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const activePages = await Promise.all([
        request<Page<ProductCategory>>('/product-categories?page=1&per_page=100&active=true', { companyId }),
        request<Page<ProductUnit>>('/units?page=1&per_page=100&active=true', { companyId }),
        request<Page<ProductTax>>('/taxes?page=1&per_page=100&active=true', { companyId }),
      ]);
      if (includeInactive) {
        const inactivePages = await Promise.all([
          request<Page<ProductCategory>>('/product-categories?page=1&per_page=100&active=false', { companyId }),
          request<Page<ProductUnit>>('/units?page=1&per_page=100&active=false', { companyId }),
          request<Page<ProductTax>>('/taxes?page=1&per_page=100&active=false', { companyId }),
        ]);
        setCategories([...activePages[0].items, ...inactivePages[0].items]);
        setUnits([...activePages[1].items, ...inactivePages[1].items]);
        setTaxes([...activePages[2].items, ...inactivePages[2].items]);
      } else {
        setCategories(activePages[0].items);
        setUnits(activePages[1].items);
        setTaxes(activePages[2].items);
      }
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar os cadastros do catálogo.'));
    } finally {
      setLoading(false);
    }
  }, [companyId, includeInactive]);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);

  async function submit(
    event: FormEvent<HTMLFormElement>,
    path: string,
    method: 'POST' | 'PATCH',
    body: unknown,
    successMessage: string,
    reset: () => void,
  ) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(path, { method, companyId, body });
      setNotice(successMessage);
      reset();
      await loadCatalog();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível guardar o cadastro.'));
    } finally {
      setBusy(false);
    }
  }

  async function setActive(path: string, is_active: boolean, name: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(path, { method: 'PATCH', companyId, body: { is_active } });
      setNotice(`${name}: ${is_active ? 'ativado' : 'desativado'}.`);
      await loadCatalog();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível alterar o estado.'));
    } finally {
      setBusy(false);
    }
  }

  function startTaxEdit(tax: ProductTax) {
    setTaxEdit({
      id: tax.id,
      code: tax.code,
      name: tax.name,
      rate: (tax.rate_bp / 100).toString(),
      is_default: tax.is_default,
    });
  }

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div><span className="eyebrow">CONFIGURAÇÃO DO CATÁLOGO</span><h1>Cadastros</h1><p>Configure categorias, unidades de medida e impostos usados nos produtos e documentos.</p></div>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}

      <section className="ops-card">
        <div className="catalog-toolbar">
          <div className="catalog-tabs" role="tablist" aria-label="Tipo de cadastro">
            {([
              ['categories', `Categorias (${categories.length})`],
              ['units', `Unidades (${units.length})`],
              ['taxes', `Impostos (${taxes.length})`],
            ] as const).map(([id, label]) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? 'catalog-tab catalog-tab--active' : 'catalog-tab'}
                key={id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="catalog-inactive-toggle"><input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} /> Incluir inativos</label>
        </div>

        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar cadastros…</div> : (
          <>
            {tab === 'categories' && (
              <div className="catalog-section">
                <form className="catalog-create-form" onSubmit={(event) => {
                  const formElement = event.currentTarget;
                  const form = new FormData(formElement);
                  void submit(event, '/product-categories', 'POST', {
                    name: String(form.get('name') || '').trim(),
                    parent_id: String(form.get('parent_id') || '') || null,
                  }, 'Categoria criada.', () => formElement.reset());
                }}>
                  <label className="ops-field"><span>Nova categoria</span><input name="name" required maxLength={120} placeholder="Ex.: Bebidas" /></label>
                  <label className="ops-field"><span>Categoria principal</span><select name="parent_id" defaultValue=""><option value="">Sem categoria principal</option>{categories.filter((category) => !category.parent_id && category.is_active).map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
                  <button type="submit" className="button button--primary" disabled={busy}>Adicionar</button>
                </form>
                <div className="catalog-list">
                  {categories.map((category) => (
                    <article className="catalog-row" key={category.id}>
                      {categoryEdit?.id === category.id ? (
                        <form className="catalog-inline-form" onSubmit={(event) => void submit(event, `/product-categories/${category.id}`, 'PATCH', { name: categoryEdit.name }, 'Categoria atualizada.', () => setCategoryEdit(null))}>
                          <input aria-label="Nome da categoria" value={categoryEdit.name} required maxLength={120} onChange={(event) => setCategoryEdit({ ...categoryEdit, name: event.target.value })} />
                          <button className="ops-text-button" type="submit" disabled={busy}>Guardar</button>
                          <button className="ops-text-button" type="button" onClick={() => setCategoryEdit(null)}>Cancelar</button>
                        </form>
                      ) : (
                        <div className="catalog-row__main"><strong>{category.name}</strong><small>{category.parent_id ? 'Subcategoria' : 'Categoria principal'} · {category.is_active ? 'Ativa' : 'Inativa'}</small></div>
                      )}
                      {categoryEdit?.id !== category.id && <div className="ops-page-actions">
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => setCategoryEdit({ id: category.id, name: category.name })}>Editar</button>
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => void setActive(`/product-categories/${category.id}`, !category.is_active, category.name)}>{category.is_active ? 'Desativar' : 'Ativar'}</button>
                      </div>}
                    </article>
                  ))}
                  {!categories.length && <p className="catalog-empty">Ainda não há categorias.</p>}
                </div>
              </div>
            )}

            {tab === 'units' && (
              <div className="catalog-section">
                <form className="catalog-create-form" onSubmit={(event) => {
                  const formElement = event.currentTarget;
                  const form = new FormData(formElement);
                  void submit(event, '/units', 'POST', {
                    name: String(form.get('name') || '').trim(),
                    symbol: String(form.get('symbol') || '').trim(),
                  }, 'Unidade criada.', () => formElement.reset());
                }}>
                  <label className="ops-field"><span>Nome da unidade</span><input name="name" required maxLength={60} placeholder="Ex.: Unidade" /></label>
                  <label className="ops-field"><span>Símbolo</span><input name="symbol" required maxLength={10} placeholder="Ex.: un" /></label>
                  <button type="submit" className="button button--primary" disabled={busy}>Adicionar</button>
                </form>
                <div className="catalog-list">
                  {units.map((unit) => (
                    <article className="catalog-row" key={unit.id}>
                      {unitEdit?.id === unit.id ? (
                        <form className="catalog-inline-form" onSubmit={(event) => void submit(event, `/units/${unit.id}`, 'PATCH', { name: unitEdit.name, symbol: unitEdit.symbol }, 'Unidade atualizada.', () => setUnitEdit(null))}>
                          <input aria-label="Nome da unidade" value={unitEdit.name} required maxLength={60} onChange={(event) => setUnitEdit({ ...unitEdit, name: event.target.value })} />
                          <input aria-label="Símbolo da unidade" value={unitEdit.symbol} required maxLength={10} onChange={(event) => setUnitEdit({ ...unitEdit, symbol: event.target.value })} />
                          <button className="ops-text-button" type="submit" disabled={busy}>Guardar</button>
                          <button className="ops-text-button" type="button" onClick={() => setUnitEdit(null)}>Cancelar</button>
                        </form>
                      ) : (
                        <div className="catalog-row__main"><strong>{unit.name} <span>({unit.symbol})</span></strong><small>{unit.is_active ? 'Ativa' : 'Inativa'}</small></div>
                      )}
                      {unitEdit?.id !== unit.id && <div className="ops-page-actions">
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => setUnitEdit({ id: unit.id, name: unit.name, symbol: unit.symbol })}>Editar</button>
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => void setActive(`/units/${unit.id}`, !unit.is_active, unit.name)}>{unit.is_active ? 'Desativar' : 'Ativar'}</button>
                      </div>}
                    </article>
                  ))}
                  {!units.length && <p className="catalog-empty">Ainda não há unidades.</p>}
                </div>
              </div>
            )}

            {tab === 'taxes' && (
              <div className="catalog-section">
                <form className="catalog-create-form" onSubmit={(event) => {
                  const formElement = event.currentTarget;
                  const form = new FormData(formElement);
                  void submit(event, '/taxes', 'POST', {
                    code: String(form.get('code') || '').trim(),
                    name: String(form.get('name') || '').trim(),
                    rate_bp: Math.round(Number(form.get('rate') || 0) * 100),
                    is_default: form.get('is_default') === 'on',
                  }, 'Imposto criado.', () => formElement.reset());
                }}>
                  <label className="ops-field"><span>Código</span><input name="code" required maxLength={20} placeholder="Ex.: IVA14" /></label>
                  <label className="ops-field"><span>Nome do imposto</span><input name="name" required maxLength={120} placeholder="Ex.: IVA normal" /></label>
                  <label className="ops-field"><span>Taxa (%)</span><input name="rate" type="number" min="0" max="100" step="0.01" required placeholder="14" /></label>
                  <label className="catalog-default-check"><input name="is_default" type="checkbox" /> Imposto por omissão</label>
                  <button type="submit" className="button button--primary" disabled={busy}>Adicionar</button>
                </form>
                <div className="catalog-list">
                  {taxes.map((tax) => (
                    <article className="catalog-row" key={tax.id}>
                      {taxEdit?.id === tax.id ? (
                        <form className="catalog-inline-form catalog-inline-form--tax" onSubmit={(event) => void submit(event, `/taxes/${tax.id}`, 'PATCH', {
                          code: taxEdit.code,
                          name: taxEdit.name,
                          rate_bp: Math.round(Number(taxEdit.rate) * 100),
                          is_default: taxEdit.is_default,
                        }, 'Imposto atualizado.', () => setTaxEdit(null))}>
                          <input aria-label="Código do imposto" value={taxEdit.code} required maxLength={20} onChange={(event) => setTaxEdit({ ...taxEdit, code: event.target.value })} />
                          <input aria-label="Nome do imposto" value={taxEdit.name} required maxLength={120} onChange={(event) => setTaxEdit({ ...taxEdit, name: event.target.value })} />
                          <input aria-label="Taxa percentual" type="number" min="0" max="100" step="0.01" value={taxEdit.rate} required onChange={(event) => setTaxEdit({ ...taxEdit, rate: event.target.value })} />
                          <label><input type="checkbox" checked={taxEdit.is_default} onChange={(event) => setTaxEdit({ ...taxEdit, is_default: event.target.checked })} /> Por omissão</label>
                          <button className="ops-text-button" type="submit" disabled={busy}>Guardar</button>
                          <button className="ops-text-button" type="button" onClick={() => setTaxEdit(null)}>Cancelar</button>
                        </form>
                      ) : (
                        <div className="catalog-row__main"><strong>{tax.code} · {tax.name}</strong><small>{(tax.rate_bp / 100).toLocaleString('pt-AO')}% · {tax.is_default ? 'Por omissão · ' : ''}{tax.is_active ? 'Ativo' : 'Inativo'}</small></div>
                      )}
                      {taxEdit?.id !== tax.id && <div className="ops-page-actions">
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => startTaxEdit(tax)}>Editar</button>
                        <button className="ops-text-button" type="button" disabled={busy} onClick={() => void setActive(`/taxes/${tax.id}`, !tax.is_active, tax.name)}>{tax.is_active ? 'Desativar' : 'Ativar'}</button>
                      </div>}
                    </article>
                  ))}
                  {!taxes.length && <p className="catalog-empty">Ainda não há impostos.</p>}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
