import { SalesPage } from '../../components/operations/SalesPage';

export function CommercePage({ companyId }: { companyId: string; activeTab: string }) {
  return <SalesPage companyId={companyId} />;
}
