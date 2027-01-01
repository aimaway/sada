import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Gift, Star, Crown, Zap, TrendingUp, CheckCircle2 } from 'lucide-react';
import { useApp } from '../shared/context';
import { IS_DEMO } from '../shared/runtime';
import { PlanCard, usePlanCards } from '../live/plans';

export const SellerPlans: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useApp();

  const plans: PlanCard[] = [
    {
      id: 'basic',
      name: 'Basic',
      price: 0,
      color: 'from-slate-500 to-slate-600',
      icon: '🏪',
      benefits: [
        'Jusqu\'à 50 produits',
        'Commission 5%',
        'Profil de base',
        'Support standard',
        'Statistiques basiques',
      ],
      current: true,
    },
    {
      id: 'business',
      name: 'Business',
      price: 199,
      color: 'from-green-500 to-green-600',
      icon: '📈',
      benefits: [
        'Produits illimités',
        'Commission 3%',
        'Badge "Business"',
        'Visibilité accrue',
        'Statistiques avancées',
        'Support prioritaire',
        'Accès aux partenariats',
        'Outils de gestion de stock',
      ],
      current: false,
    },
    {
      id: 'premium',
      name: 'Premium',
      price: 499,
      color: 'from-amber-500 to-amber-600',
      icon: '💎',
      benefits: [
        'Tout Business +',
        'Commission 2%',
        'Badge "Premium"',
        'Top visibilité',
        'Marketing dédié',
        'Account manager',
        'Formation gratuite',
        'API d\'intégration',
        'Rapports personnalisés',
        'Promotions exclusives',
      ],
      current: false,
      popular: true,
    },
  ];
  const { cards, rate, currentName, subscribe, error } = usePlanCards(plans, ["Jusqu'à 50 produits", 'Commission 5 %', 'Stock et statistiques']);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <div className="bg-gradient-to-br from-purple-600 to-pink-600 text-white px-4 py-6">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate('/seller/portal')} className="p-1">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div>
            <h1 className="text-xl font-bold">Mes Abonnements</h1>
            <p className="text-sm opacity-90">Gérez votre plan vendeur</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-6 space-y-4">
        {/* Current Plan Summary */}
        <div className="bg-gradient-to-br from-purple-50 to-pink-50 rounded-2xl p-4 border border-purple-200">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800 flex items-center gap-2">
              <Star className="w-5 h-5 text-purple-600" />
              Plan actuel
            </h3>
            <span className="text-sm font-bold text-purple-600">{currentName ?? 'Basic'}</span>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Commission</span>
              <span className="font-medium text-slate-800">{rate ?? '5%'}</span>
            </div>
            {IS_DEMO && <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Produits</span>
              <span className="font-medium text-slate-800">12 / 50</span>
            </div>}
            {IS_DEMO && <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Visibilité</span>
              <span className="font-medium text-slate-800">Standard</span>
            </div>}
          </div>
        </div>

        {/* Plans List */}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {cards.map((plan) => (
          <div
            key={plan.id}
            className={`bg-white rounded-2xl border-2 overflow-hidden ${
              plan.popular ? 'border-purple-500' : plan.current ? 'border-emerald-500' : 'border-slate-200'
            }`}
          >
            {plan.popular && (
              <div className="bg-purple-500 text-white px-4 py-2 text-center text-sm font-medium">
                ⭐ Le plus populaire
              </div>
            )}

            {plan.current && (
              <div className="bg-emerald-500 text-white px-4 py-2 text-center text-sm font-medium">
                ✓ Plan actuel
              </div>
            )}

            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className={`w-16 h-16 bg-gradient-to-br ${plan.color} rounded-2xl flex items-center justify-center text-3xl`}>
                  {plan.icon}
                </div>
                <div className="flex-1">
                  <h3 className="text-xl font-bold text-slate-800">{plan.name}</h3>
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-slate-800">{plan.price}</span>
                    <span className="text-sm text-slate-500">{IS_DEMO ? 'MAD/mois' : 'MAD / 30 jours'}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 mb-4">
                {plan.benefits.map((benefit, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-slate-700">{benefit}</span>
                  </div>
                ))}
              </div>

              <button
                disabled={plan.current || (!IS_DEMO && plan.price === 0)}
                onClick={() => subscribe(plan)}
                className={`w-full py-3 rounded-xl font-bold transition-colors ${
                  plan.current
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    : `bg-gradient-to-r ${plan.color} text-white hover:opacity-90`
                }`}
              >
                {plan.current ? 'Plan actuel' : plan.price === 0 ? 'Commencer gratuitement' : 'S\'abonner'}
              </button>
            </div>
          </div>
        ))}

        {/* Benefits Summary */}
        {IS_DEMO && <div className="bg-gradient-to-br from-purple-50 to-pink-50 rounded-2xl p-4 border border-purple-200">
          <h3 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
            <Gift className="w-5 h-5 text-purple-600" />
            Avantages des plans vendeurs
          </h3>
          <div className="space-y-2">
            <div className="flex items-start gap-2">
              <TrendingUp className="w-4 h-4 text-purple-600 mt-0.5" />
              <p className="text-sm text-slate-700">Réduisez votre commission jusqu'à 2%</p>
            </div>
            <div className="flex items-start gap-2">
              <Zap className="w-4 h-4 text-purple-600 mt-0.5" />
              <p className="text-sm text-slate-700">Vendez plus de produits sans limite</p>
            </div>
            <div className="flex items-start gap-2">
              <Star className="w-4 h-4 text-purple-600 mt-0.5" />
              <p className="text-sm text-slate-700">Augmentez votre visibilité et vos ventes</p>
            </div>
            <div className="flex items-start gap-2">
              <Crown className="w-4 h-4 text-purple-600 mt-0.5" />
              <p className="text-sm text-slate-700">Accédez à des outils de gestion avancés</p>
            </div>
          </div>
        </div>}
      </div>
    </div>
  );
};
