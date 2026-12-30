import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { request } from '../../api/client';
import { getErrorMessage } from './shared';
import { Icon } from '../Icon';

interface Member {
  user_id: string;
  full_name: string;
  email: string;
  role_id: string | null;
  is_admin: boolean;
  is_active: boolean;
}

interface Role {
  id: string;
  name: string;
  permissions: string[];
}

const emptyRole = { name: '', permissions: [] as string[] };
const emptyMember = { email: '', full_name: '', password: '', role_id: '', is_admin: false };
const CAIXA_PERMISSIONS = ['products.read', 'customers.read', 'sales.read', 'sales.create'];

const PERM_GROUPS: { key: string; label: string }[] = [
  { key: 'sales', label: 'Vendas e caixa' },
  { key: 'products', label: 'Produtos' },
  { key: 'customers', label: 'Clientes' },
  { key: 'stock', label: 'Stock' },
  { key: 'purchases', label: 'Compras' },
  { key: 'suppliers', label: 'Fornecedores' },
  { key: 'fiscal', label: 'Fiscal' },
  { key: 'reports', label: 'Relatórios' },
  { key: 'users', label: 'Utilizadores' },
  { key: 'billing', label: 'Faturação' },
];

export function TeamPage({ companyId, embedded = false }: { companyId: string; embedded?: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [roleDraft, setRoleDraft] = useState(emptyRole);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [newMember, setNewMember] = useState(emptyMember);
  const [permFilter, setPermFilter] = useState('');
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberError, setMemberError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [memberRows, roleRows, perms] = await Promise.all([
        request<Member[]>('/company/members', { companyId }),
        request<Role[]>('/company/roles', { companyId }),
        request<string[]>('/permissions'),
      ]);
      setMembers(memberRows);
      setRoles(roleRows);
      setCatalog(perms);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar a equipa e permissões.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void load(); }, [load]);

  const filteredPerms = useMemo(() => {
    const q = permFilter.trim().toLowerCase();
    return catalog.filter((p) => !q || p.toLowerCase().includes(q));
  }, [catalog, permFilter]);

  const groupedPerms = useMemo(() => {
    const groups = PERM_GROUPS.map((group) => ({
      ...group,
      items: filteredPerms.filter((p) => p.startsWith(`${group.key}.`)),
    })).filter((group) => group.items.length > 0);
    const known = new Set(groups.flatMap((g) => g.items));
    const extra = filteredPerms.filter((p) => !known.has(p));
    if (extra.length) groups.push({ key: 'other', label: 'Outras', items: extra });
    return groups;
  }, [filteredPerms]);

  function togglePerm(perm: string) {
    setRoleDraft((d) => ({
      ...d,
      permissions: d.permissions.includes(perm) ? d.permissions.filter((p) => p !== perm) : [...d.permissions, perm],
    }));
  }

  function setVisiblePerms(selected: boolean) {
    setRoleDraft((d) => {
      const visible = new Set(filteredPerms);
      const next = selected
        ? Array.from(new Set([...d.permissions, ...visible]))
        : d.permissions.filter((p) => !visible.has(p));
      return { ...d, permissions: next };
    });
  }

  function startEditRole(role: Role) {
    setEditingRoleId(role.id);
    setRoleDraft({ name: role.name, permissions: [...role.permissions] });
    setShowAddMember(false);
  }

  function cancelRoleEdit() {
    setEditingRoleId(null);
    setRoleDraft(emptyRole);
  }

  function applyCaixaTemplate() {
    setEditingRoleId(null);
    setRoleDraft({ name: 'Caixa', permissions: [...CAIXA_PERMISSIONS] });
    setPermFilter('');
    setShowAddMember(false);
    setError('');
    setNotice('Modelo "Caixa" carregado: apenas produtos, clientes, vendas e caixa. Clique em "Criar papel" para guardar.');
  }

  async function saveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const body = { name: roleDraft.name.trim(), permissions: roleDraft.permissions };
      if (editingRoleId) {
        await request<Role>(`/company/roles/${editingRoleId}`, { method: 'PUT', companyId, body });
        setNotice('Papel atualizado. As permissões aplicam-se de imediato aos membros.');
      } else {
        await request<Role>('/company/roles', { method: 'POST', companyId, body });
        setNotice('Papel criado.');
      }
      cancelRoleEdit();
      await load();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível guardar o papel.'));
    } finally { setBusy(false); }
  }

  async function deleteRole(id: string) {
    if (!window.confirm('Eliminar este papel? Só é possível se não tiver membros associados.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request<void>(`/company/roles/${id}`, { method: 'DELETE', companyId });
      if (editingRoleId === id) cancelRoleEdit();
      setNotice('Papel eliminado.');
      await load();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível eliminar o papel (pode estar em uso).'));
    } finally { setBusy(false); }
  }

  function openMemberModal() {
    setNewMember(emptyMember);
    setMemberError('');
    setShowAddMember(true);
  }

  function closeMemberModal() {
    if (busy) return;
    setShowAddMember(false);
    setMemberError('');
    setNewMember(emptyMember);
  }

  async function createCaixaRole() {
    setBusy(true); setMemberError('');
    try {
      const role = await request<Role>('/company/roles', {
        method: 'POST', companyId,
        body: { name: 'Caixa', permissions: [...CAIXA_PERMISSIONS] },
      });
      setRoles((current) => [...current.filter((r) => r.id !== role.id), role].sort((a, b) => a.name.localeCompare(b.name)));
      setNewMember((m) => ({ ...m, role_id: role.id, is_admin: false }));
    } catch (reason) {
      setMemberError(getErrorMessage(reason, 'Não foi possível criar o papel Caixa.'));
    } finally { setBusy(false); }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice(''); setMemberError('');
    try {
      await request<Member>('/company/members', {
        method: 'POST', companyId,
        body: {
          email: newMember.email.trim(),
          full_name: newMember.full_name.trim(),
          password: newMember.password,
          role_id: newMember.is_admin ? null : (newMember.role_id || null),
          is_admin: newMember.is_admin,
        },
      });
      setNotice('Utilizador adicionado. Se o email já tinha conta, a palavra-passe indicada foi ignorada.');
      setNewMember(emptyMember);
      setShowAddMember(false);
      await load();
    } catch (reason) {
      setMemberError(getErrorMessage(reason, 'Não foi possível criar o utilizador.'));
    } finally { setBusy(false); }
  }

  async function updateMember(userId: string, body: Record<string, unknown>) {
    setBusy(true); setError(''); setNotice('');
    try {
      await request<Member>(`/company/members/${userId}`, { method: 'PATCH', companyId, body });
      setNotice('Membro atualizado.');
      await load();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível atualizar o membro.'));
    } finally { setBusy(false); }
  }

  return (
    <div className={`ops-team${embedded ? ' ops-team--embedded' : ''}`}>
      {!embedded && (
        <div className="ops-page-heading">
          <div><span className="eyebrow">EQUIPA</span><h1>Equipa e permissões</h1><p>Crie papéis (ex.: Caixa) e adicione utilizadores com os acessos adequados.</p></div>
          <button type="button" className="ops-icon-button" aria-label="Atualizar" onClick={() => void load()}>↻</button>
        </div>
      )}
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}
      {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar equipa…</div> : (
        <div className="ops-team-layout">
          <aside className="ops-team-sidebar">
            <div className="ops-team-sidebar__head">
              <div><h3>Papéis da empresa</h3><small>{roles.length} papéis</small></div>
              <button type="button" className="button button--secondary ops-team-preset" disabled={busy} onClick={applyCaixaTemplate}>Modelo Caixa</button>
            </div>
            <div className="ops-team-roles">
              {roles.map((role) => (
                <button type="button" key={role.id} className={`ops-team-role${editingRoleId === role.id ? ' is-active' : ''}`} disabled={busy} onClick={() => startEditRole(role)}>
                  <span className="ops-team-role__name">{role.name}</span>
                  <span className="ops-team-role__meta">{role.permissions.length} permissões</span>
                  <Icon name="arrowRight" size={15} />
                </button>
              ))}
              {!roles.length && <div className="ops-empty-inline"><strong>Ainda não há papéis</strong><small>Crie um papel como “Caixa” e atribua-o aos utilizadores.</small></div>}
            </div>
            <button type="button" className={`ops-team-new-role${!editingRoleId && roleDraft.name === '' ? ' is-active' : ''}`} disabled={busy} onClick={() => { setShowAddMember(false); cancelRoleEdit(); }}>
              <span>+</span> Novo papel
            </button>
          </aside>

          <div className="ops-team-main">
            <form className="ops-card ops-team-editor" onSubmit={(event) => void saveRole(event)}>
              <div className="ops-card-heading">
                <div>
                  <span className="eyebrow">{editingRoleId ? 'EDITAR PAPEL' : 'NOVO PAPEL'}</span>
                  <h2>{editingRoleId ? roleDraft.name || 'Editar papel' : 'Criar papel'}</h2>
                  <p>Escolha exatamente o que este papel pode fazer. Para um caixa, use só vendas e caixa.</p>
                </div>
                {editingRoleId && <button type="button" className="button button--secondary" disabled={busy} onClick={() => void deleteRole(editingRoleId)}>Eliminar papel</button>}
              </div>

              <div className="ops-team-editor__row">
                <label className="ops-field"><span>Nome do papel</span><input value={roleDraft.name} onChange={(e) => setRoleDraft((d) => ({ ...d, name: e.target.value }))} required minLength={2} maxLength={60} placeholder="Ex.: Caixa" /></label>
                <label className="ops-field"><span>Pesquisar permissões</span><input value={permFilter} onChange={(e) => setPermFilter(e.target.value)} placeholder="Filtrar por nome ou área" /></label>
              </div>

              <div className="ops-team-editor__bar">
                <span><strong>{roleDraft.permissions.length}</strong> permissões selecionadas de {catalog.length}</span>
                <div className="ops-team-editor__tools">
                  <button type="button" className="button button--secondary" disabled={busy || !filteredPerms.length} onClick={() => setVisiblePerms(true)}>Selecionar visíveis</button>
                  <button type="button" className="button button--secondary" disabled={busy || !filteredPerms.length} onClick={() => setVisiblePerms(false)}>Limpar visíveis</button>
                </div>
              </div>

              <div className="ops-team-groups">
                {groupedPerms.map((group) => (
                  <section className="ops-team-group" key={group.key}>
                    <div className="ops-team-group__head"><h4>{group.label}</h4><small>{group.items.filter((p) => roleDraft.permissions.includes(p)).length}/{group.items.length}</small></div>
                    <div className="ops-team-perms">
                      {group.items.map((perm) => (
                        <label key={perm} className="ops-team-perm">
                          <input type="checkbox" checked={roleDraft.permissions.includes(perm)} onChange={() => togglePerm(perm)} />
                          <span>{perm}</span>
                        </label>
                      ))}
                    </div>
                  </section>
                ))}
                {!groupedPerms.length && <div className="ops-empty-inline"><strong>Nenhuma permissão encontrada</strong><small>Experimente outro termo de pesquisa.</small></div>}
              </div>

              <div className="ops-form-actions">
                {editingRoleId && <button type="button" className="button button--secondary" onClick={cancelRoleEdit}>Cancelar</button>}
                <button className="button button--primary" type="submit" disabled={busy || !roleDraft.name.trim()}>{editingRoleId ? 'Guardar alterações' : 'Criar papel'}</button>
              </div>
            </form>

            <section className="ops-card ops-team-members">
              <div className="ops-card-heading">
                <div><span className="eyebrow">EQUIPA</span><h2>Utilizadores ({members.length})</h2><p>Atribua um papel a cada membro. O administrador tem acesso total.</p></div>
                <button type="button" className="button button--primary" disabled={busy} onClick={openMemberModal}>+ Criar utilizador</button>
              </div>

              <div className="ops-table-wrap">
                <table className="ops-table">
                  <thead><tr><th>Utilizador</th><th>Papel</th><th>Admin</th><th>Estado</th><th>Ações</th></tr></thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.user_id}>
                        <td><strong>{m.full_name}</strong><br /><small>{m.email}</small></td>
                        <td>
                          <select aria-label={`Papel de ${m.full_name}`} value={m.role_id || ''} disabled={busy} onChange={(e) => void updateMember(m.user_id, { role_id: e.target.value || null })}>
                            <option value="">Sem papel</option>
                            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        </td>
                        <td>{m.is_admin ? <span className="ops-team-badge ops-team-badge--admin">Admin</span> : <span className="ops-team-badge">Utilizador</span>}</td>
                        <td><span className={`ops-team-badge ${m.is_active ? 'ops-team-badge--active' : 'ops-team-badge--off'}`}>{m.is_active ? 'Ativo' : 'Inativo'}</span></td>
                        <td>
                          <div className="ops-team-table-actions">
                            <button type="button" className="button button--secondary" disabled={busy} onClick={() => void updateMember(m.user_id, { is_active: !m.is_active })}>{m.is_active ? 'Desativar' : 'Ativar'}</button>
                            <button type="button" className="button button--secondary" disabled={busy} onClick={() => void updateMember(m.user_id, { is_admin: !m.is_admin })}>{m.is_admin ? 'Remover admin' : 'Tornar admin'}</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!members.length && <tr><td className="ops-table-empty" colSpan={5}>Ainda não há membros.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
      {showAddMember && createPortal(
        <div className="ops-modal-overlay ops-modal-overlay--member" role="dialog" aria-modal="true" aria-label="Criar utilizador" onClick={closeMemberModal}>
          <div className="ops-modal ops-modal--member" onClick={(event) => event.stopPropagation()}>
            <div className="ops-modal__head">
              <div>
                <span className="eyebrow">NOVO UTILIZADOR</span>
                <h2>Criar utilizador</h2>
                <p>Adicione um membro à equipa e defina o papel e os acessos.</p>
              </div>
              <button type="button" className="ops-close" aria-label="Fechar" disabled={busy} onClick={closeMemberModal}>×</button>
            </div>
            <form className="ops-form-grid ops-modal__body ops-member-form" onSubmit={(event) => void addMember(event)}>
              {memberError && <div className="ops-alert ops-alert--error ops-member-form__alert" role="alert">{memberError}</div>}
              <label className="ops-field"><span>Nome completo</span><input required minLength={2} maxLength={200} value={newMember.full_name} onChange={(e) => setNewMember((m) => ({ ...m, full_name: e.target.value }))} placeholder="Ex.: João Domingos" /></label>
              <label className="ops-field"><span>Email</span><input required type="email" maxLength={254} value={newMember.email} onChange={(e) => setNewMember((m) => ({ ...m, email: e.target.value }))} placeholder="nome@empresa.com" /></label>
              <label className="ops-field ops-field--wide"><span>Palavra-passe inicial</span><input required type="password" minLength={10} maxLength={128} autoComplete="new-password" value={newMember.password} onChange={(e) => setNewMember((m) => ({ ...m, password: e.target.value }))} placeholder="Mínimo de 10 caracteres" /><small className="ops-member-hint">Usada apenas se este email ainda não tiver conta. Se a conta já existir, entra com a palavra-passe atual.</small></label>
              <label className="ops-field"><span>Papel</span>
                <select value={newMember.role_id} disabled={newMember.is_admin || busy} onChange={(e) => setNewMember((m) => ({ ...m, role_id: e.target.value }))}>
                  <option value="">Sem papel</option>
                  {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                {!roles.some((r) => r.name.trim().toLowerCase() === 'caixa') && (
                  <button type="button" className="ops-member-link" disabled={busy} onClick={() => void createCaixaRole()}>+ Criar papel Caixa</button>
                )}
              </label>
              <label className="ops-field ops-team-inline-check ops-member-admin-check">
                <input type="checkbox" checked={newMember.is_admin} disabled={busy} onChange={(e) => setNewMember((m) => ({ ...m, is_admin: e.target.checked }))} />
                <span>Administrador da empresa</span>
              </label>
              <div className="ops-form-actions">
                <button type="button" className="button button--secondary" disabled={busy} onClick={closeMemberModal}>Cancelar</button>
                <button className="button button--primary" type="submit" disabled={busy}>{busy ? 'A guardar…' : 'Criar utilizador'}</button>
              </div>
            </form>
          </div>
        </div>,
        window.document.body,
      )}
    </div>
  );
}
