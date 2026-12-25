import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { request } from '../../api/client';
import type { CompanyRole, TeamMember } from '../../api/types';
import { getErrorMessage } from './shared';

export function TeamPage({ companyId }: { companyId: string }) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState('');
  const [roleName, setRoleName] = useState('');
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [memberRows, roleRows, permissionRows] = await Promise.all([
        request<TeamMember[]>('/company/members', { companyId }),
        request<CompanyRole[]>('/company/roles', { companyId }),
        request<string[]>('/permissions'),
      ]);
      setMembers(memberRows);
      setRoles(roleRows);
      setPermissions(permissionRows);
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível carregar a equipa e os papéis.'));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void loadData(); }, [loadData]);

  function resetRoleForm() {
    setEditingRoleId('');
    setRoleName('');
    setRolePermissions([]);
  }

  function editRole(role: CompanyRole) {
    setEditingRoleId(role.id);
    setRoleName(role.name);
    setRolePermissions(role.permissions);
  }

  async function saveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<CompanyRole>(
        editingRoleId ? `/company/roles/${editingRoleId}` : '/company/roles',
        {
          method: editingRoleId ? 'PUT' : 'POST',
          companyId,
          body: { name: roleName.trim(), permissions: rolePermissions },
        },
      );
      setNotice(editingRoleId ? 'Papel atualizado.' : 'Papel criado.');
      resetRoleForm();
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível guardar o papel.'));
    } finally {
      setBusy(false);
    }
  }

  async function deleteRole(role: CompanyRole) {
    if (!window.confirm(`Eliminar o papel “${role.name}”? A API impede a eliminação de papéis ainda atribuídos.`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<void>(`/company/roles/${role.id}`, { method: 'DELETE', companyId });
      setNotice(`Papel “${role.name}” eliminado.`);
      if (editingRoleId === role.id) resetRoleForm();
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível eliminar o papel.'));
    } finally {
      setBusy(false);
    }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<TeamMember>('/company/members', {
        method: 'POST',
        companyId,
        body: {
          full_name: String(form.get('full_name') || '').trim(),
          email: String(form.get('email') || '').trim(),
          password: String(form.get('password') || ''),
          role_id: String(form.get('role_id') || '') || null,
          is_admin: form.get('is_admin') === 'on',
        },
      });
      setShowMemberForm(false);
      setNotice('Membro adicionado à empresa.');
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível adicionar o membro.'));
    } finally {
      setBusy(false);
    }
  }

  async function updateMember(member: TeamMember, change: Partial<Pick<TeamMember, 'role_id' | 'is_admin' | 'is_active'>>) {
    const action = change.is_active === undefined
      ? 'alterar as permissões'
      : change.is_active ? 'reativar' : 'desativar';
    if (!window.confirm(`Confirmar ${action} o acesso de ${member.full_name}?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request<TeamMember>(`/company/members/${member.user_id}`, {
        method: 'PATCH',
        companyId,
        body: change,
      });
      setNotice(`Acesso de ${member.full_name} atualizado.`);
      await loadData();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Não foi possível atualizar o membro.'));
    } finally {
      setBusy(false);
    }
  }

  const activeMembers = members.filter((member) => member.is_active).length;

  return (
    <div className="ops-page">
      <div className="ops-page-heading">
        <div>
          <span className="eyebrow">GESTÃO DA EMPRESA</span>
          <h1>Equipa e permissões</h1>
          <p>Adicione pessoas à empresa e controle o acesso por papel.</p>
        </div>
        <button className="button button--primary" type="button" onClick={() => setShowMemberForm((open) => !open)}>
          ＋ Adicionar membro
        </button>
      </div>
      {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
      {notice && <div className="ops-alert ops-alert--success" role="status">{notice}</div>}

      {showMemberForm && (
        <form className="ops-card ops-form-grid" onSubmit={(event) => void addMember(event)}>
          <div className="ops-card-heading ops-field--wide">
            <div><h2>Novo membro</h2><p>A palavra-passe inicial só é usada se o email ainda não tiver conta Ágata.</p></div>
          </div>
          <label className="ops-field"><span>Nome completo</span><input name="full_name" required minLength={2} maxLength={200} /></label>
          <label className="ops-field"><span>Email</span><input name="email" type="email" required maxLength={254} /></label>
          <label className="ops-field"><span>Palavra-passe inicial</span><input name="password" type="password" maxLength={128} autoComplete="new-password" /></label>
          <label className="ops-field"><span>Papel</span>
            <select name="role_id" defaultValue=""><option value="">Sem papel</option>{roles.map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}</select>
          </label>
          <label className="ops-checkbox ops-field--wide">
            <input name="is_admin" type="checkbox" />
            <span>Administrador da empresa (acesso total)</span>
          </label>
          <div className="ops-form-actions ops-field--wide">
            <button className="button button--primary" type="submit" disabled={busy}>{busy ? 'A adicionar…' : 'Adicionar membro'}</button>
            <button className="button button--secondary" type="button" onClick={() => setShowMemberForm(false)}>Cancelar</button>
          </div>
        </form>
      )}

      <section className="ops-card">
        <div className="ops-card-heading">
          <div><h2>Membros</h2><p>{activeMembers} ativos · {members.length} no total</p></div>
          <button type="button" className="ops-icon-button" aria-label="Atualizar equipa" onClick={() => void loadData()}>↻</button>
        </div>
        {loading ? <div className="ops-loading"><span className="loading-dot" />A carregar equipa…</div> : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th>Nome</th><th>Email</th><th>Papel</th><th>Acesso</th><th>Ações</th></tr></thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.user_id}>
                    <td><strong>{member.full_name}</strong>{member.is_admin && <small>Administrador</small>}</td>
                    <td>{member.email}</td>
                    <td>
                      <select
                        aria-label={`Papel de ${member.full_name}`}
                        value={member.role_id || ''}
                        disabled={busy || !member.is_active}
                        onChange={(event) => void updateMember(member, { role_id: event.target.value || null })}
                      >
                        <option value="">Sem papel</option>
                        {roles.map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}
                      </select>
                    </td>
                    <td>{member.is_active ? 'Ativo' : 'Desativado'}</td>
                    <td>
                      <div className="ops-page-actions">
                        <button
                          className="ops-text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => void updateMember(member, { is_active: !member.is_active })}
                        >
                          {member.is_active ? 'Desativar' : 'Reativar'}
                        </button>
                        <button
                          className="ops-text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => void updateMember(member, { is_admin: !member.is_admin })}
                        >
                          {member.is_admin ? 'Retirar admin' : 'Tornar admin'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!members.length && <tr><td className="ops-table-empty" colSpan={5}>Ainda não há membros associados a esta empresa.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ops-card">
        <div className="ops-card-heading"><div><h2>Papéis</h2><p>Defina permissões reutilizáveis para os membros.</p></div></div>
        <div className="team-role-layout">
          <div className="team-role-list">
            {roles.map((role) => (
              <article className="team-role-item" key={role.id}>
                <div><strong>{role.name}</strong><small>{role.permissions.length} permissões</small></div>
                <div className="ops-page-actions">
                  <button className="ops-text-button" type="button" onClick={() => editRole(role)}>Editar</button>
                  <button className="ops-text-button" type="button" disabled={busy} onClick={() => void deleteRole(role)}>Eliminar</button>
                </div>
              </article>
            ))}
            {!roles.length && <p className="ops-form-help">Ainda não existem papéis configurados.</p>}
          </div>

          <form className="team-role-form" onSubmit={(event) => void saveRole(event)}>
            <h3>{editingRoleId ? 'Editar papel' : 'Criar papel'}</h3>
            <label className="ops-field"><span>Nome do papel</span><input value={roleName} required minLength={2} maxLength={60} onChange={(event) => setRoleName(event.target.value)} /></label>
            <fieldset className="team-permissions">
              <legend>Permissões</legend>
              {permissions.map((permission) => (
                <label key={permission}>
                  <input
                    type="checkbox"
                    checked={rolePermissions.includes(permission)}
                    onChange={(event) => setRolePermissions((current) => event.target.checked
                      ? [...current, permission]
                      : current.filter((value) => value !== permission))}
                  />
                  <span>{permission}</span>
                </label>
              ))}
            </fieldset>
            <div className="ops-form-actions">
              <button className="button button--primary" type="submit" disabled={busy || !permissions.length}>
                {busy ? 'A guardar…' : editingRoleId ? 'Guardar papel' : 'Criar papel'}
              </button>
              {editingRoleId && <button className="button button--secondary" type="button" onClick={resetRoleForm}>Cancelar edição</button>}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
