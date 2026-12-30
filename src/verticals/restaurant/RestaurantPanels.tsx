import { useMemo, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { money } from '../../components/operations/shared';
import { Pagination, usePagination } from '../../components/operations/Pagination';
import {
  elapsedMinutes,
  orderStatusLabels,
  stationLabels,
  stationOrder,
  type KitchenItem,
  type MenuItem,
  type Order,
  type Product,
  type Tab,
  type Table,
} from './types';
import { RestaurantFloorPlan } from './RestaurantFloorPlan';

interface RestaurantPanelsProps {
  tab: Tab;
  areas: [string, Table[]][];
  orderByTable: Map<string, Order>;
  now: number;
  orders: Order[];
  kitchen: KitchenItem[];
  kitchenStations: string[];
  stationFilter: string;
  setStationFilter: Dispatch<SetStateAction<string>>;
  menu: MenuItem[];
  menuByStation: [string, MenuItem[]][];
  products: Product[];
  busy: boolean;
  floorUpdatedAt: number;
  movingTableId: string;
  onOpenTable: (table: Table) => void;
  onMoveTable: (table: Table, position: Pick<Table, 'position_x' | 'position_y'>) => Promise<void>;
  onOpenOrder: (orderId: string) => void;
  onCreateTable: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onKitchenAction: (item: KitchenItem, action: 'start' | 'ready') => void | Promise<void>;
  onToggleAvailability: (item: MenuItem) => void | Promise<void>;
  onAddMenuItem: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}

export function RestaurantPanels({
  tab,
  areas,
  orderByTable,
  now,
  orders,
  kitchen,
  kitchenStations,
  stationFilter,
  setStationFilter,
  menu,
  products,
  busy,
  floorUpdatedAt,
  movingTableId,
  onOpenTable,
  onMoveTable,
  onOpenOrder,
  onCreateTable,
  onKitchenAction,
  onToggleAvailability,
  onAddMenuItem,
}: RestaurantPanelsProps) {
  const orderPaging = usePagination(orders, 5);
  const stationPaging = usePagination(kitchenStations, 5);
  const menuPaging = usePagination(menu, 5);
  const selectableProducts = useMemo(
    () => products.filter((product) => !menu.some((item) => item.product_id === product.id)),
    [menu, products],
  );
  const productPaging = usePagination(selectableProducts, 5);
  const stageItems = useMemo(() => ({
    pending: kitchen.filter((item) => item.status === 'pending' && (!stationFilter || item.station === stationFilter)),
    preparing: kitchen.filter((item) => item.status === 'preparing' && (!stationFilter || item.station === stationFilter)),
    ready: kitchen.filter((item) => item.status === 'ready' && (!stationFilter || item.station === stationFilter)),
  }), [kitchen, stationFilter]);
  const pendingPaging = usePagination(stageItems.pending, 5);
  const preparingPaging = usePagination(stageItems.preparing, 5);
  const readyPaging = usePagination(stageItems.ready, 5);
  const stagePaging = { pending: pendingPaging, preparing: preparingPaging, ready: readyPaging };

  return (
    <>
      {tab === 'floor' && (
        <>
          <RestaurantFloorPlan
            areas={areas}
            orderByTable={orderByTable}
            now={now}
            updatedAt={floorUpdatedAt}
            movingTableId={movingTableId}
            onOpenTable={onOpenTable}
            onMoveTable={onMoveTable}
          />

          <details className="rs-config">
            <summary>Configurar sala</summary>
            <form className="rs-form" onSubmit={(event) => void onCreateTable(event)}>
              <label className="rs-field"><span>Código</span><input name="code" required maxLength={20} placeholder="M12" /></label>
              <label className="rs-field"><span>Nome</span><input name="name" maxLength={80} placeholder="Opcional" /></label>
              <label className="rs-field"><span>Área</span><input name="area" maxLength={80} placeholder="Sala, esplanada…" /></label>
              <label className="rs-field"><span>Lugares</span><input name="seats" type="number" min="1" max="100" defaultValue="2" required /></label>
              <button className="rs-btn" type="submit" disabled={busy}>Adicionar mesa</button>
            </form>
          </details>
        </>
      )}

      {tab === 'orders' && (
        <div className="rs-orders">
          {orderPaging.pageItems.map((order) => (
            <button
              key={order.id}
              type="button"
              className="rs-ticket"
              onClick={() => onOpenOrder(order.id)}
            >
              <div className="rs-ticket__top">
                <strong>#{order.number}</strong>
                <span className={`rs-tag rs-tag--${order.status}`}>{orderStatusLabels[order.status]}</span>
              </div>
              <span className="rs-ticket__where">
                {order.table_code ? `Mesa ${order.table_code}` : 'Takeaway'}
              </span>
              <span className="rs-ticket__amount">{money(order.total_cents)}</span>
              <span className="rs-ticket__meta">
                {elapsedMinutes(order.created_at, now)} min · pago {money(order.paid_cents)}
              </span>
            </button>
          ))}
          {!orders.length && (
            <div className="rs-empty">
              <strong>Nenhum pedido aberto</strong>
              <p>Clique numa mesa livre ou em “Takeaway” para abrir o primeiro pedido do serviço.</p>
            </div>
          )}
          <Pagination page={orderPaging.page} totalPages={orderPaging.totalPages} onChange={orderPaging.setPage} label="Pedidos" />
        </div>
      )}

      {tab === 'kitchen' && (
        <>
          <div className="rs-chips">
            <button type="button" className={stationFilter === '' ? 'rs-chip rs-chip--active' : 'rs-chip'} onClick={() => setStationFilter('')}>
              Todas as praças
            </button>
            {stationPaging.pageItems.map((station) => (
              <button
                key={station}
                type="button"
                className={stationFilter === station ? 'rs-chip rs-chip--active' : 'rs-chip'}
                onClick={() => setStationFilter(station)}
              >
                {stationLabels[station] || station}
              </button>
            ))}
          </div>
          <div className="rs-kds">
            {(['pending', 'preparing', 'ready'] as const).map((stage) => {
              const paging = stagePaging[stage];
              return (
                <section className={`rs-kds__column rs-kds__column--${stage}`} key={stage}>
                  <header>
                    <h2>{stage === 'pending' ? 'A preparar' : stage === 'preparing' ? 'Em preparação' : 'Pronto a servir'}</h2>
                    <span>{stageItems[stage].length}</span>
                  </header>
                  <div className="rs-kds__items">
                    {paging.pageItems.map((item) => (
                      <article className="rs-kds__item" key={item.item_id}>
                        <div className="rs-kds__meta">
                          <strong>#{item.order_number}</strong>
                          <span>{item.table_code ? `Mesa ${item.table_code}` : 'Takeaway'}</span>
                          <span className="rs-kds__clock">{elapsedMinutes(item.created_at, now)} min</span>
                        </div>
                        <p>{item.description} <b>× {item.quantity}</b></p>
                        {item.notes && <small>{item.notes}</small>}
                        <div className="rs-kds__foot">
                          <span>{stationLabels[item.station || 'kitchen'] || item.station} · {item.prep_minutes ?? 0} min</span>
                          {stage === 'pending' && (
                            <button type="button" className="rs-btn rs-btn--small" disabled={busy} onClick={() => void onKitchenAction(item, 'start')}>
                              Iniciar
                            </button>
                          )}
                          {stage === 'preparing' && (
                            <button type="button" className="rs-btn rs-btn--small rs-btn--primary" disabled={busy} onClick={() => void onKitchenAction(item, 'ready')}>
                              Pronto
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                    {!stageItems[stage].length && <p className="rs-kds__empty">Sem itens nesta fase.</p>}
                  </div>
                  <Pagination page={paging.page} totalPages={paging.totalPages} onChange={paging.setPage} label="Itens" />
                </section>
              );
            })}
          </div>
        </>
      )}

      {tab === 'menu' && (
        <div className="rs-menu">
          <section className="rs-card">
            <div className="rs-card__head">
              <h2>Carta do restaurante</h2>
              <span>{menu.filter((item) => item.is_available).length} disponíveis de {menu.length}</span>
            </div>
            {menuPaging.pageItems.map((item) => (
              <div className={item.is_available ? 'rs-menu__row' : 'rs-menu__row rs-menu__row--off'} key={item.id}>
                <div className="rs-menu__body">
                  <strong>{item.name}</strong>
                  <small>
                    {stationLabels[item.station] || item.station} · {item.category_name || item.sku} · {item.prep_minutes} min
                    {item.description ? ` · ${item.description}` : ''}
                  </small>
                </div>
                <span className="rs-menu__price">{money(item.unit_price_cents)}</span>
                <button
                  type="button"
                  className={item.is_available ? 'rs-btn rs-btn--small' : 'rs-btn rs-btn--small rs-btn--primary'}
                  disabled={busy}
                  onClick={() => void onToggleAvailability(item)}
                >
                  {item.is_available ? 'Esgotar' : 'Disponibilizar'}
                </button>
              </div>
            ))}
            <Pagination page={menuPaging.page} totalPages={menuPaging.totalPages} onChange={menuPaging.setPage} label="Menu" />
            {!menu.length && (
              <div className="rs-empty"><strong>Sem artigos no menu</strong><p>Associe produtos do catálogo à cozinha, ao bar ou à grelha.</p></div>
            )}

            <form className="rs-form" onSubmit={(event) => void onAddMenuItem(event)}>
              <label className="rs-field rs-field--wide">
                <span>Produto do catálogo</span>
                <select name="product_id" required defaultValue="">
                  <option value="" disabled>Escolher produto</option>
                  {productPaging.pageItems.map((product) => (
                    <option key={product.id} value={product.id}>{product.name} · {money(product.unit_price_cents)}</option>
                  ))}
                </select>
              </label>
              <label className="rs-field">
                <span>Praça</span>
                <select name="station" defaultValue="kitchen">
                  {stationOrder.map((station) => <option key={station} value={station}>{stationLabels[station]}</option>)}
                </select>
              </label>
              <label className="rs-field">
                <span>Preparação (min)</span>
                <input name="prep_minutes" type="number" min="0" max="240" defaultValue="10" />
              </label>
              <button className="rs-btn rs-btn--primary" type="submit" disabled={busy || !products.some((product) => !menu.some((item) => item.product_id === product.id))}>
                Adicionar ao menu
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
