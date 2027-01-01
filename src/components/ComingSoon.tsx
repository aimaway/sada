import { useNavigate } from 'react-router-dom';
import { useApp } from '../shared/context';
import { Button } from '../shared/components';

export function ComingSoon() {
  const navigate = useNavigate();
  const { user } = useApp();
  const home = user?.role === 'customer' ? '/customer/home' : user?.role === 'mechanic' ? '/mechanic/home' : user ? '/notifications' : '/';
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md w-full text-center bg-white rounded-2xl border border-slate-200 p-8">
        <h1 className="text-xl font-bold text-slate-900 mb-2">Bientôt disponible</h1>
        <p className="text-sm text-slate-600 mb-6">Cette fonctionnalité n’est pas encore ouverte.</p>
        <Button onClick={() => navigate(home)}>Retour à l’accueil</Button>
      </div>
    </div>
  );
}
