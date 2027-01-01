import React from 'react';
import { useNavigate } from 'react-router-dom';
import { IS_DEMO } from '../../shared/runtime';
import { useActivity } from '../../live/mechanicData';
import { useMechanicProfile } from '../../live/Mechanic';
import { ArrowLeft, Eye, TrendingUp, DollarSign, Clock, Star, BarChart3 } from 'lucide-react';

const demoDashboard = {
  totalProfileViews: 1245,
  totalRequestViews: 3420,
  totalOffersSent: 234,
  totalOffersAccepted: 189,
  totalJobsCompleted: 234,
  totalEarned: 5850000,
  totalCommissionPaid: 585000,
  acceptanceRate: 80.8,
  averageRating: 4.8,
  responseTimeAvg: 3.2,
};

export const MechanicDashboard: React.FC = () => (IS_DEMO ? <Dashboard mockDashboard={demoDashboard} /> : <LiveDashboard />);

const LiveDashboard: React.FC = () => {
  const a = useActivity();
  const profile = useMechanicProfile();
  return <>
    {profile && !profile.can_receive_requests && <p className="m-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Profil en cours de vérification.</strong> Les demandes arrivent dès la validation.</p>}
    <Dashboard mockDashboard={{ totalProfileViews: a.jobs_active, totalRequestViews: a.jobs_completed, totalOffersSent: a.offers_sent, totalOffersAccepted: a.offers_accepted, totalJobsCompleted: a.jobs_completed,
      totalEarned: a.earned, totalCommissionPaid: a.commission, acceptanceRate: a.offers_sent ? Math.round((a.offers_accepted / a.offers_sent) * 100) : 0, averageRating: a.rating, responseTimeAvg: a.review_count }} />
  </>;
};

const Dashboard: React.FC<{ mockDashboard: typeof demoDashboard }> = ({ mockDashboard }) => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-gradient-to-br from-blue-600 to-indigo-600 text-white px-4 py-6">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate(-1)} className="p-1"><ArrowLeft className="w-6 h-6" /></button>
          <div>
            <h1 className="text-xl font-bold">Dashboard Mécanicien</h1>
            <p className="text-sm opacity-90">Statistiques et performance</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="bg-white/20 backdrop-blur-sm rounded-xl p-4">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign className="w-5 h-5" />
              <span className="text-sm opacity-90">Gains totaux</span>
            </div>
            <p className="text-2xl font-bold">{(mockDashboard.totalEarned / 100).toLocaleString()} MAD</p>
          </div>
          <div className="bg-white/20 backdrop-blur-sm rounded-xl p-4">
            <div className="flex items-center gap-2 mb-1">
              <TrendingUp className="w-5 h-5" />
              <span className="text-sm opacity-90">Taux d'acceptation</span>
            </div>
            <p className="text-2xl font-bold">{mockDashboard.acceptanceRate}%</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-6 space-y-6">
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-2">
              <Eye className="w-5 h-5 text-blue-600" />
              <span className="text-sm text-slate-600">{IS_DEMO ? 'Vues profil' : 'Jobs actifs'}</span>
            </div>
            <p className="text-2xl font-bold text-slate-800">{mockDashboard.totalProfileViews.toLocaleString()}</p>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-2">
              <BarChart3 className="w-5 h-5 text-purple-600" />
              <span className="text-sm text-slate-600">{IS_DEMO ? 'Vues demandes' : 'Jobs terminés'}</span>
            </div>
            <p className="text-2xl font-bold text-slate-800">{mockDashboard.totalRequestViews.toLocaleString()}</p>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-2">
              <Star className="w-5 h-5 text-yellow-500" />
              <span className="text-sm text-slate-600">Note moyenne</span>
            </div>
            <p className="text-2xl font-bold text-slate-800">{mockDashboard.averageRating}</p>
          </div>
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-2">
              <Clock className="w-5 h-5 text-green-600" />
              <span className="text-sm text-slate-600">{IS_DEMO ? 'Temps réponse' : 'Avis reçus'}</span>
            </div>
            <p className="text-2xl font-bold text-slate-800">{mockDashboard.responseTimeAvg}{IS_DEMO ? ' min' : ''}</p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <h3 className="font-semibold text-slate-800 mb-4">Offres envoyées</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">Offres envoyées</span>
              <span className="font-bold text-slate-800">{mockDashboard.totalOffersSent}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">Offres acceptées</span>
              <span className="font-bold text-green-600">{mockDashboard.totalOffersAccepted}</span>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <span className="text-sm font-medium text-slate-700">Taux de conversion</span>
              <span className="text-lg font-bold text-blue-600">{((mockDashboard.totalOffersAccepted / (mockDashboard.totalOffersSent || 1)) * 100).toFixed(1)}%</span>
            </div>
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-50 to-teal-50 p-4 rounded-xl border border-emerald-200">
          <h3 className="font-semibold text-slate-800 mb-3">Résumé commission</h3>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">Gains bruts</span>
              <span className="font-medium text-slate-800">{(mockDashboard.totalEarned / 100).toLocaleString()} MAD</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">Commission plateforme{IS_DEMO ? ' (10%)' : ''}</span>
              <span className="font-medium text-red-600">-{(mockDashboard.totalCommissionPaid / 100).toLocaleString()} MAD</span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-emerald-200">
              <span className="text-sm font-medium text-slate-700">Gains nets</span>
              <span className="text-xl font-bold text-emerald-600">{((mockDashboard.totalEarned - mockDashboard.totalCommissionPaid) / 100).toLocaleString()} MAD</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => navigate('/mechanic/profile')} className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-300 transition-colors">
            <Eye className="w-6 h-6 text-blue-600 mb-2" />
            <p className="text-sm font-medium text-slate-800">Mon profil</p>
          </button>
          <button onClick={() => navigate('/mechanic/wallet')} className="p-4 bg-white rounded-xl border border-slate-200 hover:border-emerald-300 transition-colors">
            <DollarSign className="w-6 h-6 text-emerald-600 mb-2" />
            <p className="text-sm font-medium text-slate-800">Portefeuille</p>
          </button>
        </div>
      </div>
    </div>
  );
};
