'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { Brand, Controls, usePreferences } from './index';

type Role = { id: string; name: string; nameArabic: string | null; permissions: string[] };
type Grant = { id: string; roleId: string; companyId: string | null; branchId: string | null };
type Member = { actorId: string; email: string; owner: boolean; revokedAt: string | null; grants: Grant[] };
type Invite = { id: string; email: string; roleId: string; expiresAt: string; acceptedAt: string | null; revokedAt: string | null };
type Audit = { id: string; actorId: string; action: string; subjectId: string; createdAt: string };
type Team = { actorId: string; roles: Role[]; permissions: string[]; members: Member[]; invitations: Invite[]; events: Audit[] };
type Choice = { id: string; name: string };

const modules: Record<string, Text> = {
  workspace: ['مساحة العمل', 'Workspace'], company: ['الشركات', 'Companies'], branch: ['الفروع', 'Branches'],
  organization: ['المؤسسة', 'Organization'], accounting: ['المحاسبة', 'Accounting'], contacts: ['جهات الاتصال', 'Contacts'],
  catalog: ['دليل المنتجات', 'Catalog'], inventory: ['المخزون', 'Inventory'], purchases: ['المشتريات', 'Purchases'],
  sales: ['المبيعات', 'Sales'], payments: ['المدفوعات', 'Payments'], analytics: ['التحليلات', 'Analytics'],
};
const actions: Record<string, Text> = {
  read: ['عرض', 'View'], view: ['عرض', 'View'], manage: ['إدارة', 'Manage'], create: ['إنشاء', 'Create'],
  update: ['تعديل', 'Edit'], approve: ['اعتماد', 'Approve'], post: ['ترحيل', 'Post'], reverse: ['عكس', 'Reverse'],
  export: ['تصدير', 'Export'], admin: ['إعدادات', 'Configure'],
};
const auditLabels: Record<string, Text> = {
  'role.updated': ['تعديل دور', 'Role updated'], 'role.created': ['إنشاء دور', 'Role created'],
  'onboarding.reviewed': ['مراجعة خطوة إعداد', 'Setup step reviewed'],
  'onboarding.reopened': ['إعادة فتح مراجعة إعداد', 'Setup review reopened'],
  'invitation.created': ['إرسال دعوة', 'Invitation issued'], 'invitation.revoked': ['إلغاء دعوة', 'Invitation revoked'],
  'invitation.accepted': ['قبول دعوة', 'Invitation accepted'], 'grant.assigned': ['تعيين صلاحيات', 'Permissions assigned'],
  'grant.revoked': ['سحب صلاحيات', 'Permissions revoked'], 'membership.revoked': ['إلغاء عضوية', 'Membership revoked'],
  'membership.owner-granted': ['منح الملكية', 'Ownership granted'],
};

function field(data: FormData, name: string) { return String(data.get(name) ?? '').trim(); }

