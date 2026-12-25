import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { request, requestBlob } from '../../api/client';
import type { Page } from '../../api/types';
import { getErrorMessage, money } from './shared';

interface FiscalSalesDocument {
  id: string;
  doc_type: string;
  document_number: string | null;
  status: string;
  customer_name: string | null;
  issue_date: string | null;
  total_cents: number;
  created_at: string;
}

interface FiscalDocument {
  id: string;
  sales_document_id: string;
  document_number: string;
  atcud: string;
  hash: string;
  certification_status: string;
  communication_status: string;
  communicated_at: string | null;
  agt_reference: string | null;
}

interface FiscalCommunication {
  id: string;
  fiscal_document_id: string;
  attempt_number: number;
  status: string;
  error_message: string | null;
  created_at: string;
}

interface SafTExport {
  id: string;
  file_name: string;
  status: string;
  period_start: string;
  period_end: string;
}

const fiscalTypes = new Set(['invoice', 'invoice_receipt', 'receipt', 'credit_note', 'debit_note']);
const issuedStatuses = new Set(['issued', 'partially_paid', 'paid']);

const typeNames: Record<string, string> = {
  invoice: 'Fatura',
  invoice_receipt: 'Fatura-recibo',
  receipt: 'Recibo',
  credit_note: 'Nota de crédito',
  debit_note: 'Nota de débito',
};

function documentDay(value: string | null): string {
  if (!value) return '—';
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-AO');
}

export function FiscalPage({ companyId }: { companyId: string }) {
  const [documents, setDocuments] = useState<FiscalSalesDocument[]>([]);
  const [communications, setCommunications] = useState<FiscalCommunication[]>([]);
  const [certified, setCertified] = useState<Record<string, FiscalDocument>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [documentPage, history] = await Promise.all([
        request<Page<FiscalSalesDocument>>('/sales/documents?page=1&per_page=100', { companyId }),
        request<FiscalCommunication[]>('/fiscal/communications', { companyId }),
      ]);
      setDocuments(documentPage.items.filter((document) => fiscalTypes.has(document.doc_type)));
      setCommunications(history);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar os dados fiscais.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadData(); }, [loadData]);

  async function certify(document: FiscalSalesDocument) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<FiscalDocument>(`/fiscal/documents/${document.id}/certify`, { method: 'POST', companyId });
      setCertified((current) => ({ ...current, [document.id]: result }));
      setNotice(`Documento ${result.document_number} certificado. ATCUD: ${result.atcud}`);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível certificar o documento.'));
    } finally {
      setBusy(false);
    }
  }

  async function communicate(document: FiscalSalesDocument) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<FiscalDocument>(`/fiscal/documents/${document.id}/communicate`, { method: 'POST', companyId });
      setCertified((current) => ({ ...current, [document.id]: result }));
      setNotice(`Comunicação simulada concluída. Referência: ${result.agt_reference || '—'}`);
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível comunicar o documento.'));
    } finally {
      setBusy(false);
    }
  }

  async function exportSafT(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!startDate || !endDate || endDate < startDate) {
      setError('Indique um período válido: a data final não pode anteceder a data inicial.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<SafTExport>('/fiscal/saf-t/export', {
        method: 'POST',
        companyId,
        body: { period_start: startDate, period_end: endDate },
      });
      const file = await requestBlob(`/fiscal/saf-t/exports/${result.id}/download`, companyId);
      const url = URL.createObjectURL(file);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = result.file_name;
      window.document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Exportação ${result.file_name} gerada e descarregada.`);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível gerar ou descarregar o SAF-T.'));
    } finally {
      setBusy(false);
    }
  }

  const eligibleDocuments = documents.filter((document) => issuedStatuses.has(document.status));

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div><span className="eyebrow">FISCALIDADE</span><h1>Documentos fiscais</h1><p>Certificação, histórico de comunicações e exportação SAF-T da empresa.</p></div>
        <button type="button" className="ops-icon-button" aria-label="Atualizar dados fiscais" onClick={() => void loadData()}>↻</button>
      </div>
      <div className="ops-alert ops-alert--warning" role="note">A certificação e a comunicação fiscal estão em fase interna simulada (ATCUD SIM); não validam nem submetem documentos à Administração Geral Tributária. Valide o SAF-T antes de qualquer entrega oficial.</div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}

      <section className="ops-card">
        <div className="ops-card-heading"><div><h2>SAF-T (AO)</h2><p>Gere e descarregue o ficheiro XML de um período.</p></div></div>
        <form className="fiscal-export-form" onSubmit={(event) => void exportSafT(event)}>
          <label className="ops-field"><span>Data inicial</span><input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label className="ops-field"><span>Data final</span><input type="date" required min={startDate || undefined} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          <button type="submit" className="button button--primary" disabled={busy}>{busy ? 'A gerar…' : 'Gerar e descarregar'}</button>
        </form>
      </section>

      <section className="ops-card">
        <div className="ops-card-heading"><div><h2>Certificação fiscal</h2><p>{eligibleDocuments.length} documentos emitidos disponíveis para certificar.</p></div></div>
        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar documentos fiscais…</div> : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th>Documento</th><th>Cliente</th><th>Data</th><th>Total</th><th>Certificação</th><th>Comunicação</th></tr></thead>
              <tbody>
                {eligibleDocuments.map((document) => {
                  const fiscal = certified[document.id];
                  return (
                    <tr key={document.id}>
                      <td><strong>{document.document_number || 'Sem número'}</strong><small>{typeNames[document.doc_type] || document.doc_type}</small></td>
                      <td>{document.customer_name || '—'}</td>
                      <td>{documentDay(document.issue_date)}</td>
                      <td><strong>{money(document.total_cents)}</strong></td>
                      <td>
                        {fiscal
                          ? <span className="fiscal-status">{fiscal.certification_status} · {fiscal.atcud}</span>
                          : <button className="ops-text-button" type="button" disabled={busy} onClick={() => void certify(document)}>Certificar / consultar</button>}
                      </td>
                      <td>
                        {fiscal?.communication_status === 'communicated'
                          ? <span className="fiscal-status">Comunicado</span>
                          : <button className="ops-text-button" type="button" disabled={busy || !fiscal} onClick={() => void communicate(document)}>Comunicar</button>}
                      </td>
                    </tr>
                  );
                })}
                {!eligibleDocuments.length && <tr><td className="ops-table-empty" colSpan={6}>Não há documentos fiscais emitidos neste período da lista.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ops-card">
        <div className="ops-card-heading"><div><h2>Histórico de comunicações</h2><p>Últimas tentativas registadas pela API.</p></div></div>
        <div className="fiscal-history">
          {communications.map((item) => (
            <article className="fiscal-history-row" key={item.id}>
              <div><strong>{item.status}</strong><small>{item.created_at ? new Date(item.created_at).toLocaleString('pt-AO') : ''}</small></div>
              <span>Tentativa {item.attempt_number}</span>
              {item.error_message && <small>{item.error_message}</small>}
            </article>
          ))}
          {!communications.length && <p className="catalog-empty">Ainda não há comunicações registadas.</p>}
        </div>
      </section>
    </div>
  );
}
