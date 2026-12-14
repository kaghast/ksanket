import React, { useState } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { api } from '../lib/api';

interface AdminAuthGateProps {
  needsSetup: boolean;
  onAuthenticated: (token: string) => void;
  onBack: () => void;
}

export function AdminAuthGate({ needsSetup, onAuthenticated, onBack }: AdminAuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.trim().length < 6) {
      setError('Yönetici şifresi en az 6 karakter olmalıdır.');
      return;
    }

    if (needsSetup && password !== confirmPassword) {
      setError('Girilen şifreler birbiriyle eşleşmiyor.');
      return;
    }

    setLoading(true);
    try {
      const result = needsSetup
        ? await api.setupAdmin(password)
        : await api.loginAdmin(password);
      onAuthenticated(result.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Oturum açılamadı.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-8 bg-white border border-[#E2E5EB] rounded-xl p-6 sm:p-8">
      <div className="w-10 h-10 rounded-lg bg-[#EEF2F7] text-[#1E3A5F] flex items-center justify-center">
        {needsSetup ? (
          <KeyRound className="w-5 h-5" aria-hidden="true" />
        ) : (
          <Lock className="w-5 h-5" aria-hidden="true" />
        )}
      </div>

      <h1 className="mt-4 text-xl font-semibold text-[#111827]">
        {needsSetup ? 'Yönetici Paneli İlk Kurulum' : 'Yönetici Paneli Girişi'}
      </h1>
      <p className="mt-1.5 text-sm text-[#4B5563] leading-relaxed">
        {needsSetup
          ? 'Anket oluşturma, raporlama ve Excel dışa aktarma işlemleri için yönetici şifrenizi belirleyin. Şifre sunucuda güvenli özet (hash) olarak saklanır.'
          : 'Anket yönetimi, grafik raporları ve dışa aktarma araçlarına erişmek için yönetici şifrenizi girin.'}
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="admin-password"
            className="block text-xs font-medium text-[#374151] mb-1.5"
          >
            {needsSetup ? 'Yeni Yönetici Şifresi' : 'Yönetici Şifresi'}
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete={needsSetup ? 'new-password' : 'current-password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="En az 6 karakter"
            className="w-full h-11 px-3.5 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>

        {needsSetup && (
          <div>
            <label
              htmlFor="admin-password-confirm"
              className="block text-xs font-medium text-[#374151] mb-1.5"
            >
              Şifreyi Onayla
            </label>
            <input
              id="admin-password-confirm"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Şifreyi tekrar girin"
              className="w-full h-11 px-3.5 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <div className="pt-2 flex flex-col gap-2.5">
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading
              ? 'İşleniyor...'
              : needsSetup
                ? 'Şifreyi Kaydet ve Panele Gir'
                : 'Giriş Yap'}
          </button>

          <button
            type="button"
            onClick={onBack}
            className="w-full h-10 text-xs font-medium text-[#4B5563] hover:text-[#111827] transition-colors cursor-pointer"
          >
            Anket Listesine Dön
          </button>
        </div>
      </form>
    </div>
  );
}