export function OrganizationTeam({ tenantId, company, branches }: { tenantId: string; company: Choice; branches: Choice[] }) {
  const { t, preferences } = usePreferences();
  const path = '/workspace-api/tenants/' + tenantId;
  const [team, setTeam] = useState<Team>();
  const [message, setMessage] = useState<'saved' | 'error'>();
  const [pending, setPending] = useState(false);
  const [editingRole, setEditingRole] = useState<Role>();
  const locale = preferences.locale;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const roleName = (roleId: string) => {
    const role = team?.roles.find(({ id }) => id === roleId);
    return (locale === 'ar' ? role?.nameArabic : undefined) ?? role?.name ?? t(['دور غير متاح', 'Unavailable role']);
  };

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(path + '/team', { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Organization team is unavailable');
    setTeam(await response.json());
  }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(() => { if (!controller.signal.aborted) setMessage('error'); });
    return () => controller.abort();
  }, [load]);

  async function update(route: string, body: object = {}, method = 'POST') {
    if (pending) return false;
    setPending(true);
    setMessage(undefined);
    try {
      const response = await fetch(path + route, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('Organization action is unavailable');
      await load();
      setMessage('saved');
      return true;
    } catch {
      setMessage('error');
      return false;
    } finally {
      setPending(false);
    }
  }

  function grantFields() {
    return <div className="enterprise-fields">
      <label>{t(['الدور', 'Role'])}<select name="roleId" aria-label={t(['الدور', 'Role'])} required><option value="">{t(['اختر دورًا', 'Select a role'])}</option>
        {team?.roles.map(({ id }) => <option value={id} key={id}>{roleName(id)}</option>)}
      </select></label>
      <label>{t(['نطاق الصلاحيات', 'Grant scope'])}<select name="scope" aria-label={t(['نطاق الصلاحيات', 'Grant scope'])} required>
        <option value="company">{company.name}</option>
        {branches.map((branch) => <option key={branch.id} value={branch.id}>{company.name} / {branch.name}</option>)}
        <option value="tenant">{t(['المؤسسة بالكامل', 'Entire organization'])}</option>
      </select></label>
    </div>;
  }

  function grantInput(data: FormData) {
    const scope = field(data, 'scope');
    return { roleId: field(data, 'roleId'), companyId: scope === 'tenant' ? null : company.id,
      branchId: scope === 'tenant' || scope === 'company' ? null : scope };
  }

  function saveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const arabic = field(values, 'roleArabic');
    void update('/roles' + (editingRole ? '/' + editingRole.id : ''), {
      name: field(values, 'roleName'), ...(arabic ? { nameArabic: arabic } : {}),
      permissions: values.getAll('permission'),
    }, editingRole ? 'PATCH' : 'POST').then((done) => {
      if (done) { setEditingRole(undefined); form.reset(); }
    });
  }

  return <div className="enterprise-stack" id="team" aria-busy={pending}>
    {message && <p role={message === 'error' ? 'alert' : 'status'} className="enterprise-status">{t(message === 'error'
      ? ['تعذر إكمال طلب إدارة الفريق. أعد تحميل الصفحة وحاول مرة أخرى.', 'The team request could not be completed. Reload and try again.']
      : ['تم الحفظ.', 'Saved.'])}</p>}
    {!team ? !message && <p role="status">{t(['جارٍ تحميل الفريق…', 'Loading team…'])}</p> : <>
      <form className="enterprise-form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void update('/invitations', { ...grantInput(data), email: field(data, 'email') }).then((done) => { if (done) form.reset(); });
      }}>
        <h3>{t(['دعوة عضو', 'Invite a member'])}</h3>
        <label>{t(['البريد الإلكتروني المدعو', 'Invitee email'])}<input name="email" type="email" dir="ltr" maxLength={254} required /></label>
        {grantFields()}
        <button className="button button-solid" type="submit" disabled={pending}>{t(['إنشاء الدعوة', 'Create invitation'])}</button>
        <p>{t(['تظهر روابط الدعوات في صندوق البريد المحلي أثناء التطوير.', 'During development, invitation links appear in the local mailbox.'])}</p>
      </form>

      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['أعضاء المؤسسة', 'Organization members'])}</caption>
        <thead><tr><th scope="col">{t(['البريد الإلكتروني', 'Email'])}</th><th scope="col">{t(['الحالة والصلاحيات', 'Status and grants'])}</th><th scope="col">{t(['الإجراءات', 'Actions'])}</th></tr></thead>
        <tbody>{team.members.map((member) => <tr key={member.actorId}>
          <td dir="ltr">{member.email}</td>
          <td>{t(member.revokedAt ? ['ملغاة', 'Revoked'] : member.owner ? ['مالك', 'Owner'] : ['عضو نشط', 'Active member'])}
            {member.grants.map((grant) => <div key={grant.id} className="team-grant">
              <span>{roleName(grant.roleId)} · {grant.branchId
                ? branches.find(({ id }) => id === grant.branchId)?.name ?? t(['فرع محدد', 'Specific branch'])
                : grant.companyId ? t(['شركة محددة', 'Specific company']) : t(['المؤسسة بالكامل', 'Entire organization'])}</span>
              {!member.owner && !member.revokedAt && <button className="enterprise-row-link" type="button" disabled={pending}
                onClick={() => void update('/grants/' + grant.id + '/revoke')}>{t(['سحب', 'Revoke grant'])}</button>}
            </div>)}</td>
          <td>{!member.revokedAt && !member.owner && <details>
              <summary>{t(['تعيين دور', 'Assign role'])}</summary>
              <form className="enterprise-form" onSubmit={(event) => {
                event.preventDefault();
                void update('/members/' + member.actorId + '/grants', grantInput(new FormData(event.currentTarget)));
              }}>
                {grantFields()}<button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ الصلاحيات', 'Save grant'])}</button>
              </form>
            </details>}
            {!member.revokedAt && member.actorId !== team.actorId && <div className="team-grant">
              {!member.owner && <button className="enterprise-row-link" disabled={pending} type="button" onClick={() => {
                if (window.confirm(t(['منح هذا العضو صلاحيات المالك؟', 'Grant this member owner access?']))) void update('/members/' + member.actorId + '/ownership');
              }}>{t(['منح الملكية', 'Grant ownership'])}</button>}
              <button className="enterprise-row-link" disabled={pending} type="button" onClick={() => {
                if (window.confirm(t(['إلغاء وصول هذا العضو إلى المؤسسة؟', 'Revoke this member’s access to the organization?']))) void update('/members/' + member.actorId + '/revoke');
              }}>{t(['إلغاء العضوية', 'Revoke membership'])}</button>
            </div>}</td>
        </tr>)}</tbody>
      </table></div>

      {team.invitations.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['الدعوات', 'Invitations'])}</caption>
        <thead><tr><th scope="col">{t(['البريد الإلكتروني', 'Email'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th><th scope="col">{t(['الصلاحية', 'Expires'])}</th><th scope="col">{t(['الإجراءات', 'Actions'])}</th></tr></thead>
        <tbody>{team.invitations.map((invite) => {
          const expired = Date.parse(invite.expiresAt) <= Date.now();
          return <tr key={invite.id}><td dir="ltr">{invite.email}</td>
            <td>{t(invite.acceptedAt ? ['مقبولة', 'Accepted'] : invite.revokedAt ? ['ملغاة', 'Revoked'] : expired ? ['منتهية', 'Expired'] : ['قيد الانتظار', 'Pending'])}</td>
            <td>{date.format(new Date(invite.expiresAt))}</td>
            <td>{!invite.acceptedAt && !invite.revokedAt && !expired && <button type="button" className="enterprise-row-link" disabled={pending}
              onClick={() => void update('/invitations/' + invite.id + '/revoke')}>{t(['إلغاء الدعوة', 'Revoke invitation'])}</button>}</td>
          </tr>;
        })}</tbody>
      </table></div>}

      <section className="enterprise-stack">
        <h3>{t(['الأدوار', 'Roles'])}</h3>
        <div className="enterprise-actions">{team.roles.map((role) => <button className="button button-subtle" type="button" key={role.id}
          onClick={() => setEditingRole(role)}>{roleName(role.id)}</button>)}</div>
        <form className="enterprise-form" key={editingRole?.id ?? 'new'} onSubmit={saveRole}>
          <h3>{t(editingRole ? ['تعديل الدور', 'Edit role'] : ['إنشاء دور', 'Create role'])}</h3>
          <div className="enterprise-fields">
            <label>{t(['اسم الدور', 'Role name'])}<input name="roleName" maxLength={120} defaultValue={editingRole?.name} required /></label>
            <label>{t(['الاسم بالعربية', 'Arabic name'])}<input name="roleArabic" maxLength={120} defaultValue={editingRole?.nameArabic ?? ''} /></label>
          </div>
          <fieldset className="team-permissions"><legend>{t(['الصلاحيات', 'Permissions'])}</legend>
            {team.permissions.map((permission) => {
              const [module = '', action = ''] = permission.split('.');
              const moduleLabel = modules[module];
              const actionLabel = actions[action];
              return <label key={permission}><input type="checkbox" name="permission" value={permission}
                defaultChecked={permission === 'workspace.read' || editingRole?.permissions.includes(permission)}
                required={permission === 'workspace.read'} />
                {moduleLabel ? t(moduleLabel) : module} · {actionLabel ? t(actionLabel) : action}
              </label>;
            })}
          </fieldset>
          <div className="enterprise-actions"><button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ الدور', 'Save role'])}</button>
            {editingRole && <button type="button" className="button button-subtle" onClick={() => setEditingRole(undefined)}>{t(['إلغاء', 'Cancel'])}</button>}</div>
        </form>
      </section>

      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['سجل الوصول', 'Access audit'])}</caption>
        <thead><tr><th scope="col">{t(['الإجراء', 'Action'])}</th><th scope="col">{t(['المنفذ', 'Actor'])}</th><th scope="col">{t(['الوقت', 'Time'])}</th></tr></thead>
        <tbody>{team.events.map((event) => <tr key={event.id}>
          <td>{t(auditLabels[event.action] ?? [event.action, event.action])}</td>
          <td dir="ltr">{team.members.find(({ actorId }) => actorId === event.actorId)?.email ?? event.actorId}</td>
          <td>{date.format(new Date(event.createdAt))}</td>
        </tr>)}
        {team.events.length === 0 && <tr><td colSpan={3}>{t(['لا توجد أحداث وصول حتى الآن.', 'No access events recorded yet.'])}</td></tr>}</tbody>
      </table></div>
    </>}
  </div>;
}

