import clsx from 'clsx';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import {
  CURSOR_COLORS,
  NOTE_FONTS,
  PAPER_STYLES,
  changePasswordSchema,
  userSchema,
  type UpdateMeInput,
} from '@conote/shared';
import { Page, TopBar } from '../components/AppShell';
import { useAuth } from '../features/auth/authStore';
import { api, ApiError } from '../lib/api';
import { forgetAllPages } from '../lib/offlineCache';
import { queryClient } from '../lib/queryClient';
import { toast } from '../lib/uiStore';

const FONT_LABEL = { serif: 'Serif', handwriting: 'Handwriting', sans: 'Sans' } as const;
const PAPER_LABEL = { grid: 'Grid', dotted: 'Dotted', ruled: 'Ruled', blank: 'Blank' } as const;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="mb-4 font-serif text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong');

/** Removes everything this device keeps: the offline page copies and cached profile. */
async function wipeLocalData() {
  forgetAllPages();
  queryClient.clear();
  const dbs = (await indexedDB.databases?.()) ?? [];
  await Promise.all(dbs.filter((d) => d.name?.startsWith('conote-page-')).map((d) => new Promise((r) => {
    const req = indexedDB.deleteDatabase(d.name!);
    req.onsuccess = req.onerror = req.onblocked = () => r(null);
  })));
}

export function SettingsRoute() {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pwError, setPwError] = useState<string | null>(null);
  if (!user) return null;

  const save = async (patch: UpdateMeInput) => {
    try {
      useAuth.getState().setUser(await api('/me', { method: 'PATCH', body: patch, schema: userSchema }));
      toast('Saved', 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };
  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse(pw);
    if (!parsed.success) return setPwError(parsed.error.issues[0]?.message ?? 'Invalid password');
    try {
      const res = await api('/me/password', { method: 'POST', body: parsed.data, schema: z.object({ accessToken: z.string() }) });
      useAuth.getState().setAccessToken(res.accessToken);
      setPw({ currentPassword: '', newPassword: '' });
      setPwError(null);
      toast('Password changed. Other devices were signed out.', 'success');
    } catch (err) {
      setPwError(errorText(err));
    }
  };
  const logout = async (everywhere: boolean) => {
    try {
      await api(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* Signing out locally still works when the server can't be reached. */
    }
    await wipeLocalData();
    useAuth.getState().clear();
    navigate('/');
  };
  const deleteAccount = async () => {
    const password = prompt('This deletes your account. Groups you own are deleted unless you transfer them first. Enter your password to confirm:');
    if (!password) return;
    try {
      await api('/me', { method: 'DELETE', body: { password } });
      await wipeLocalData();
      useAuth.getState().clear();
      navigate('/');
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  return (
    <>
      <TopBar>
        <h1 className="font-serif text-lg font-semibold">Settings</h1>
      </TopBar>
      <Page>
        <div className="space-y-5">
          <Card title="Profile">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && name.trim() !== user.name) void save({ name: name.trim() });
              }}
            >
              <div className="flex-1">
                <label className="label" htmlFor="set-name">Name</label>
                <input id="set-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              </div>
              <button type="submit" className="btn-outline self-end">Save</button>
            </form>
            <p className="mt-3 text-sm text-text-2">Email: {user.email}</p>
            <div className="mt-4">
              <span className="label">Cursor colour</span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cursor colour">
                {CURSOR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={user.cursorColor === c}
                    aria-label={c}
                    className={clsx('h-8 w-8 rounded-full ring-offset-2 ring-offset-panel', user.cursorColor === c && 'ring-2 ring-text')}
                    style={{ backgroundColor: c }}
                    onClick={() => void save({ cursorColor: c })}
                  />
                ))}
              </div>
            </div>
          </Card>

          <Card title="Writing">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="set-font">Default note font</label>
                <select id="set-font" className="input" value={user.noteFont} onChange={(e) => void save({ noteFont: e.target.value as UpdateMeInput['noteFont'] })}>
                  {NOTE_FONTS.map((f) => <option key={f} value={f}>{FONT_LABEL[f]}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="set-paper">Default paper</label>
                <select id="set-paper" className="input" value={user.defaultPaper} onChange={(e) => void save({ defaultPaper: e.target.value as UpdateMeInput['defaultPaper'] })}>
                  {PAPER_STYLES.map((p) => <option key={p} value={p}>{PAPER_LABEL[p]}</option>)}
                </select>
              </div>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={user.emailNotifications} onChange={(e) => void save({ emailNotifications: e.target.checked })} />
              Email me when I’m mentioned
            </label>
          </Card>

          <Card title="Password">
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={changePassword}>
              <div>
                <label className="label" htmlFor="set-cur">Current password</label>
                <input id="set-cur" type="password" autoComplete="current-password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="set-new">New password</label>
                <input id="set-new" type="password" autoComplete="new-password" className="input" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
              </div>
              {pwError && <p className="text-sm text-danger sm:col-span-2" role="alert">{pwError}</p>}
              <div className="sm:col-span-2">
                <button type="submit" className="btn-outline">Change password</button>
              </div>
            </form>
          </Card>

          <Card title="Sessions">
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-outline" onClick={() => void logout(false)} data-testid="logout">Log out</button>
              <button type="button" className="btn-outline" onClick={() => void logout(true)}>Log out everywhere</button>
            </div>
            <p className="mt-2 text-xs text-text-2">Logging out also removes the offline copies of pages stored on this device.</p>
          </Card>

          <Card title="Danger zone">
            <button type="button" className="btn-danger" onClick={() => void deleteAccount()}>Delete account</button>
          </Card>
        </div>
      </Page>
    </>
  );
}
