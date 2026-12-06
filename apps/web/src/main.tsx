import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthError, authConfigured, demoMode, enroll, login, logout, sessionStatus, startSession, verify } from './auth';
import type { Session } from './auth';
import { Inventory } from './Inventory';
import { Directory } from './Directory';
import { Overview } from './Overview';
import { Offers } from './Offers';
import { Minimums } from './Minimums';
import './styles.css';

type Authentication = { token: string; factorId?: string; enrollmentSecret?: string };
type SignedIn = { token: string; session: Session };
type Theme = 'auto' | 'light' | 'dark';

const time = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function Brand() {
  return <div className="brand"><span className="brand-icon" aria-hidden="true">I</span><span>Insignia <span className="brand-product">ERP</span></span></div>;
}

function App() {
  const [theme, setTheme] = useState<Theme>('auto');
  const [section, setSection] = useState<'home' | 'inventory' | 'minimums' | 'customer' | 'supplier' | 'offers'>('home');
  const [auth, setAuth] = useState<Authentication | null>(null);
  const [signedIn, setSignedIn] = useState<SignedIn | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const showPanel = demoMode || Boolean(signedIn);
  const panelToken = signedIn?.token ?? '';
  const mode = showPanel ? 'panel' : auth?.factorId ? 'verification' : auth ? 'enrollment' : 'login';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    title.current?.focus();
  }, [mode, section]);

  useEffect(() => {
    if (!signedIn) return;
    const { token, session } = signedIn;
    let cancelled = false;
    let pending = false;

    function endSession(message: string) {
      setSignedIn(null);
      setError(message);
    }

    function checkDeadline() {
      const now = Date.now();
      if (now >= Date.parse(session.expires_at)) {
        endSession('La sesión venció. Vuelve a iniciar sesión.');
      } else {
        setWarning(now >= Date.parse(session.warn_at));
      }
    }

    async function checkServer() {
      if (pending || cancelled) return;
      pending = true;
      try {
        const current = await sessionStatus(token);
        if (cancelled) return;
        if (!current) endSession('La sesión ya no está activa.');
        else {
          setChecking(false);
          if (current.expires_at !== session.expires_at || current.warn_at !== session.warn_at) {
            setSignedIn({ token, session: current });
          }
        }
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof AuthError && (cause.status === 401 || cause.status === 403)) {
          endSession('La sesión ya no está activa.');
        } else {
          setChecking(true);
        }
      } finally {
        pending = false;
      }
    }

    checkDeadline();
    const deadline = window.setInterval(checkDeadline, 1000);
    const interval = window.setInterval(checkServer, 15_000);
    window.addEventListener('focus', checkServer);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearInterval(deadline);
      window.removeEventListener('focus', checkServer);
    };
  }, [signedIn]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setSignedOut(false);
    try {
      const identity = await login(String(fields.get('email')).trim(), String(fields.get('password')));
      const session = await startSession(identity.token);
      if (session) {
        setChecking(false);
        setWarning(false);
        setSection('home');
        setSignedIn({ token: identity.token, session });
      } else {
        setAuth(identity);
      }
    } catch {
      setError('No pudimos iniciar sesión. Comprueba tus datos y la conexión.');
    } finally {
      setBusy(false);
    }
  }

  async function enrollFactor() {
    if (!auth || busy) return;
    setBusy(true);
    setError('');
    try {
      const factor = await enroll(auth.token);
      setAuth({ ...auth, factorId: factor.id, enrollmentSecret: factor.totp.secret });
    } catch {
      setError('No se pudo configurar el autenticador. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth?.factorId || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    let verifiedToken: string | undefined;
    try {
      verifiedToken = await verify(auth.token, auth.factorId, String(fields.get('code')));
      const session = await startSession(verifiedToken);
      if (!session) {
        await logout(verifiedToken).catch(() => undefined);
        setAuth(null);
        setError('Tu cuenta no tiene una sesión activa en Insignia.');
        return;
      }
      setChecking(false);
      setWarning(false);
      setAuth(null);
      setSection('home');
      setSignedIn({ token: verifiedToken, session });
    } catch {
      if (verifiedToken) {
        await logout(verifiedToken).catch(() => undefined);
        setAuth(null);
        setError('No se pudo abrir la sesión del ERP. Inicia sesión de nuevo.');
      } else {
        setError('El código no se pudo verificar. Usa un código vigente e inténtalo de nuevo.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    const token = signedIn?.token ?? auth?.token;
    setAuth(null);
    setSignedIn(null);
    setError('');
    setSignedOut(Boolean(token));
    if (token) {
      try {
        await logout(token);
      } catch {
        setError('Saliste de esta pantalla. No se pudo confirmar el cierre en el servidor.');
      }
    }
  }

  return (
    <div className="app">
      <a className="skip" href="#contenido">Saltar al contenido</a>
      <header className="topbar">
        <Brand />
        <div className="topbar-actions">
          <label className="theme-label">Tema
            <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
              <option value="auto">Automático</option>
              <option value="light">Claro</option>
              <option value="dark">Oscuro</option>
            </select>
          </label>
          {signedIn && <button className="secondary" onClick={leave}>Cerrar sesión</button>}
        </div>
      </header>

      <main id="contenido" className={showPanel ? 'panel-frame' : 'auth-frame'}>
        {showPanel ? (
          <>
            {demoMode && <p className="notice" role="status">Demostración local. Usa datos ficticios. Los cambios se descartan al recargar.</p>}
            <nav className="panel-nav" aria-label="Navegación del ERP">
              <button className="secondary" aria-current={section === 'home' ? 'page' : undefined} onClick={() => setSection('home')}>Inicio</button>
              <button className="secondary" aria-current={section === 'inventory' ? 'page' : undefined} onClick={() => setSection('inventory')}>Inventario</button>
              <button className="secondary" aria-current={section === 'minimums' ? 'page' : undefined} onClick={() => setSection('minimums')}>Mínimos</button>
              <button className="secondary" aria-current={section === 'customer' ? 'page' : undefined} onClick={() => setSection('customer')}>Clientes</button>
              <button className="secondary" aria-current={section === 'supplier' ? 'page' : undefined} onClick={() => setSection('supplier')}>Proveedores</button>
              <button className="secondary" aria-current={section === 'offers' ? 'page' : undefined} onClick={() => setSection('offers')}>Compras</button>
            </nav>
            {section === 'offers' ? <Offers token={panelToken} /> : section === 'inventory' ? <Inventory token={panelToken} /> :
              section === 'minimums' ? <Minimums token={panelToken} /> :
              section === 'customer' || section === 'supplier' ? <Directory key={section} token={panelToken} kind={section} /> : <section className="panel">
            <h1 ref={title} tabIndex={-1}>Inicio</h1>
            <p className="subtitle">Tu espacio de trabajo de Insignia ERP.</p>
            {signedIn && <article className="session-card" aria-labelledby="session-title">
              <h2 id="session-title">Sesión</h2>
              <p role="status" className={checking || warning ? 'warning' : 'healthy'}>
                {checking ? 'Esperando confirmación del servidor' : warning ? 'Tu sesión está por vencer' : 'Sesión verificada'}
              </p>
              <dl><dt>Vence a las</dt><dd>{time.format(new Date(signedIn.session.expires_at))}</dd></dl>
            </article>}
            <Overview token={panelToken} />
          </section>}
          </>
        ) : (
          <div className="auth-layout">
            <aside className="auth-aside" aria-label="Identidad de Insignia">
              <div className="pattern" aria-hidden="true"><span /><span /><span /></div>
              <p>Insignia ERP</p>
              <span>Acceso al espacio de trabajo</span>
            </aside>
            <section className="auth-card" aria-labelledby="access-title">
              <h1 id="access-title" ref={title} tabIndex={-1}>
                {mode === 'login' ? 'Iniciar sesión' : mode === 'enrollment' ? 'Configurar autenticador' : 'Verificar identidad'}
              </h1>
              {mode === 'login' && <>
                <p className="subtitle">Usa la cuenta que te asignó tu organización.</p>
                {!authConfigured && <p className="notice" role="status">Falta configurar la clave publicable del entorno local.</p>}
                <form onSubmit={signIn}>
                  <label>Correo electrónico<input name="email" type="email" autoComplete="username" required /></label>
                  <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
                  <button className="primary" disabled={busy || !authConfigured}>{busy ? 'Iniciando…' : 'Iniciar sesión'}</button>
                </form>
              </>}
              {mode === 'enrollment' && <>
                <p className="subtitle">Vincula una aplicación de autenticación para activar la verificación en dos pasos.</p>
                <button className="primary" onClick={enrollFactor} disabled={busy}>{busy ? 'Configurando…' : 'Configurar autenticador'}</button>
              </>}
              {mode === 'verification' && <>
                <p className="subtitle">Ingresa el código de 6 dígitos de tu autenticador.</p>
                {auth?.enrollmentSecret && <div className="notice">Agrega esta clave en tu autenticador:<code>{auth.enrollmentSecret}</code></div>}
                <form onSubmit={verifyFactor}>
                  <label>Código de verificación<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
                  <button className="primary" disabled={busy}>{busy ? 'Verificando…' : 'Verificar'}</button>
                </form>
              </>}
              {auth && <button className="secondary back" onClick={leave} disabled={busy}>Volver al inicio</button>}
              {error && <p className="error" role="alert">{error}</p>}
              {signedOut && !error && <p role="status" className="healthy">Saliste de la sesión.</p>}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
