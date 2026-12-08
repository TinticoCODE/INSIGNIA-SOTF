import React from 'react';
import { Flame, ShieldCheck, Cloud, HardDrive } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const LoginView: React.FC = () => {
  const { signInWithGoogle, enterLocalMode, isFirebaseReady, authError } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0D0E12] px-4 py-10 text-zinc-100">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-[#23262F] bg-[#16181D] p-7 shadow-2xl">
        {/* Brand */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-rose-500 text-white shadow-lg">
            <Flame className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-white">Insignia Studio</h1>
          <p className="mt-1 text-xs text-zinc-400">
            ERP de Grabado Láser · Colombia (COP)
          </p>
        </div>

        {/* Status badge */}
        <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-[11px]">
          {isFirebaseReady ? (
            <>
              <Cloud className="h-3.5 w-3.5 text-[#22C55E]" />
              <span className="text-emerald-300">
                Firebase Auth + Firestore conectado y listo
              </span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-amber-300">
                Configuración de Firebase requerida en .env.local
              </span>
            </>
          )}
        </div>

        {authError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {authError}
          </div>
        )}

        {/* Google Sign In & Local Mode Buttons */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={signInWithGoogle}
            className="flex w-full items-center justify-center gap-3 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-zinc-900 shadow transition hover:bg-zinc-100"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            Continuar con Google
          </button>

          <button
            type="button"
            onClick={enterLocalMode}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-transparent px-4 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800/60"
          >
            <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
            Entrar en Modo Local (sin nube)
          </button>
        </div>

        <p className="text-center text-[11px] leading-relaxed text-zinc-500">
          Cada cuenta de Google mantiene sus datos aislados en la nube, o puedes operar en Modo Local guardado en este navegador.
        </p>
      </div>
    </div>
  );
};
