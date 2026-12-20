import { useEffect, useState } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';

export function MigrationNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('from') === 'erphkimia') {
        setVisible(true);
      }
    } catch {
      // ignore
    }
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-[9999] mx-auto max-w-2xl rounded-2xl border border-blue-200 bg-white/95 backdrop-blur shadow-xl p-4 flex items-start gap-3"
    >
      <div className="shrink-0 w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
        <ArrowRightLeft className="w-5 h-5" />
      </div>
      <div className="flex-1 text-sm text-slate-700 leading-relaxed">
        <p className="font-bold text-slate-900">
          eRPH Kimia telah berpindah ke erph-pintar.cikguhafreez.my
        </p>
        <p className="mt-0.5">
          Akaun dan data lama anda sudah tersedia — sila log in terus di sini dan kemas kini <em>bookmark</em> pelayar anda.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setVisible(false)}
        aria-label="Tutup notis"
        className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