export function AcceptOrganizationInvitation() {
  const { t } = usePreferences();
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<'error' | 'existing' | 'complete'>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
    if (/^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
    if (location.hash) history.replaceState(history.state, '', location.pathname);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || pending) return;
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    setPending(true);
    setStatus(undefined);
    try {
      const response = await fetch('/workspace-api/accept-invitation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ...(password ? { password } : {}) }),
      });
      setStatus(response.ok ? 'complete' : response.status === 409 ? 'existing' : 'error');
    } catch {
      setStatus('error');
    } finally {
      setPending(false);
    }
  }

  return <div className="auth-layout">
    <header className="auth-top"><Brand /><Controls /></header>
    <main className="auth-main">
      <section className="auth-card">
        <div className="auth-intro"><h1>{t(['قبول دعوة المؤسسة', 'Accept organization invitation'])}</h1></div>
        {status === 'complete' ? <div className="auth-message" role="status"><p>{t(['تم قبول الدعوة.', 'Invitation accepted.'])}</p>
          <a href="/">{t(['فتح مساحة الشركة', 'Open Company Workspace'])}</a></div>
          : <form className="auth-form" method="post" onSubmit={submit}>
            <p>{t(['إذا كان لديك حساب، سجّل الدخول أولًا. للحساب الجديد، اختر كلمة مرور لا تقل عن ١٥ حرفًا.', 'If you already have an account, sign in first. For a new account, choose a password of at least 15 characters.'])}</p>
            <label>{t(['كلمة مرور للحساب الجديد', 'Password for a new account'])}
              <input name="password" dir="ltr" type="password" autoComplete="new-password" maxLength={256} minLength={15} />
            </label>
            {status && <p role="alert" className="auth-error">{t(status === 'existing'
              ? ['سجّل الدخول بالبريد الإلكتروني المدعو في نافذة أخرى، ثم حاول مرة أخرى.', 'Sign in with the invited email in another tab, then try again.']
              : ['تعذر قبول الدعوة. تحقق من الرابط وكلمة المرور.', 'The invitation could not be accepted. Check the link and password.'])}</p>}
            {!token && <p>{t(['افتح الرابط الكامل من البريد الإلكتروني.', 'Open the full invitation link from your email.'])}</p>}
            <a href="/sign-in" target="_blank" rel="noreferrer">{t(['تسجيل الدخول', 'Sign in'])}</a>
            <button className="button button-solid" type="submit" disabled={pending || !token}>{t(['قبول الدعوة', 'Accept invitation'])}</button>
          </form>}
      </section>
    </main>
  </div>;
}
