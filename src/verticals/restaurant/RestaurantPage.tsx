import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from './types';
import { money } from '../../components/operations/shared';
import { RestaurantPanels } from './RestaurantPanels';
import { RestaurantOrderSheet } from './RestaurantOrderSheet';
import { useRestaurantWorkspace } from './useRestaurantWorkspace';

function isRestaurantTab(value: string): value is Tab {
  return value === 'floor' || value === 'orders' || value === 'kitchen' || value === 'menu';
}

export function RestaurantPage({
  companyId,
  activeTab,
  onSelectTab,
}: {
  companyId: string;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
}) {
  const tab = isRestaurantTab(activeTab) ? activeTab : 'floor';
  const {
    cashSession, cashModalOpen, setCashModalOpen, openingAmount, setOpeningAmount, cashBusy, cashError, cashNotice, openCashSession,
    tab: currentTab, tables, menu, orders, kitchen, products, sheet, setSheet,
    detail, detailLoading, quantities, setQuantities, addQuantities, setAddQuantities,
    addMode, setAddMode, splitCount, setSplitCount, selectedSplitId, setSelectedSplitId,
    paymentMethod, setPaymentMethod, stationFilter, setStationFilter, loading, loaded,
    busy, error, floorError, notice, now, floorUpdatedAt, movingTableId, loadData, menuByStation, areas, orderByTable,
    occupiedTables, kitchenQueue, openTotal, kitchenStations, openTable,
    createTable, moveTable, kitchenAction, addMenuItem, toggleAvailability, newOrderTotal,
    addTotal, tableLabel, balance, dueNow, canAddItems, action, createOrder,
    addItems, createSplits, chargeAndClose, cancelOrder,
  } = useRestaurantWorkspace(companyId, tab, (nextTab) => onSelectTab(nextTab));

  useEffect(() => {
    document.body.classList.toggle('rs-order-sheet-open', sheet.kind !== 'none');
    return () => document.body.classList.remove('rs-order-sheet-open');
  }, [sheet.kind]);

  return (
    <div className="rs">
      <header className="rs-head">
        <div>
          <span className="rs-eyebrow">RESTAURANTE ? SERVI?O</span>
          <h1>Sala &amp; cozinha</h1>
          <p>{new Date(now).toLocaleDateString('pt-AO', { weekday: 'long', day: '2-digit', month: 'long' })}</p>
        </div>
        <div className="rs-stats">
          <button type="button" className="button button--secondary" onClick={() => setCashModalOpen(true)}>{cashSession ? 'Caixa aberto' : 'Abertura do caixa'}</button>
          <div className="rs-stat"><small>Mesas ocupadas</small><strong>{occupiedTables}<span>/{tables.length}</span></strong></div>
          <div className="rs-stat"><small>Pedidos abertos</small><strong>{orders.length}</strong></div>
          <div className="rs-stat rs-stat--warm"><small>Na cozinha</small><strong>{kitchenQueue.length}</strong></div>
          <div className="rs-stat"><small>Em aberto</small><strong>{money(openTotal)}</strong></div>
        </div>
        <div className="rs-head__actions">
          <button type="button" className="rs-btn rs-btn--ghost" onClick={() => void loadData()} aria-label="Atualizar operação">↻</button>
          <button
            type="button"
            className="rs-btn rs-btn--primary"
            onClick={() => { setQuantities({}); setSheet({ kind: 'new', orderType: 'takeaway', tableId: '' }); }}
          >
            + Takeaway
          </button>
        </div>
      </header>

      {error && <div className="rs-alert rs-alert--error" role="alert">{error}</div>}
      {floorError && <div className="rs-alert rs-alert--error" role="alert">{floorError}</div>}
      {notice && <div className="rs-alert rs-alert--success" role="status">{notice}</div>}
      {cashError && <div className="rs-alert rs-alert--error" role="alert">{cashError}</div>}
      {cashNotice && <div className="rs-alert rs-alert--success" role="status">{cashNotice}</div>}

      {loading && !loaded ? (
        <div className="rs-loading"><span className="loading-dot" />A abrir a sala…</div>
      ) : (
        <>
          <RestaurantPanels
            tab={currentTab}
            areas={areas}
            orderByTable={orderByTable}
            now={now}
            orders={orders}
            kitchen={kitchen}
            kitchenStations={kitchenStations}
            stationFilter={stationFilter}
            setStationFilter={setStationFilter}
            menu={menu}
            menuByStation={menuByStation}
            products={products}
            busy={busy}
            floorUpdatedAt={floorUpdatedAt}
            movingTableId={movingTableId}
            onOpenTable={openTable}
            onMoveTable={moveTable}
            onOpenOrder={(orderId) => setSheet({ kind: 'order', orderId })}
            onCreateTable={createTable}
            onKitchenAction={kitchenAction}
            onToggleAvailability={toggleAvailability}
            onAddMenuItem={addMenuItem}
          />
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
              <div className="ops-modal__body"><p className="ops-credit-note">Caixa aberto em {new Date(cashSession.opened_at).toLocaleString('pt-AO')} com fundo {money(cashSession.opening_cash_cents)}.</p><div className="ops-form-actions"><button type="button" className="button button--primary" onClick={() => setCashModalOpen(false)}>Fechar</button></div></div>
            ) : (
              <form className="ops-form-grid ops-modal__body" onSubmit={(event) => void openCashSession(event)}>
                <label className="ops-field"><span>Fundo inicial (Kz)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required /></label>
                <div className="ops-form-actions ops-field--wide"><button type="button" className="button button--secondary" onClick={() => setCashModalOpen(false)}>Cancelar</button><button className="button button--primary" type="submit" disabled={cashBusy}>{cashBusy ? 'A abrir?' : 'Abrir caixa'}</button></div>
              </form>
            )}
          </div>
        </div>
      )}
      {sheet.kind !== 'none' && createPortal(
        <RestaurantOrderSheet
          sheet={sheet}
          onClose={() => setSheet({ kind: 'none' })}
          tableLabel={tableLabel}
          menu={menu}
          menuByStation={menuByStation}
          quantities={quantities}
          setQuantities={setQuantities}
          newOrderTotal={newOrderTotal}
          onCreateOrder={createOrder}
          busy={busy}
          detail={detail}
          detailLoading={detailLoading}
          now={now}
          addMode={addMode}
          setAddMode={setAddMode}
          addQuantities={addQuantities}
          setAddQuantities={setAddQuantities}
          addTotal={addTotal}
          onAddItems={addItems}
          balance={balance}
          onAction={action}
          canAddItems={canAddItems}
          splitCount={splitCount}
          setSplitCount={setSplitCount}
          onCreateSplits={createSplits}
          selectedSplitId={selectedSplitId}
          setSelectedSplitId={setSelectedSplitId}
          onCancelOrder={cancelOrder}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          dueNow={dueNow}
          onChargeAndClose={chargeAndClose}
        />,
        document.body,
      )}
    </div>
  );
}
